// What Find searches in a PDF: each page's text as one line, the same whether it is read from the
// document (every page) or from a drawn text layer (to mark the matches), so the nth match of one is
// the nth of the other. Runs of space are one space, a line's end is a space, a word hyphenated over
// two lines is whole, and ligatures are their letters.

import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';

const HYPHENATED = /\p{L}-$/u;

/**
 * A character as Find compares it: ligatures as their letters, Latin accents off, curly quotes
 * and hyphen look-alikes as the keys type them. A soft hyphen is nothing, except where it ends a
 * line and so splits a word.
 */
const fold = (char: string) =>
  char
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑−]/g, '-');

/** How many code units the character at `at` takes */
const unitsAt = (text: string, at: number) => (text.codePointAt(at)! > 0xffff ? 2 : 1);

/** Builds a page's line, noting where in `T` each of its characters came from */
function line<T>() {
  let text = '';
  const from: [T, number][] = [];
  return {
    add(piece: string, source: T) {
      for (let at = 0; at < piece.length; at += unitsAt(piece, at)) {
        // A whole code point: a maths letter is two units, and folds to a plain one
        const char = piece.slice(at, at + unitsAt(piece, at));
        const folded = char === '\u00ad' ? (at === piece.length - 1 ? '-' : '') : fold(char);
        // By code unit, as the match indices count
        for (let i = 0; i < folded.length; i++) {
          const next = /\s/.test(folded[i]) ? ' ' : folded[i];
          if (next === ' ' && text.endsWith(' ')) continue;
          text += next;
          from.push([source, at]);
        }
      }
    },
    end(source: T) {
      if (HYPHENATED.test(text)) {
        text = text.slice(0, -1);
        from.pop();
      } else if (!text.endsWith(' ')) {
        text += ' ';
        from.push([source, 0]);
      }
    },
    done: () => ({ text, from }),
  };
}

/** Every page's line, in order */
export async function documentText(doc: PDFDocumentProxy): Promise<string[]> {
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    // A page that cannot be read has no matches; the others are still searched
    const items = await doc
      .getPage(n)
      // As the text layer asks for it: unnormalized, so the two agree
      .then((page) => page.getTextContent({ disableNormalization: true }))
      .then((content) => content.items)
      .catch(() => []);
    const built = line<null>();
    for (const item of items) {
      if (!('str' in item)) continue;
      built.add(item.str, null);
      if (item.hasEOL) built.end(null);
    }
    pages.push(built.done().text);
  }
  return pages;
}

/** Where `query` is in a page's line, whatever its case: [start, end) pairs */
export function matchesIn(text: string, query: string): [number, number][] {
  const wanted = Array.from(query.replace(/\u00ad/g, ''), fold)
    .join('')
    .replace(/\s+/g, ' ');
  if (!wanted.trim()) return [];
  const pattern = new RegExp(wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  return Array.from(text.matchAll(pattern), (m) => [m.index, m.index + m[0].length]);
}

/** The matches in a drawn text layer, in the order `matchesIn` gives them for the page */
export function rangesIn(layer: Element, query: string): Range[] {
  const built = line<Node>();
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) built.add(node.data, node);
    else if (node.nodeName === 'BR') built.end(node);
  }
  const { text, from } = built.done();
  return matchesIn(text, query).map(([start, end]) => {
    const range = document.createRange();
    const [first, at] = from[start];
    const [last, to] = from[end - 1];
    range.setStart(first, at);
    // A match may end with the space a line's end stands for, which is a `<br>`, not text
    if (last instanceof Text) range.setEnd(last, to + unitsAt(last.data, to));
    else range.setEndAfter(last);
    return range;
  });
}
