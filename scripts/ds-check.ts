/**
 * Design system check. Node 22.18+ runs this file directly (or: npx tsx scripts/ds-check.ts).
 *   node scripts/ds-check.ts            fail on any violation
 *   node scripts/ds-check.ts --report   counts only, never fails
 *   node scripts/ds-check.ts --fix      apply the 1:1 legacy renames, then check
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as t from '../src/design/tokens.ts';

const ROOT = 'src';
/** Token source and user data (highlight palette). */
const IGNORE = ['src/design/', 'src/shared/constants.ts'];
/** Raw <button>/<input>/<textarea> are allowed only here. */
const UI_DIR = 'src/components/ui/';

/** Legacy class -> replacement. Exact renames only; safe to apply mechanically. */
const RENAME: Record<string, string> = {
  'bg-bg-main': 'bg-surface',
  'bg-bg-elevated': 'bg-surface',
  'bg-selected': 'bg-selection',
  'bg-button': 'bg-control',
  'bg-button-hover': 'bg-control-hover',
  'bg-error': 'bg-danger',
  'text-text-main': 'text-primary',
  'text-text-secondary': 'text-muted',
  'text-text-secondary-raised': 'text-muted-raised',
  'text-bg-main': 'text-inverse',
  'text-error': 'text-danger',
  'text-xs': 'text-caption',
  'text-sm': 'text-compact',
  'text-base': 'text-body',
  rounded: 'rounded-control',
  'rounded-md': 'rounded-control',
  'rounded-lg': 'rounded-panel',
  'shadow-card': 'shadow-panel ring-1 ring-edge',
  'font-light': 'font-default',
  'font-normal': 'font-active',
  'font-medium': 'font-active',
  'px-[38px]': 'px-drawer-inset',
  'w-96': 'w-library-list',
};
const PHRASE: [RegExp, string][] = [
  [/\btext-xl leading-\[1\.3\]/g, 'text-title'],
  [/\btext-xl leading-\[1\.5\]/g, 'text-quote'],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (o: object) => Object.keys(o).map(esc).join('|');
const legacy = new RegExp(
  `(?<=[\\s"'\`:!])(${Object.keys(RENAME).sort((a, b) => b.length - a.length).map(esc).join('|')})(?=[\\s"'\`/;])`,
  'g',
);

const kw = 'transparent|current|inherit';
const step = `${alt(t.spacing)}|auto`;
const dim = `${step}|${alt(t.size)}|full|screen|min|max|fit|none|svh|dvh|\\d+/\\d+`;
/** family prefix -> allowed suffix. Anything else in the family is off-system. */
const FAMILY: [RegExp, RegExp, string][] = [
  [/^bg-/, new RegExp(`^(${alt(t.background)}|${kw}|none|cover|contain|center|top|bottom|left|right|repeat.*|no-repeat|fixed|local|scroll|clip-.*|origin-.*|blend-.*|gradient-.*)$`), `backgrounds: ${Object.keys(t.background).join(', ')}`],
  [/^text-/, new RegExp(`^(${alt(t.text)}|${alt(t.type)}|${kw}|left|center|right|justify|start|end|ellipsis|clip|wrap|nowrap|balance|pretty)$`), `text colors: ${Object.keys(t.text).join(', ')}; sizes: ${Object.keys(t.type).join(', ')}`],
  [/^border-(?!spacing)([trblxyse]-)?/, new RegExp(`^(${alt(t.line)}|muted|${kw}|[trblxyse]|0|2|4|8|solid|dashed|dotted|double|hidden|none|collapse|separate)$`), 'lines: divider, edge, muted'],
  [/^ring-/, new RegExp(`^(${alt(t.line)}|${kw}|inset|0|1|2|offset-.*)$`), 'rings: edge, divider'],
  [/^rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee)(?=-|$))?-?/, new RegExp(`^(${alt(t.radius)})$`), `radius: ${Object.keys(t.radius).join(', ')}`],
  [/^shadow-/, new RegExp(`^(${alt(t.shadow)})$`), `shadows: ${Object.keys(t.shadow).join(', ')}`],
  [/^font-/, new RegExp(`^(${alt(t.weight)}|sans)$`), `weights: ${Object.keys(t.weight).join(', ')}`],
  [/^duration-/, new RegExp(`^(${alt(t.duration)})$`), `durations: ${Object.keys(t.duration).join(', ')}`],
  [/^ease-/, new RegExp(`^(${alt(t.ease)})$`), `easings: ${Object.keys(t.ease).join(', ')}`],
  [/^leading-/, /^none$/, 'line height comes with the text-* role'],
  [/^-?(?:p|m)[trblxyse]?-|^-?gap-(?:[xy]-)?|^-?space-[xy]-/, new RegExp(`^(${step}|reverse)$`), `spacing: ${Object.keys(t.spacing).join(', ')}`],
  [/^(?:w|h|size|min-w|min-h|max-w|max-h)-/, new RegExp(`^(${dim})$`), `sizes: spacing steps or ${Object.keys(t.size).join(', ')}`],
];
const classToken = /(?<=[\s"'`:!])-?(?:bg|text|border|ring|rounded|shadow|font|duration|ease|leading|[pm][trblxyse]?|gap|space|w|h|size|min-[wh]|max-[wh])-[a-z0-9][\w./-]*(?=[\s"'`])/g;

type Hit = { file: string; line: number; rule: string; msg: string };
const hits: Hit[] = [];
const exceptions: Hit[] = [];

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]);

if (!existsSync(ROOT)) {
  console.error(`No ${ROOT}/ here. Run from the repo root.`);
  process.exit(2);
}
const files = walk(ROOT)
  .map((f) => relative('.', f).split(sep).join('/'))
  .filter((f) => /\.(tsx?|css)$/.test(f) && !IGNORE.some((i) => f.startsWith(i)));

if (process.argv.includes('--fix')) {
  let n = 0;
  for (const f of files) {
    const before = readFileSync(f, 'utf8');
    let after = before;
    for (const [re, to] of PHRASE) after = after.replace(re, () => (n++, to));
    if (!f.endsWith('.css') || /@apply/.test(after))
      after = after.replace(legacy, (m) => (n++, RENAME[m]));
    if (after !== before) writeFileSync(f, after);
  }
  console.log(`Renamed ${n} legacy classes.\n`);
}

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split('\n');
  const css = file.endsWith('.css');
  lines.forEach((raw, i) => {
    const excused = [raw, lines[i - 1] ?? ''].map((l) => l.match(/ds-exception:\s*(.+?)\s*(?:\*\/|-->|$)/)).find(Boolean);
    const add = (rule: string, msg: string) =>
      (excused ? exceptions : hits).push({ file, line: i + 1, rule, msg: excused ? `${msg} (${excused[1]})` : msg });
    const line = raw.replace(/\b(?:data-[\w-]+|id|htmlFor|aria-[\w-]+|key)="[^"]*"/g, '');

    for (const m of line.matchAll(/(?<=['"[(:\s,])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3})\b/gi))
      add('raw-color', `${m[0]}: use a role from tokens.ts`);
    for (const m of line.matchAll(/\brgba?\(\s*\d[^)]*\)/g)) add('raw-color', `${m[0]}: use a role from tokens.ts`);

    if (css) {
      for (const m of line.matchAll(/theme\(\s*['"]?colors\.([\w.-]+)/g))
        add('legacy-theme', `colors.${m[1]}: use backgroundColor.*, textColor.* or borderColor.*`);
      for (const m of line.matchAll(/cubic-bezier\([^)]*\)/g)) add('raw-motion', `${m[0]}: use theme('transitionTimingFunction.*')`);
      if (/(^|[\s{;])(transition|animation)[a-z-]*\s*:/.test(line))
        for (const m of line.matchAll(/(?<![\w.])(?!0m?s)\d*\.?\d+m?s\b/g)) add('raw-motion', `${m[0]}: use theme('transitionDuration.*')`);
      return;
    }

    for (const m of line.matchAll(/(?<=[\s"'`:!])-?[a-z][a-z-]*-\[(?!&|var\()[^\]]+\]/g))
      add('arbitrary', `${m[0]}: use a token, or add one if this recurs`);
    for (const m of line.matchAll(legacy)) add('legacy-class', `${m[1]} -> ${RENAME[m[1]]}`);
    for (const m of line.matchAll(classToken)) {
      const cls = m[0].replace(/\/\d+$/, '');
      if (cls in RENAME) continue;
      const fam = FAMILY.find(([pre]) => pre.test(cls));
      if (!fam) continue;
      const rest = cls.replace(fam[0], '');
      if (rest && !fam[1].test(rest)) add('off-system', `${m[0]} (${fam[2]})`);
    }
    for (const m of line.matchAll(/\b(borderRadius|boxShadow|background|backgroundColor|color|borderColor|fontSize|fontWeight|lineHeight|padding\w*|margin\w*|gap|transition\w*)\s*:\s*(['"][^'"]+['"]|\d+)/g))
      add('inline-style', `${m[0]}: use a class. Inline is only for runtime values (drag position, highlight color)`);
    if (existsSync(UI_DIR) && !file.startsWith(UI_DIR))
      for (const m of line.matchAll(/<(button|input|textarea)\b/g)) add('raw-html', `<${m[1]}>: use the component in ${UI_DIR}`);
  });
}

const lum = (h: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
for (const [fg, bg, min] of t.pairs) {
  const [a, b] = [lum(t.text[fg]), lum(t.background[bg])];
  const r = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  if (r < min) hits.push({ file: 'src/design/tokens.ts', line: 1, rule: 'contrast', msg: `text-${fg} on bg-${bg} is ${r.toFixed(2)}, needs ${min}` });
}

const report = process.argv.includes('--report');
if (!report) for (const h of hits) console.log(`${h.file}:${h.line}  ${h.rule}  ${h.msg}`);
const count: Record<string, number> = {};
for (const h of hits) count[h.rule] = (count[h.rule] ?? 0) + 1;
console.log(hits.length ? `\n${hits.length} violations` : 'Design system: clean', hits.length ? count : '');
if (exceptions.length) {
  console.log(`\n${exceptions.length} logged exceptions (the same one three times means a token is missing):`);
  for (const e of exceptions) console.log(`  ${e.file}:${e.line}  ${e.msg}`);
}
process.exit(hits.length && !report ? 1 : 0);
