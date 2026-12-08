// What the Ask panel sends and shows about the page: the selected text, a little text around it,
// and the page's own markers. The page's DOM is never modified: the selection and the quotes the
// model cites are painted with the CSS Custom Highlight API.
import type { AskContextData } from '@/shared/ai/prompt';
import type { AskTarget } from '@/shared/types';
import { domTextOf, findText, textNodes } from './anchoring';

export interface AskSession {
  id: number;
  range: Range; // the selection, kept after the native selection is cleared
  scope: Element; // where quotes are searched
  context: AskContextData;
  pageText: string; // everything sent from the page: quotes are checked against it
}

const MAX_CONTEXT_CHARS = 4000; // before + selection + after
const MAX_SELECTION_CHARS = 1500;
const QUOTE_CHARS = 300;
const MAX_BEFORE_BLOCKS = 3;
const MAX_AFTER_BLOCKS = 2;
const PARTIAL_CHARS = 600; // text around the selection when it isn't in a paragraph
const REVEAL_MS = 1600;

const BLOCKS =
  'p, li, blockquote, pre, h1, h2, h3, h4, h5, h6, td, th, dd, dt, figcaption, summary';
// Page furniture, hidden text and our own UI: never sent
const EXCLUDED = 'nav, footer, aside, [hidden], [aria-hidden="true"], [data-drawer]';

const SOURCE_HIGHLIGHT = 'drawer-ask-source';
const QUOTE_HIGHLIGHT = 'drawer-ask-quote';

let session: AskSession | null = null;
let nextId = 1;
let revealTimer: ReturnType<typeof setTimeout> | undefined;

const collapse = (s: string): string => s.replace(/\s+/g, ' ');
const clip = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

const canHighlight = (): boolean =>
  typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

function ensureMarkerStyle(): void {
  if (document.head.querySelector('style[data-drawer-ask]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-drawer-ask', '');
  // A page stylesheet can't use Tailwind classes: #B3D7FE is the `selected` token and #1A1A1A `bg-main`
  style.textContent = `::highlight(${SOURCE_HIGHLIGHT}), ::highlight(${QUOTE_HIGHLIGHT}) { background-color: #B3D7FE; color: #1A1A1A; }`;
  document.head.appendChild(style);
}

function mark(name: string, range: Range): void {
  if (!canHighlight()) return;
  ensureMarkerStyle();
  CSS.highlights.set(name, new Highlight(range));
}

const elementOf = (node: Node): Element | null =>
  node.nodeType === 1 ? (node as Element) : node.parentElement;

const textOf = (el: Element): string =>
  collapse((el as HTMLElement).innerText ?? el.textContent ?? '').trim();

/** Text of `range` within `block`, leaving out text the page doesn't show */
function visibleText(range: Range, block: Element): string {
  let out = '';
  for (const node of textNodes(block)) {
    if (!range.intersectsNode(node)) continue;
    if (elementOf(node)?.checkVisibility?.({ visibilityProperty: true }) === false) continue;
    const s = node === range.startContainer ? range.startOffset : 0;
    const e = node === range.endContainer ? range.endOffset : node.length;
    if (e > s) out += node.data.slice(s, e);
  }
  return collapse(out);
}

function isUsable(el: Element, range: Range): boolean {
  if (el.contains(range.startContainer) || el.contains(range.endContainer)) return true;
  return !el.closest(EXCLUDED) && !(el as HTMLElement).isContentEditable;
}

/** The selection's box, in viewport pixels. A selection taller than half the screen uses its last line. */
export function askLine(range: Range): AskTarget['line'] {
  const box = range.getBoundingClientRect();
  const rects = Array.from(range.getClientRects()).filter((r) => r.height > 0);
  const r = box.height > window.innerHeight / 2 && rects.length > 0 ? rects[rects.length - 1] : box;
  return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
}

/** The headings above `range`, nearest section first walking up, returned outermost first */
function sectionOf(range: Range): string[] {
  const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter(
    (h) =>
      !h.closest(EXCLUDED) &&
      h.compareDocumentPosition(range.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING
  );
  const out: string[] = [];
  let level = Infinity;
  for (let i = headings.length - 1; i >= 0 && out.length < 3; i--) {
    const l = Number(headings[i].tagName[1]);
    if (l >= level) continue;
    level = l;
    const text = clip(textOf(headings[i]), 120);
    if (text) out.push(text);
  }
  return out.reverse();
}

/** Builds what is sent for `range` (already trimmed to its text), and paints it on the page */
export function startAsk(
  range: Range,
  pointerX: number
): { target: AskTarget; session: AskSession } {
  const selection = clip(collapse(domTextOf(range, document.body)).trim(), MAX_SELECTION_CHARS);
  const scope =
    elementOf(range.startContainer)?.closest('article, main, [role="main"]') ?? document.body;

  const blocks = Array.from(scope.querySelectorAll(BLOCKS)).filter(
    (el) => !el.querySelector(BLOCKS) && isUsable(el, range)
  );
  const si = blocks.findIndex((b) => b.contains(range.startContainer));
  const ei = blocks.findIndex((b) => b.contains(range.endContainer));

  let before = '';
  let after = '';
  if (si === -1 || ei === -1) {
    // not inside paragraphs: the text right around the selection
    const start = range.startContainer;
    const end = range.endContainer;
    before =
      start.nodeType === 3
        ? collapse((start as Text).data.slice(0, range.startOffset)).slice(-PARTIAL_CHARS)
        : '';
    after =
      end.nodeType === 3
        ? collapse((end as Text).data.slice(range.endOffset)).slice(0, PARTIAL_CHARS)
        : '';
  } else {
    const prefixRange = document.createRange();
    prefixRange.setStart(blocks[si], 0);
    prefixRange.setEnd(range.startContainer, range.startOffset);
    const suffixRange = document.createRange();
    suffixRange.setStart(range.endContainer, range.endOffset);
    suffixRange.setEnd(blocks[ei], blocks[ei].childNodes.length);

    const prefix = visibleText(prefixRange, blocks[si]).trimStart();
    const suffix = visibleText(suffixRange, blocks[ei]).trimEnd();
    const beforeBlocks = blocks.slice(Math.max(0, si - MAX_BEFORE_BLOCKS), si).map(textOf);
    const afterBlocks = blocks.slice(ei + 1, ei + 1 + MAX_AFTER_BLOCKS).map(textOf);

    const join = () => {
      before = `${beforeBlocks.join(' ')}${beforeBlocks.length ? ' ' : ''}${prefix}`;
      after = `${suffix}${afterBlocks.length ? ' ' : ''}${afterBlocks.join(' ')}`;
      return before.length + selection.length + after.length;
    };
    // over budget: drop whole blocks, the farthest from the selection first, one side then the other
    let dropBefore = true;
    while (join() > MAX_CONTEXT_CHARS && (beforeBlocks.length > 0 || afterBlocks.length > 0)) {
      if (dropBefore && beforeBlocks.length > 0) beforeBlocks.shift();
      else if (afterBlocks.length > 0) afterBlocks.pop();
      else beforeBlocks.shift();
      dropBefore = !dropBefore;
    }
  }

  let over = before.length + selection.length + after.length - MAX_CONTEXT_CHARS;
  if (over > 0) {
    const cutBefore = Math.min(before.length, Math.ceil(over / 2));
    before = before.slice(cutBefore);
    over -= cutBefore;
    after = after.slice(0, Math.max(0, after.length - over));
  }

  const context: AskContextData = {
    title: document.title.slice(0, 200),
    url: location.origin + location.pathname, // no query string, no fragment
    section: sectionOf(range),
    before,
    selection,
    after,
  };

  endAsk();
  const kept = range.cloneRange();
  session = {
    id: nextId++,
    range: kept,
    scope,
    context,
    pageText: `${before} ${selection} ${after}`,
  };
  mark(SOURCE_HIGHLIGHT, kept);
  return {
    target: { id: session.id, pointerX, line: askLine(kept), quote: clip(selection, QUOTE_CHARS) },
    session,
  };
}

export const getSession = (id: number): AskSession | null => (session?.id === id ? session : null);

/** Scrolls to a quote on the page and flashes it */
export function revealQuote(s: AskSession, quote: string): void {
  const range = findText(s.scope, quote);
  if (!range) return;
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  elementOf(range.startContainer)?.scrollIntoView({
    block: 'center',
    behavior: reduced ? 'auto' : 'smooth',
  });
  mark(QUOTE_HIGHLIGHT, range);
  clearTimeout(revealTimer);
  revealTimer = setTimeout(() => {
    if (canHighlight()) CSS.highlights.delete(QUOTE_HIGHLIGHT);
  }, REVEAL_MS);
}

/** Drops the session and clears both markers from the page */
export function endAsk(): void {
  clearTimeout(revealTimer);
  if (canHighlight()) {
    CSS.highlights.delete(SOURCE_HIGHLIGHT);
    CSS.highlights.delete(QUOTE_HIGHLIGHT);
  }
  session = null;
}
