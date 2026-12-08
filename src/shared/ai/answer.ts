// Reads the model's two-part answer while it streams, and checks its quotes against the page.
import { BEYOND_MARKER } from './prompt';

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'quote'; text: string; verified: boolean };

export interface ParsedAnswer {
  page: Segment[] | null; // null: no "From the page" part
  beyond: string | null; // null: no "Beyond the page" part
  unlabeled: boolean; // the model ignored the format: `beyond` is the whole answer and shows without a label
}

// The same set anchoring.ts treats as whitespace: foldText and its text index must agree on it
const isSpace = (ch: string): boolean => {
  const c = ch.charCodeAt(0);
  return (
    c === 32 ||
    (c >= 9 && c <= 13) ||
    c === 160 ||
    (c >= 0x2000 && c <= 0x200a) ||
    c === 0x2028 ||
    c === 0x2029 ||
    c === 0x202f ||
    c === 0x205f ||
    c === 0x3000 ||
    c === 0xfeff
  );
};

const TYPOGRAPHIC: Record<string, string> = {
  '‘': "'",
  '’': "'",
  '′': "'",
  '“': '"',
  '”': '"',
  '″': '"',
  '–': '-',
  '—': '-',
  '−': '-',
  // one character to one character: anchoring.findText depends on folding never changing a character count
  '…': '.',
};

/** For matching: no whitespace, plain quotes and dashes, lower case */
export function foldText(s: string): string {
  let out = '';
  for (const ch of s) {
    if (isSpace(ch)) continue;
    const plain = TYPOGRAPHIC[ch] ?? ch;
    const lower = plain.toLowerCase();
    out += lower.length === plain.length ? lower : plain;
  }
  return out;
}

const MARKER_LINE = new RegExp(`^[ \\t]*${BEYOND_MARKER}[ \\t]*$`, 'm');

function segments(text: string, final: boolean, foldedPage: string): Segment[] {
  const out: Segment[] = [];
  let rest = text;
  while (rest) {
    const open = rest.indexOf('[[');
    if (open === -1) {
      out.push({ kind: 'text', text: rest });
      break;
    }
    if (open > 0) out.push({ kind: 'text', text: rest.slice(0, open) });
    const close = rest.indexOf(']]', open + 2);
    if (close === -1) {
      // an open quote is hidden until it closes, so a half-arrived quote never flashes
      if (final) out.push({ kind: 'text', text: rest.slice(open) });
      break;
    }
    const quote = rest.slice(open + 2, close);
    const folded = foldText(quote);
    out.push({
      kind: 'quote',
      text: quote,
      verified: folded.length >= 3 && foldedPage.includes(folded),
    });
    rest = rest.slice(close + 2);
  }
  return out;
}

/** Called on the whole text received so far, at every piece. `final`: the stream has ended. */
export function parseAnswer(raw: string, final: boolean, pageText: string): ParsedAnswer {
  const match = MARKER_LINE.exec(raw);
  let pagePart: string;
  let beyond: string | null;

  if (match) {
    pagePart = raw.slice(0, match.index);
    beyond = raw
      .slice(match.index + match[0].length)
      .trimStart()
      .replace(/\[\[|\]\]/g, '');
  } else if (final) {
    return { page: null, beyond: raw.replace(/\[\[|\]\]/g, '').trim() || null, unlabeled: true };
  } else {
    pagePart = raw;
    beyond = null;
    // a half-arrived marker on the last line never flashes
    const nl = raw.lastIndexOf('\n');
    const lastLine = raw.slice(nl + 1).trim();
    if (lastLine && lastLine !== BEYOND_MARKER && BEYOND_MARKER.startsWith(lastLine)) {
      pagePart = raw.slice(0, nl + 1);
    }
  }

  if (!pagePart.trim()) return { page: null, beyond, unlabeled: false };
  return { page: segments(pagePart.trim(), final, foldText(pageText)), beyond, unlabeled: false };
}
