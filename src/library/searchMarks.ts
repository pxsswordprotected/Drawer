import { matchQuality, stem, words } from './searchText';

/** Styled in index.css as `::highlight(search-hit)` */
const NAME = 'search-hit';
// A word with its apostrophes and accents, as it sits in the page's own text
const WORD = /[\p{L}\p{M}\p{N}'‘’]+/gu;

/** The words to mark, and whether near misses count (as they did for the search itself) */
export interface Hits {
  words: string[];
  typos: boolean;
}

/** Whether a word as saved is one the search matched */
export function hitTester(hits: Hits): (raw: string) => boolean {
  const typed = hits.words.map((word) => ({ word, stem: stem(word) }));
  const known = new Map<string, boolean>();
  return (raw) => {
    let hit = known.get(raw);
    if (hit === undefined) {
      const saved = words(raw)[0];
      hit =
        saved !== undefined &&
        typed.some((t) => matchQuality(t.word, t.stem, saved, stem(saved), hits.typos) > 0);
      known.set(raw, hit);
    }
    return hit;
  };
}

/** Whether any word of `text` was matched */
export const hasHit = (text: string, isHit: (raw: string) => boolean) =>
  (text.match(WORD) ?? []).some(isHit);

/**
 * Draws the matched words one step heavier in every `[data-hit]` element under `root` whose kind
 * is listed, and again whenever what is there changes. It only registers ranges with the CSS
 * Custom Highlight API: no element is added or moved, so nothing reflows. Returns the undo.
 */
export function markHits(root: HTMLElement, hits: Hits, kinds: ReadonlySet<string>): () => void {
  // Firefox before 140 has no Custom Highlight API: results simply go unmarked there
  if (!('highlights' in CSS)) return () => {};
  const isHit = hitTester(hits);
  const marks = new Highlight();

  const paint = () => {
    marks.clear();
    for (const element of root.querySelectorAll<HTMLElement>('[data-hit]')) {
      if (!kinds.has(element.dataset.hit!)) continue;
      // One string over all its text nodes: the highlight strokes may have split a word
      const nodes: { node: Text; at: number }[] = [];
      let text = '';
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text) {
        nodes.push({ node, at: text.length });
        text += node.data;
      }
      const boundary = (offset: number) => {
        let i = nodes.length - 1;
        while (i > 0 && nodes[i].at > offset) i--;
        return [nodes[i].node, offset - nodes[i].at] as const;
      };
      for (const match of text.matchAll(WORD)) {
        if (!isHit(match[0])) continue;
        const range = new Range();
        range.setStart(...boundary(match.index));
        range.setEnd(...boundary(match.index + match[0].length));
        marks.add(range);
      }
    }
  };

  let frame = 0;
  const observer = new MutationObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true });
  CSS.highlights.set(NAME, marks);
  paint();

  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    CSS.highlights.delete(NAME);
  };
}
