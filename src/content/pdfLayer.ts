// What the mark engine needs to know about pdf.js's text layer, in Drawer's PDF viewer: each page's
// text is a layer of absolutely placed, horizontally stretched spans over the drawn page, built when
// the page nears the view, taken down when it is far, and resized on zoom.

import { isPdfViewerUrl } from '@/shared/pageUrl';

const inViewer = typeof location !== 'undefined' && isPdfViewerUrl(location);

const textLayerOf = (node: Node) =>
  inViewer
    ? (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.textLayer')
    : null;

export const inTextLayer = (node: Node) => !!textLayerOf(node);

/** Page `page`'s text layer, once all of its text is in it (pdf.js appends `.endOfContent` last) */
export const renderedTextLayer = (page: number) =>
  document.querySelector(`.page[data-page-number="${page}"] .textLayer:has(.endOfContent)`);

export interface PagePart {
  page: number;
  layer: HTMLElement;
  range: Range;
  text: string;
}

/**
 * The selection cut into one range per page it covers, with each page's text; null outside a PDF.
 * A line's end is a `<br>` between spans, read as the space it stands for.
 */
export function splitByPage(range: Range): PagePart[] | null {
  if (!inViewer) return null;
  const parts: PagePart[] = [];
  for (const layer of document.querySelectorAll<HTMLElement>('.page .textLayer')) {
    if (!range.intersectsNode(layer)) continue;
    const part = range.cloneRange();
    if (!layer.contains(part.startContainer)) part.setStart(layer, 0);
    if (!layer.contains(part.endContainer)) part.setEnd(layer, layer.childNodes.length);
    const copy = part.cloneContents();
    copy.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    const text = copy.textContent?.replace(/\s+/g, ' ').trim();
    const page = Number(layer.closest<HTMLElement>('.page')!.dataset.pageNumber);
    if (text) parts.push({ page, layer, range: part, text });
  }
  return parts.length ? parts : null;
}

export interface Stretch {
  x: number;
  y: number;
}

/**
 * How much the text holding `mark` is scaled on screen, or null where it is turned (the drawn
 * outline is worked out for level text). pdf.js fits each span to the printed glyphs with a
 * transform; anywhere else a mark is taken as unscaled.
 */
export function stretchOf(mark: Element): Stretch | null {
  const layer = textLayerOf(mark);
  if (!layer) return { x: 1, y: 1 };
  if (Number(layer.dataset.mainRotation ?? 0) % 360) return null;
  const span = mark.closest('span:not(.markedContent)');
  if (!span) return { x: 1, y: 1 };
  const { a, b, c, d } = new DOMMatrixReadOnly(getComputedStyle(span).transform);
  return b || c ? null : { x: a, y: d };
}

const widths = new WeakMap<Element, number>();
let sizes: ResizeObserver | null = null;

/** Calls `redraw` for a text layer whose size changes under its marks; before that frame is painted */
export function watchTextLayer(mark: Element, redraw: (layer: Element) => void): void {
  const layer = textLayerOf(mark);
  if (!layer || widths.has(layer)) return;
  widths.set(layer, layer.getBoundingClientRect().width);
  sizes ??= new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const { width } = target.getBoundingClientRect();
      // Zero while pdf.js hides it mid-zoom: its real size follows
      if (!width || width === widths.get(target)) continue;
      widths.set(target, width);
      redraw(target);
    }
  });
  sizes.observe(layer);
}
