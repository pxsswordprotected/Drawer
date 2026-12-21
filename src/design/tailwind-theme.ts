import * as t from './tokens';

const px = (o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === 0 ? '0px' : `${v}px`]));
const ms = (o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `${v}ms`]));

const keywords = { transparent: 'transparent', current: 'currentColor', inherit: 'inherit' };
const sizes = px(t.size);

/**
 * Tailwind v3 theme. Use as `theme: dsTheme`, not inside `extend`:
 * replacing the defaults is what makes off-system classes generate nothing.
 */
export const dsTheme = {
  colors: keywords,
  backgroundColor: { ...keywords, ...t.background },
  textColor: { ...keywords, ...t.text },
  placeholderColor: { ...keywords, ...t.text },
  caretColor: { ...keywords, ...t.text },
  fill: { none: 'none', ...keywords, ...t.text },
  stroke: { none: 'none', ...keywords, ...t.text },
  borderColor: { ...keywords, DEFAULT: t.line.divider, ...t.line, muted: t.text.muted },
  ringColor: { ...keywords, DEFAULT: t.line.edge, ...t.line },
  fontFamily: { sans: ['Geist', 'system-ui', '-apple-system', 'sans-serif'] },
  fontSize: Object.fromEntries(
    Object.entries(t.type).map(([k, [s, lh]]) => [
      k,
      [`${s}px`, { lineHeight: `${lh}px`, fontWeight: String(t.weight.default) }],
    ]),
  ) as Record<string, [string, { lineHeight: string; fontWeight: string }]>,
  fontWeight: Object.fromEntries(Object.entries(t.weight).map(([k, v]) => [k, String(v)])),
  lineHeight: { none: '1' },
  spacing: px(t.spacing),
  borderRadius: px(t.radius),
  boxShadow: { ...t.shadow },
  transitionDuration: { DEFAULT: `${t.duration.fast}ms`, ...ms(t.duration) },
  transitionTimingFunction: { DEFAULT: t.ease['out-expo'], ...t.ease },
  extend: { width: sizes, height: sizes, minWidth: sizes, maxWidth: sizes, minHeight: sizes, maxHeight: sizes },
};
