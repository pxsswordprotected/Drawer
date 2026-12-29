import { useDrawerStore, type DrawerState } from '@/store/drawerStore';
import type { Highlight } from '@/shared/types';
import { debugLog, excerpt, pageTextIncludes, snippetOf } from '@/shared/debugLog';
import { nodeAtXPath, resolveHighlight } from './anchoring';
import { pageUrl } from '@/shared/pageUrl';
import { inTextLayer, renderedTextLayer, stretchOf, watchTextLayer, type Stretch } from './pdfLayer';
import { DRAWER_CONFIG, isMetalColor } from '@/shared/constants';
import {
  beginConnectorRetract,
  cancelConnectorRetract,
  completeConnectorRetract,
} from './connectorRetract';

// --- Seeded PRNG utilities ---

function hashSeed(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return h;
}

function mulberry32(seed: number): () => number {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// Mark press timing. Releasing before CLICK_GRACE_MS is a click (opens the drawer);
// holding until HOLD_DELETE_MS deletes the highlight.
const FEEDBACK_DELAY_MS = 150; // press length before the delete feedback (shrink) starts
const CLICK_GRACE_MS = 250; // shorter releases still count as a click, even after feedback started
const HOLD_DELETE_MS = 900; // total press length that deletes

// Unfocused marks fade their colour while another highlight is focused (see initMarkDimming)
const DIM_VAR = '--drawer-mark-dim';
const DIM_LEVEL = 0.4; // colour factor for unfocused marks (text keeps full contrast)
// Each line's own strength, a small ± around 1 (see markCss); separate from the focus dimming
const TONE_VAR = '--drawer-mark-tone';

// Per-line strokes (see "Per-line strokes" below)
const WOBBLE_PX = 2.6; // each line's paint sits up to this far above or below centre
const OVERSHOOT_SPREAD_EM = 0.06; // a line's ends reach up to this much past the base 0.34em / 0.16em
const THICKNESS_SPREAD = 0.15; // each line's height varies by up to this share
const TONE_SPREAD = 0.2; // each line's strength varies by up to this share
const BASE_STRENGTH = 1.15; // every stroke's opacity is multiplied by this (values past 100% just saturate)
// Curved outline: each line's mark is clipped to a hand-drawn shape (see outlinePath)
const CURVE_EDGE_PX = 3.2; // how far a top or bottom edge wanders from straight
const CURVE_SPACING_PX = 115; // distance between the bumps along an edge
const CURVE_RANDOMNESS = 0.5; // 0: each edge a single smooth bow; 1: only random bumps
const CURVE_TILT_PX = 2; // a line droops or climbs by up to this much across its length
const CURVE_SLANT_PX = 2.4; // the two ends of a line are cut at an angle of up to this much
const CURVE_CAP = 0.1; // roundness of a line's ends: 0 straight cut, 1 as round as the padding allows
const CURVE_ROOM_PX = CURVE_EDGE_PX + CURVE_TILT_PX / 2; // extra padding above and below for the outline to wander in
const CLIP_BLEED_PX = 2; // see outlinePath: clips reach this far past a box where marks join
const GROW_MS = 450; // one line drawing in
const EXIT_MS = 180; // every line leaving at once
// The last line starts this long after the first when a highlight has two lines; each extra line adds
// STAGGER_GROWTH_MS to that span, up to STAGGER_CAP_MS (see staggerStep)
const STAGGER_PAIR_MS = 100;
const STAGGER_GROWTH_MS = 30;
const STAGGER_CAP_MS = 600;
const RELAYOUT_DEBOUNCE_MS = 150;
const EASE = 'cubic-bezier(0.25, 1, 0.5, 1)';
const GROW_TRANSITION = `background-size ${GROW_MS}ms ${EASE}`;
const EXIT_TRANSITION = `background-size ${EXIT_MS}ms ${EASE}`;
const DIM_TRANSITION = `${DIM_VAR} 150ms cubic-bezier(0.19, 1, 0.22, 1)`; // same duration and easing as the drawer's exit animation
// Each mark carries its colour in a variable so a recolor is a one-property change that fades
const COLOR_VAR = '--drawer-mark-color';
const COLOR_TRANSITION = `${COLOR_VAR} 150ms cubic-bezier(0.19, 1, 0.22, 1)`;
const TONE_TRANSITION = `${TONE_VAR} 150ms cubic-bezier(0.19, 1, 0.22, 1)`; // the fade out of a blink
// Everything a mark's paint may animate between, besides its size
const PAINT_TRANSITIONS = `${DIM_TRANSITION}, ${COLOR_TRANSITION}, ${TONE_TRANSITION}`;
const MARK_SELECTOR = 'mark[data-highlight-id]';
// Highlights drawn by paintQuote on an extension page: they can be held to delete, not clicked
const pictures = new Set<string>();

// ─── Marks leave the page's text alone ───
//
// A <mark> only wraps text: no padding, margin, border, background or clip. Padding that is not a whole
// pixel makes the browser round the box and the text separately, which moves a line by a pixel, and a
// clip-path on the element that holds the text trims descenders. So the stroke is a child layer behind
// the text instead, sized like the old padded box, and the mark itself changes nothing about the text.
// A mark still broken over several lines (the page just reflowed, until it is redrawn) paints itself,
// flat, with no layer.
const PAINT_TAG = 'drawer-mark-paint';

/**
 * A mark's paint layer, if it has one: always its first child, read from the DOM so no script instance
 * can lose track of one. It goes before the text, never after: a layer after a line's trailing space can
 * land on the next line, which gives the mark a second, empty line box.
 */
function paintLayer(mark: HTMLElement): HTMLElement | null {
  const first = mark.firstElementChild;
  return first?.localName === PAINT_TAG ? (first as HTMLElement) : null;
}

/** What carries a mark's stroke: its paint layer, or the mark itself when it has none */
const surface = (mark: HTMLElement): HTMLElement => paintLayer(mark) ?? mark;

/** The boxes a mark's stroke is drawn in, one per line: where its tooltip and connector attach */
export function strokeRects(mark: HTMLElement): DOMRect[] {
  return Array.from(surface(mark).getClientRects());
}

/** Sets the stroke's size; `sizeTransition` (the background-size part only) replaces its transition when given */
function setStroke(mark: HTMLElement, size: string, sizeTransition?: string): void {
  const s = surface(mark);
  if (sizeTransition) {
    const list = s === mark ? `${sizeTransition}, ${PAINT_TRANSITIONS}` : sizeTransition;
    s.style.setProperty('transition', list, 'important');
  }
  s.style.setProperty('background-size', size, 'important');
}

function removePaint(mark: HTMLElement): void {
  paintLayer(mark)?.remove();
}

// The text nodes we cut (a selection's ends, line breaks, wrapped lines), each mapped to the node it was
// cut from. Deleting a highlight sews neighbouring pieces of the same node back together, so the page's
// text ends up as it was: left in pieces, the browser shapes and paints each piece on its own and the
// text no longer matches the original down to the pixel. Only our own cuts are ever joined.
const origin = new WeakMap<Text, Text>();

function cutText(node: Text, offset: number): Text {
  const tail = node.splitText(offset);
  const from = origin.get(node) ?? node;
  origin.set(node, from);
  origin.set(tail, from);
  return tail;
}

/** Joins neighbouring pieces of one cut node among the siblings from `from` up to (not including) `until` */
function sewText(parent: Node, from: Node | null, until: Node | null): void {
  let node = from ?? parent.firstChild;
  while (node && node !== until) {
    const next: Node | null = node.nextSibling;
    if (node instanceof Text && next instanceof Text) {
      const root = origin.get(node);
      if (root && root === origin.get(next)) {
        node.appendData(next.data);
        origin.delete(next);
        next.remove();
        continue;
      }
    }
    node = next;
  }
}

/** Takes a mark off its text and sews the text back together where we had cut it */
function unwrapMark(mark: HTMLElement): void {
  const parent = mark.parentNode;
  if (!parent) return;
  removePaint(mark);
  const before = mark.previousSibling;
  const stop = mark.nextSibling?.nextSibling ?? null;
  while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
  parent.removeChild(mark);
  sewText(parent, before, stop);
}

/** The mark's colour at `alpha`% opacity, scaled by the base strength, the focus dimming and the line's own strength */
const tint = (alpha: number) =>
  `color-mix(in srgb, var(${COLOR_VAR}) calc(${alpha}% * ${BASE_STRENGTH} * var(${DIM_VAR}, 1) * var(${TONE_VAR}, 1)), transparent)`;

/**
 * Attaches pointer and click handlers directly to a <mark> element.
 * Direct attachment avoids host pages with stopPropagation() blocking events.
 */
function attachMarkClickHandler(mark: HTMLElement, highlightId: string): void {
  let pendingStartTimer: ReturnType<typeof setTimeout> | null = null;
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  let isLongPressCompleted = false;

  // True when the last press must not open the drawer: released after CLICK_GRACE_MS,
  // released off the highlight, or cancelled
  let isHoldInteraction = false;
  let pressStartTime = 0;

  let activeFragments: HTMLElement[] = [];
  let activePointerId: number | null = null;

  let isSelectionLocked = false;
  let originalUserSelect = '';
  let originalWebkitUserSelect = '';

  const preventSelect = (e: Event) => {
    if (isSelectionLocked) e.preventDefault();
  };

  const restoreSelectionState = () => {
    if (isSelectionLocked) {
      document.body.style.userSelect = originalUserSelect;
      document.body.style.webkitUserSelect = originalWebkitUserSelect;
      document.removeEventListener('selectstart', preventSelect);
      isSelectionLocked = false;
    }
  };

  const abortHold = (e?: PointerEvent) => {
    if (activePointerId === null) return;
    if (e && e.pointerId !== activePointerId) return;
    removeReleaseListeners();

    if (pendingStartTimer) {
      clearTimeout(pendingStartTimer);
      pendingStartTimer = null;
    }

    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }

    restoreSelectionState();

    if (mark.hasPointerCapture(activePointerId)) {
      mark.releasePointerCapture(activePointerId);
    }

    activeFragments.forEach((frag) => setStroke(frag, '100% 100%', GROW_TRANSITION));
    cancelConnectorRetract([highlightId]);

    activeFragments = [];
    activePointerId = null;
  };

  const finalizeHoldDelete = () => {
    isLongPressCompleted = true;
    removeReleaseListeners();
    if (__DRAWER_DEBUG__) {
      debugLog('mark.holdDelete', {
        id: highlightId,
        ms: Math.round(performance.now() - pressStartTime),
      });
    }

    restoreSelectionState();

    if (activePointerId !== null && mark.hasPointerCapture(activePointerId)) {
      mark.releasePointerCapture(activePointerId);
    }

    //Immediately destroy the DOM elements!
    completeConnectorRetract([highlightId]);
    removeHighlightMarks(highlightId, { skipAnimation: true });

    useDrawerStore.getState().deleteHighlight(highlightId);

    activeFragments = [];
    activePointerId = null;
  };

  // Release is tracked on window: before pointer capture starts, the pointer can leave
  // the mark and be released elsewhere, which the mark itself would never see
  const onRelease = (e: PointerEvent) => {
    if (e.pointerId !== activePointerId) return;
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const releasedOnHighlight = !!hit?.closest(`mark[data-highlight-id="${highlightId}"]`);
    isHoldInteraction =
      !releasedOnHighlight || performance.now() - pressStartTime >= CLICK_GRACE_MS;
    if (__DRAWER_DEBUG__) {
      debugLog('mark.release', {
        id: highlightId,
        ms: Math.round(performance.now() - pressStartTime),
        onHighlight: releasedOnHighlight,
        countsAsClick: !isHoldInteraction,
      });
    }
    abortHold(e);
  };

  const onCancel = (e: PointerEvent) => {
    if (e.pointerId !== activePointerId) return;
    if (__DRAWER_DEBUG__)
      debugLog('mark.pressCancelled', { id: highlightId, pointerType: e.pointerType });
    isHoldInteraction = true;
    abortHold(e);
  };

  const removeReleaseListeners = () => {
    window.removeEventListener('pointerup', onRelease, true);
    window.removeEventListener('pointercancel', onCancel, true);
  };

  mark.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointerId = e.pointerId;
    pressStartTime = performance.now();
    isLongPressCompleted = false;
    isHoldInteraction = false;
    window.addEventListener('pointerup', onRelease, true);
    window.addEventListener('pointercancel', onCancel, true);

    activeFragments = Array.from(
      document.querySelectorAll(`mark[data-highlight-id="${highlightId}"]`)
    ) as HTMLElement[];

    // Delete feedback starts after FEEDBACK_DELAY_MS so quick clicks don't flicker
    pendingStartTimer = setTimeout(() => {
      pendingStartTimer = null;

      isSelectionLocked = true;
      originalUserSelect = document.body.style.userSelect;
      originalWebkitUserSelect = document.body.style.webkitUserSelect;
      document.body.style.userSelect = 'none';
      document.body.style.webkitUserSelect = 'none';
      document.addEventListener('selectstart', preventSelect);
      window.getSelection()?.removeAllRanges();

      if (activePointerId !== null) {
        mark.setPointerCapture(activePointerId);
      }

      activeFragments.forEach((frag) =>
        setStroke(frag, '0% 100%', `background-size ${HOLD_DELETE_MS - FEEDBACK_DELAY_MS}ms linear`)
      );
      beginConnectorRetract([highlightId], HOLD_DELETE_MS - FEEDBACK_DELAY_MS);

      pressTimer = setTimeout(() => {
        pressTimer = null;
        finalizeHoldDelete();
      }, HOLD_DELETE_MS - FEEDBACK_DELAY_MS);
    }, FEEDBACK_DELAY_MS);
  });

  mark.addEventListener('pointermove', (e) => {
    if (!pendingStartTimer && !pressTimer) return;
    if (e.pointerId !== activePointerId) return;

    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const isOverHighlight = hit?.closest(`mark[data-highlight-id="${highlightId}"]`);

    if (!isOverHighlight) {
      if (__DRAWER_DEBUG__) {
        debugLog('mark.dragOff', {
          id: highlightId,
          ms: Math.round(performance.now() - pressStartTime),
        });
      }
      isHoldInteraction = true; // dragged off: neither a click nor a delete
      abortHold(e);
    }
  });

  // A click on a highlight opens it, so double/triple-click must not also select the
  // word/paragraph. Only multi-click presses are blocked; drag-selection still works.
  // A library quote opens nothing, so there words can be picked as in any text.
  mark.addEventListener('mousedown', (e) => {
    if (e.detail >= 2 && !pictures.has(highlightId)) e.preventDefault();
  });

  mark.addEventListener('click', (e) => {
    e.stopPropagation();
    // A mark inside a link must not follow it: the click opens the highlight. Covers the click
    // that ends a hold-to-delete too (the mark is gone, the page must not navigate).
    e.preventDefault();

    if (__DRAWER_DEBUG__) {
      const store = useDrawerStore.getState();
      const result =
        isHoldInteraction || isLongPressCompleted
          ? 'blocked'
          : e.detail >= 2
            ? 'multiClickIgnored'
            : store.isOpen && store.selectedHighlightId === highlightId
              ? 'closeDrawer'
              : 'openDrawer';
      debugLog('mark.click', { id: highlightId, detail: e.detail, result });
    }

    if (pictures.has(highlightId)) return; // on the library there is nothing to open: only the hold

    // Block the click after a hold, drag-off, cancel, or delete
    if (isHoldInteraction || isLongPressCompleted) {
      e.preventDefault();

      // Reset the flag so you can still standard-click the highlight later if you aborted the delete
      isHoldInteraction = false;
      return;
    }

    // Second/third click of a double/triple-click: the first click already opened the drawer
    if (e.detail >= 2) return;

    const store = useDrawerStore.getState();

    if (store.isOpen && store.selectedHighlightId === highlightId) {
      store.closeDrawer();
      return;
    }

    store.setExpandedGroupUrl(pageUrl());
    store.openDrawer('mark');
    store.setPendingScrollHighlight(highlightId);
  });
}

// Whitespace/zero-width characters only
const BLANK_TEXT = /^[\s\u200b-\u200d]*$/;

const isInlineLevel = (node: Node | null): boolean =>
  !!node &&
  (node.nodeType === Node.TEXT_NODE ||
    (node.nodeType === Node.ELEMENT_NODE &&
      getComputedStyle(node as Element).display.startsWith('inline')));

/**
 * True for a whitespace-only text node that is layout filler rather than a space between
 * words: between blocks, or directly inside a flex/grid container. Such nodes render as
 * nothing, but wrapping one in a <mark> gives it a box (padding, background, and in
 * flex/grid a flex item), which highlights an empty line and shifts the layout. A space
 * between two inline siblings is real text and is kept so the highlight has no gap.
 */
function isLayoutWhitespace(node: Text): boolean {
  if (!BLANK_TEXT.test(node.data)) return false;
  const parent = node.parentElement;
  // A PDF's spaces are placed like any other text
  if (parent && inTextLayer(parent)) return false;
  const parentDisplay = parent ? getComputedStyle(parent).display : '';
  if (/flex|grid/.test(parentDisplay)) return true;
  return !(isInlineLevel(node.previousSibling) && isInlineLevel(node.nextSibling));
}

// white-space values that render a "\n" in text as a line break (not collapsed to a space)
const KEEPS_LINE_BREAKS = /^(pre|pre-wrap|pre-line|break-spaces)$/;
const LINE_BREAK_RUN = /[\r\n]+/;

/**
 * Wraps the selected text in <mark> elements on the host page DOM.
 * Handles multi-node selections via TreeWalker, processing in reverse
 * document order to avoid offset invalidation when splitting text nodes.
 * Returns how many layout-whitespace text nodes it skipped (for the debug log).
 */
export function applyHighlightToRange(
  range: Range,
  highlightId: string,
  color: string,
  animate = true
): number {
  const treeWalker = document.createTreeWalker(
    range.commonAncestorContainer,
    NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) => {
        // Range check first: it rejects most nodes under a large common ancestor
        // before the costlier closest() selector walk runs.
        if (!range.intersectsNode(node)) return NodeFilter.FILTER_REJECT;
        if (node.parentElement?.closest('mark[data-highlight-id]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    }
  );

  const textNodes: Text[] = [];
  let currentNode = treeWalker.nextNode();
  while (currentNode) {
    textNodes.push(currentNode as Text);
    currentNode = treeWalker.nextNode();
  }

  if (
    textNodes.length === 0 &&
    range.commonAncestorContainer.nodeType === Node.TEXT_NODE &&
    !range.commonAncestorContainer.parentElement?.closest('mark[data-highlight-id]')
  ) {
    textNodes.push(range.commonAncestorContainer as Text);
  }

  let skippedWhitespaceNodes = 0;
  const validTextNodes = textNodes.filter((textNode) => {
    let startOffset = 0;
    let endOffset = textNode.length;
    if (textNode === range.startContainer) startOffset = range.startOffset;
    if (textNode === range.endContainer) endOffset = range.endOffset;
    if (startOffset >= endOffset) return false;
    if (isLayoutWhitespace(textNode)) {
      skippedWhitespaceNodes++;
      return false;
    }
    return true;
  });

  // 1. Split text nodes at boundaries to isolate the exact selection
  // Doing this in reverse prevents offset shifting, then unshift builds a forward-ordered array.
  const exactNodes: Text[] = [];
  for (let i = validTextNodes.length - 1; i >= 0; i--) {
    const textNode = validTextNodes[i];
    let startOffset = 0;
    let endOffset = textNode.length;

    if (textNode === range.startContainer) startOffset = range.startOffset;
    if (textNode === range.endContainer) endOffset = range.endOffset;

    let targetNode = textNode;
    if (endOffset < textNode.length) {
      cutText(targetNode, endOffset);
    }
    if (startOffset > 0) {
      targetNode = cutText(targetNode, startOffset);
    }
    exactNodes.unshift(targetNode);
  }

  // 1b. In text that keeps its line breaks (pre / pre-wrap / pre-line), a "\n" is a real
  // line break inside the same text node. If a mark wraps it, every blank line gets its own
  // padded, highlighted fragment: an empty box with nothing in it (X/Twitter posts are one
  // text node like this). Cut the text at each line break and mark only the text between.
  const lineNodes: Text[] = [];
  for (const node of exactNodes) {
    if (!KEEPS_LINE_BREAKS.test(getComputedStyle(node.parentElement ?? document.body).whiteSpace)) {
      lineNodes.push(node);
      continue;
    }
    let rest: Text | null = node;
    while (rest) {
      const breakAt: number = rest.data.search(LINE_BREAK_RUN);
      if (breakAt === -1) {
        lineNodes.push(rest);
        break;
      }
      if (breakAt > 0) {
        const lineBreak: Text = cutText(rest, breakAt);
        lineNodes.push(rest);
        rest = lineBreak;
      }
      // rest now starts with the line break(s): leave them outside any mark
      const run: number = rest.data.match(LINE_BREAK_RUN)![0].length;
      skippedWhitespaceNodes++;
      rest = run < rest.length ? cutText(rest, run) : null;
    }
  }
  exactNodes.length = 0;
  exactNodes.push(...lineNodes);

  // 2. Group adjacent text nodes that share the same parent
  const chunks: Text[][] = [];
  let currentChunk: Text[] = [];

  for (let i = 0; i < exactNodes.length; i++) {
    const node = exactNodes[i];
    if (currentChunk.length === 0) {
      currentChunk.push(node);
    } else {
      const lastNode = currentChunk[currentChunk.length - 1];
      // Check if they are direct contiguous siblings in the DOM
      if (lastNode.nextSibling === node && lastNode.parentNode === node.parentNode) {
        currentChunk.push(node);
      } else {
        chunks.push(currentChunk);
        currentChunk = [node];
      }
    }
  }
  if (currentChunk.length > 0) {
    chunks.push(currentChunk);
  }

  // 3. Wrap each chunk in a <mark>. layoutHighlight cuts them into one mark per wrapped line and
  // gives them their look.
  for (const chunk of chunks) {
    const mark = document.createElement('mark');
    mark.setAttribute('data-highlight-id', highlightId);
    mark.style.setProperty(COLOR_VAR, color);
    chunk[0].parentNode!.insertBefore(mark, chunk[0]);
    chunk.forEach((node) => mark.appendChild(node));
  }
  // The preview, if one was showing, fades out while the lines draw in over it
  releaseSelectionPreview(highlightId);
  layoutHighlight(highlightId, animate);
  return skippedWhitespaceNodes;
}

// ─── Per-line strokes ───
//
// A highlight is drawn as one <mark> per wrapped line, like a highlighter lifted between lines: each
// line gets its own small variation (reach past the text at its ends, height, wobble, strength) and
// the lines draw in one after another. The variation is seeded from where a mark's text starts inside
// the highlight, not from its line number, so a re-wrap leaves unchanged lines looking the same.
// Padding only ever grows past the old 0.34em / 0.16em, so the click boxes never get smaller; the
// curved outline (see "Curved outlines") then clips what can be clicked to the drawn shape.

interface MarkLook {
  id: string;
  offset: number; // characters of the highlight before this mark
  lineOffset: number; // same, for the first mark on this mark's line (vertical look is shared per line)
  totalLen: number; // characters in the whole highlight
  line: number; // which visual line of the highlight the mark is on (marks on one line share a shape)
  startsLine: boolean; // the mark begins a visual line: it gets the rounded, padded start
  endsLine: boolean; // ...or ends one: the rounded, padded end (marks inside a line meet flat)
  rtl: boolean;
  metal: boolean; // the grey metal colour: a brushed fill (metalImage) instead of a tinted ramp
}

/** Which physical sides of a mark are line ends (rounded, padded); marks inside a line meet flat there */
function lineEnds(look: MarkLook): { left: boolean; right: boolean } {
  return {
    left: look.rtl ? look.endsLine : look.startsLine,
    right: look.rtl ? look.startsLine : look.endsLine,
  };
}

/** The fill's random choices, made once per line so every mark on it draws the same ramp */
function lineFill(look: MarkLook) {
  const rand = mulberry32(hashSeed(`${look.id}@${look.lineOffset}#fill`));
  const angle1 = clamp(173 + rand() * 4, 173, 177);
  const angle2 = clamp(81 + rand() * 5, 81, 86);
  const lead = Math.round(clamp(25 + (rand() * 6 - 3), 22, 28));
  const trail = Math.round(clamp(40 + (rand() * 6 - 3), 37, 43));
  const mid1 = Math.round(clamp(88 + clamp(rand() * 4 - 2, -2, 2), 86, 92));
  const mid2 = Math.round(clamp(72 + clamp(rand() * 4 - 2, -2, 2), 70, 76));
  // The ramp's strong ends: the lead end is the line's start, so the right end in right-to-left text
  return {
    angle1,
    angle2,
    left: look.rtl ? trail : lead,
    right: look.rtl ? lead : trail,
    mid1,
    mid2,
  };
}

/** Where a mark sits on its line, for a fill that runs unbroken across the marks of one line */
interface LineSlice {
  markX: number; // px from the line's left edge to the mark's
  lineWidth: number;
  height: number; // the marks' (shared) height
}

/**
 * The two fill gradients (a soft band across the height, and a ramp along the line). A lone mark lays
 * them out in percentages of its own box. A mark that is one of several on a line (a highlight crossing
 * <em>, <a>…) gets the same stops in px for the whole line instead: a stop at fraction f of the line's
 * gradient length L sits at f * L - markX * sin(angle) in the mark's own gradient (the box-size terms
 * cancel), so the ramp does not restart in every mark. In px the fill wipes in as it grows instead of
 * scaling in.
 */
function fillImage(look: MarkLook, slice?: LineSlice): string {
  const fill = lineFill(look);
  const stop = (fraction: number, angle: number) => {
    if (!slice) return `${fraction * 100}%`;
    const rad = (angle * Math.PI) / 180;
    const length =
      slice.lineWidth * Math.abs(Math.sin(rad)) + slice.height * Math.abs(Math.cos(rad));
    return `${(fraction * length - slice.markX * Math.sin(rad)).toFixed(1)}px`;
  };
  const a1 = fill.angle1.toFixed(1);
  const a2 = fill.angle2.toFixed(1);
  const band = `linear-gradient(${a1}deg, transparent ${stop(0.2, fill.angle1)}, ${tint(15)} ${stop(0.5, fill.angle1)}, transparent ${stop(0.8, fill.angle1)})`;
  const ramp = `linear-gradient(${a2}deg, ${tint(100 - fill.left)} ${stop(0, fill.angle2)}, ${tint(100 - fill.mid1)} ${stop(0.04, fill.angle2)}, ${tint(100 - fill.mid2)} ${stop(0.96, fill.angle2)}, ${tint(100 - fill.right)} ${stop(1, fill.angle2)})`;
  return `${band}, ${ramp}`;
}

// ─── Metal ───
//
// A brushed grey instead of a flat tint: a soft grey base, faint grain in long horizontal streaks,
// broad diagonal light and shadow bands, and a lift at the top and a shade at the bottom. The base
// takes its colour from the mark's colour variable (the palette's grey); the rest is neutral. Every
// layer fades with the focus dimming like the colours do.
const METAL_ALPHA = 0.54; // the base grey's opacity (the line's own strength still varies it)
const METAL_GRAIN_ALPHA = 0.2; // opacity of the grain
const METAL_GRAIN_STREAK_PX = 600; // how long the grain's streaks run
const METAL_GRAIN_FINENESS = 0.1; // how quickly the grain changes down the line (higher is finer)
const METAL_GRAIN_VARIANTS = 4; // each line picks one of these noise patterns
const METAL_LIGHT_PERCENT = 8; // light bands, as a share of white
const METAL_SHADE_PERCENT = 7.2; // shadow bands, as a share of black
const METAL_BAND_PERIOD_PX = 260; // distance from one light band to the next
const METAL_BAND_ANGLE_DEG = 69;
const METAL_BAND_HARDNESS = 0.12; // 0: bands melt into the base; 1: sharp edges
const METAL_LIFT_PERCENT = 4; // white at the top of the stroke
const METAL_DROP_PERCENT = 16; // black at the bottom of the stroke
// The grain is stretched over the whole mark, so its streaks scale with the line's length. Fading it
// with the dimming needs cross-fade (Chromium); elsewhere it just stays at full strength.
const CROSS_FADE =
  typeof CSS !== 'undefined' &&
  CSS.supports(
    'background-image',
    '-webkit-cross-fade(linear-gradient(red, red), linear-gradient(blue, blue), 50%)'
  );
const grains = new Map<number, string>();

/** One of the noise patterns as a CSS image: SVG turbulence, long streaks along x, stretched to the mark's box */
function metalGrain(variant: number): string {
  let image = grains.get(variant);
  if (!image) {
    const frequency = `${(1 / METAL_GRAIN_STREAK_PX).toFixed(5)} ${METAL_GRAIN_FINENESS}`;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="48" viewBox="0 0 600 48" preserveAspectRatio="none">` +
      `<filter id="f" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">` +
      `<feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="3" seed="${variant + 1}"/>` +
      `<feColorMatrix type="matrix" values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 ${METAL_GRAIN_ALPHA}"/>` +
      `</filter><rect width="100%" height="100%" filter="url(#f)"/></svg>`;
    image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    grains.set(variant, image);
  }
  return CROSS_FADE
    ? `-webkit-cross-fade(${image}, linear-gradient(transparent, transparent), calc((1 - var(${DIM_VAR}, 1)) * 100%))`
    : image;
}

/**
 * The four metal layers, top first: grain, bands, top-to-bottom shading, base grey. The bands are laid
 * out in px along their gradient, so every line catches the same light; for a mark that is one of several
 * on a line their phase is shifted by where the mark starts (see fillImage) and they run on across it.
 */
function metalImage(look: MarkLook, slice?: LineSlice): string {
  const rand = mulberry32(hashSeed(`${look.id}@${look.lineOffset}#metal`));
  const phase = rand() * METAL_BAND_PERIOD_PX;
  const grain = metalGrain(Math.floor(rand() * METAL_GRAIN_VARIANTS));
  const rad = (METAL_BAND_ANGLE_DEG * Math.PI) / 180;
  const shift = phase - (slice ? slice.markX * Math.sin(rad) : 0);
  const at = (offset: number) => `${(shift + offset).toFixed(1)}px`;
  const fade = (colour: string, percent: number) =>
    `color-mix(in srgb, ${colour} calc(${percent}% * var(${DIM_VAR}, 1)), transparent)`;

  const period = METAL_BAND_PERIOD_PX;
  const soft = (1 - METAL_BAND_HARDNESS) * 0.12 * period + 1; // width of a band's soft edge
  const lightHalf = 0.08 * period;
  const shadeHalf = 0.12 * period;
  const lightAt = 0.25 * period;
  const shadeAt = 0.7 * period;
  const light = fade('white', METAL_LIGHT_PERCENT);
  const shade = fade('black', METAL_SHADE_PERCENT);
  const bands =
    `repeating-linear-gradient(${METAL_BAND_ANGLE_DEG}deg, transparent ${at(0)}, transparent ${at(lightAt - lightHalf - soft)}, ` +
    `${light} ${at(lightAt - lightHalf)}, ${light} ${at(lightAt + lightHalf)}, transparent ${at(lightAt + lightHalf + soft)}, ` +
    `transparent ${at(shadeAt - shadeHalf - soft)}, ${shade} ${at(shadeAt - shadeHalf)}, ${shade} ${at(shadeAt + shadeHalf)}, ` +
    `transparent ${at(shadeAt + shadeHalf + soft)}, transparent ${at(period)})`;
  const vertical = `linear-gradient(180deg, ${fade('white', METAL_LIFT_PERCENT)} 0%, transparent 42%, transparent 58%, ${fade('black', METAL_DROP_PERCENT)} 100%)`;
  const base = `color-mix(in srgb, var(${COLOR_VAR}) calc(${METAL_ALPHA * 100}% * var(${DIM_VAR}, 1) * var(${TONE_VAR}, 1)), transparent)`;
  return `${grain}, ${bands}, ${vertical}, linear-gradient(${base}, ${base})`;
}

/** The mark's fill: the grey metal's layers, or the colour's tinted ramp (`slice`: see fillImage) */
const strokeImage = (look: MarkLook, slice?: LineSlice): string =>
  look.metal ? metalImage(look, slice) : fillImage(look, slice);

/**
 * What sizes and places a mark's paint, from its look: padding in em (the overshoot where a line ends,
 * 0 elsewhere), the paint's vertical wobble in px, and the line's own strength. The padding strings go
 * straight into CSS.
 */
function strokeMetrics(look: MarkLook) {
  // One line's height, wobble and strength, shared by every mark on that line so they meet cleanly
  const lineRand = mulberry32(hashSeed(`${look.id}@${look.lineOffset}#line`));
  const lengthFactor = look.totalLen < 15 ? 1.08 : look.totalLen > 80 ? 0.93 : 1.0;
  const thicknessBias = clamp(0.96 + lineRand() * 0.08, 0.96, 1.04);
  const spread = (amount: number) => 1 + (lineRand() - 0.5) * 2 * amount;
  const finalThickness = clamp(lengthFactor * thicknessBias, 0.92, 1.1) * spread(THICKNESS_SPREAD);
  const wobble = (lineRand() - 0.5) * 2 * WOBBLE_PX;
  const tone = spread(TONE_SPREAD);

  const padTop = (0.27 * finalThickness).toFixed(3);
  const padBot = (0.03 * finalThickness).toFixed(3);

  // How far the stroke reaches past the text at each end: the line's own luck, per end
  const endRand = mulberry32(hashSeed(`${look.id}@${look.offset}#ends`));
  const ends = lineEnds(look);
  const pLeft = ends.left ? (0.34 + endRand() * OVERSHOOT_SPREAD_EM).toFixed(3) : '0';
  const pRight = ends.right ? (0.16 + endRand() * OVERSHOOT_SPREAD_EM).toFixed(3) : '0';
  return { padTop, padBot, pLeft, pRight, wobble, tone };
}

/**
 * The stroke's paint: fill, rounded corners and where the fill sits. `size` is its background-size,
 * `transition` its full transition list.
 */
function paintCss(look: MarkLook, size: string, transition: string): string {
  const { wobble } = strokeMetrics(look);
  const rand = mulberry32(hashSeed(`${look.id}@${look.offset}`));

  const rLeft = clamp(0.1 + (rand() * 0.12 - 0.06), 0.04, 0.58);
  const rRight = clamp(0.5 + (rand() * 0.12 - 0.06), 0.04, 0.58);
  const rWobble = rand() * 0.08 - 0.04;
  const br = [
    rLeft.toFixed(2),
    rRight.toFixed(2),
    clamp(0.15 + (rand() * 0.12 - 0.06), 0.04, 0.58).toFixed(2),
    clamp(0.4 + (rand() * 0.12 - 0.06), 0.04, 0.58).toFixed(2),
    clamp(0.5 + rWobble, 0.04, 0.58).toFixed(2),
    clamp(0.1 + rWobble, 0.04, 0.58).toFixed(2),
    clamp(0.4 + rWobble, 0.04, 0.58).toFixed(2),
    clamp(0.15 + rWobble, 0.04, 0.58).toFixed(2),
  ];

  const { left: applyLeftEdge, right: applyRightEdge } = lineEnds(look);

  const radius = `${applyLeftEdge ? br[0] : '0'}em ${applyRightEdge ? br[1] : '0'}em ${applyRightEdge ? br[2] : '0'}em ${applyLeftEdge ? br[3] : '0'}em / ${applyLeftEdge ? br[4] : '0'}em ${applyRightEdge ? br[5] : '0'}em ${applyRightEdge ? br[6] : '0'}em ${applyLeftEdge ? br[7] : '0'}em`;
  const position = `left calc(50% + ${wobble.toFixed(2)}px)`; // the offset moves only the paint, never the text

  return `
       background-color: transparent !important;
       background-image: ${strokeImage(look)} !important;
       border-radius: ${radius} !important;
       box-shadow: none !important;
       -webkit-box-decoration-break: clone !important;
       box-decoration-break: clone !important;
       background-clip: border-box !important;
       background-origin: padding-box !important;
       background-blend-mode: normal !important;
       background-position: ${Array(look.metal ? 4 : 2)
         .fill(position)
         .join(', ')} !important;
       background-repeat: no-repeat !important;
       background-size: ${size} !important;
       transition: ${transition} !important;
     `;
}

/**
 * A stroke's paint layer: the box the old padded mark had (the text's box grown by the stroke's padding
 * and the room the curved outline wanders in), behind the mark's text. It takes the mark's colour and
 * dimming through `inherit` (they are registered not to inherit, so they would not reach it otherwise).
 */
function layerCss(look: MarkLook, size: string, transition: string): string {
  const { padTop, padBot, pLeft, pRight } = strokeMetrics(look);
  return `
       ${COLOR_VAR}: inherit;
       ${DIM_VAR}: inherit;
       position: absolute !important;
       display: block !important;
       box-sizing: border-box !important;
       top: calc(-1 * (${padTop}em + ${CURVE_ROOM_PX}px)) !important;
       bottom: calc(-1 * (${padBot}em + ${CURVE_ROOM_PX}px)) !important;
       left: -${pLeft}em !important;
       right: -${pRight}em !important;
       width: auto !important;
       height: auto !important;
       z-index: -1 !important;
       margin: 0 !important;
       padding: 0 !important;
       border: 0 !important;
       font-size: inherit !important;
       cursor: pointer !important;
       pointer-events: auto !important;
       opacity: 1 !important;
       filter: none !important;
       mix-blend-mode: normal !important;
       transform: none !important;
       float: none !important;
       ${paintCss(look, size, transition)}
     `;
}

/**
 * The mark's own inline style: its colour and strength (the stroke reads them) and resets that keep the
 * page's styling of <mark> off the text. `selfPaint` is the stroke, for a mark that paints itself.
 */
function markCss(look: MarkLook, color: string, selfPaint?: string): string {
  const { tone } = strokeMetrics(look);
  return `
       ${COLOR_VAR}: ${color};
       ${TONE_VAR}: ${tone.toFixed(3)};
       background: none !important;
       border: 0 !important;
       border-radius: 0 !important;
       margin: 0 !important;
       padding: 0 !important;
       box-shadow: none !important;
       color: inherit !important;
       font: inherit !important;
       letter-spacing: inherit !important;
       word-spacing: inherit !important;
       text-transform: inherit !important;
       text-shadow: inherit !important;
       text-decoration: none !important;
       white-space: inherit !important;
       vertical-align: baseline !important;
       cursor: pointer !important;
       display: inline !important;
       position: relative !important;
       inset: auto !important;
       isolation: isolate !important;
       z-index: auto !important;
       opacity: 1 !important;
       filter: none !important;
       mix-blend-mode: normal !important;
       outline: none !important;
       float: none !important;
       transform: none !important;
       clip-path: none !important;
       mask: none !important;
       -webkit-text-fill-color: currentcolor !important;
       transition: ${PAINT_TRANSITIONS} !important;
       ${selfPaint ?? ''}
     `;
}

const LINE_TOLERANCE = 0.5; // boxes sharing more than this share of the shorter one's height are on one line
const sameLine = (a: DOMRect, b: DOMRect) =>
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >
  LINE_TOLERANCE * Math.min(a.height, b.height);
const visibleBoxes = (el: Element | Range) =>
  Array.from(el.getClientRects()).filter((r) => r.height > 0);

/** Top of the first box at or after `from` (characters collapsed to no box are skipped), or null */
function textTop(node: Text, from: number, range: Range): number | null {
  for (let k = from; k < node.length; k++) {
    range.setStart(node, k);
    range.setEnd(node, k + 1);
    const box = visibleBoxes(range)[0];
    if (box) return box.top;
  }
  return null;
}

/** Offsets in `node` where a new visual line starts (each at the line's first visible character). */
function lineStarts(node: Text, range: Range): number[] {
  range.selectNodeContents(node);
  if (visibleBoxes(range).length <= 1) return [];
  let top = textTop(node, 0, range);
  if (top === null) return [];
  const starts: number[] = [];
  let from = 0;
  for (;;) {
    // Tops never decrease along the text, so the first character below this line is found by bisection
    let lo = from + 1;
    let hi = node.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const t = textTop(node, mid, range);
      if (t !== null && t > top + 4) hi = mid;
      else lo = mid + 1;
    }
    let at = lo;
    while (at < node.length && /\s/.test(node.data[at])) at++;
    if (at >= node.length) break;
    starts.push(at);
    top = textTop(node, at, range) ?? top;
    from = at;
  }
  return starts;
}

/** Cuts a mark (text nodes only) into one mark per visual line; returns them in order. */
function splitIntoLines(mark: HTMLElement, id: string, range: Range): HTMLElement[] {
  const kids = Array.from(mark.childNodes);
  if (kids.length === 0 || !kids.every((n) => n.nodeType === Node.TEXT_NODE)) return [mark];
  const parent = mark.parentElement;
  if (parent && getComputedStyle(parent).writingMode !== 'horizontal-tb') return [mark];

  const pieces: Text[] = [];
  for (const node of kids as Text[]) {
    const tails: Text[] = [];
    const cuts = lineStarts(node, range);
    for (let i = cuts.length - 1; i >= 0; i--) tails.unshift(cutText(node, cuts[i]));
    pieces.push(node, ...tails);
  }

  const groups: Text[][] = [];
  let previous: DOMRect | null = null;
  for (const piece of pieces) {
    range.selectNodeContents(piece);
    const box = visibleBoxes(range)[0] ?? null;
    if (groups.length === 0 || (box && previous && !sameLine(previous, box))) groups.push([piece]);
    else groups[groups.length - 1].push(piece);
    if (box) previous = box;
  }

  const marks = [mark];
  for (let g = 1; g < groups.length; g++) {
    const next = document.createElement('mark');
    next.setAttribute('data-highlight-id', id);
    marks[g - 1].after(next);
    next.append(...groups[g]);
    marks.push(next);
  }
  return marks;
}

interface MarkLines {
  startsLine: boolean[];
  endsLine: boolean[];
  wrapped: boolean; // some mark is still broken over several lines (the page reflowed)
}

function measureLines(marks: HTMLElement[]): MarkLines {
  const range = document.createRange();
  // The text's boxes, not the strokes': a stroke grows with the curve and must not decide what is a line
  const boxes = marks.map((m) => {
    for (const child of m.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE) continue;
      range.selectNodeContents(child);
      const box = visibleBoxes(range)[0];
      if (box) return box;
    }
    return null;
  });
  const joined = (i: number) => {
    const a = boxes[i];
    const b = boxes[i + 1];
    return !!a && !!b && sameLine(a, b);
  };
  return {
    startsLine: marks.map((_, i) => i === 0 || !joined(i - 1)),
    endsLine: marks.map((_, i) => i === marks.length - 1 || !joined(i)),
    wrapped: marks.some((m) => visibleBoxes(m).length > 1),
  };
}

const lineFlags = (m: MarkLines) => m.startsLine.map((s) => (s ? '1' : '0')).join('');
const laidOut = new Map<string, string>(); // highlight id -> line structure it was last drawn for
const handled = new WeakSet<HTMLElement>(); // marks that already have their press handlers

/**
 * Delay between one line starting and the next, from how many lines the highlight has. Few lines get a
 * wide gap so the staggering can be seen (two lines: STAGGER_PAIR_MS); the total span grows with every
 * extra line, so a long highlight gets a tight gap and still finishes drawing quickly (capped).
 */
function staggerStep(lineCount: number): number {
  if (lineCount < 2) return 0; // a single line just draws
  const span = Math.min(STAGGER_CAP_MS, STAGGER_PAIR_MS + STAGGER_GROWTH_MS * (lineCount - 2));
  return span / (lineCount - 1);
}

// ─── Curved outlines ───
//
// Every mark is clipped to a smooth closed curve: points jittered along its top and bottom edges, with
// slanted, rounded ends. The wobble is a function of the position along the *line*, not the mark, so
// marks that meet inside a line (a highlight crossing a bold word) join without a step. The marks'
// real sizes are measured here, so this runs once they are styled and laid out. Where it cannot run
// (the mark still wraps, or has no box) the mark keeps its rounded rectangle.

type Point = [number, number];

interface LineShape {
  seed: string;
  left: number; // x of the line's left edge on screen
  width: number;
  bowTop: number; // -1..1: which way, and how much, each edge bows over the whole line
  bowBottom: number;
  droop: number; // px the line sinks (+) or climbs (-) from its left end to its right
}

/** Smooth noise in [-1, 1] along a line: a random value every CURVE_SPACING_PX, eased between them */
function edgeNoise(seed: string, x: number): number {
  const knot = Math.floor(x / CURVE_SPACING_PX);
  const t = x / CURVE_SPACING_PX - knot;
  const value = (k: number) => mulberry32(hashSeed(`${seed}#${k}`))() * 2 - 1;
  const eased = t * t * (3 - 2 * t);
  return value(knot) * (1 - eased) + value(knot + 1) * eased;
}

/** How far an edge sits from straight, `x` px along its line (+ is down) */
function edgeOffset(line: LineShape, side: 'top' | 'bottom', x: number): number {
  const t = clamp(x / line.width, 0, 1);
  const bow = (side === 'top' ? line.bowTop : line.bowBottom) * Math.sin(Math.PI * t);
  const noise = edgeNoise(`${line.seed}#${side}`, x);
  const s = clamp((1 - CURVE_RANDOMNESS) * bow + CURVE_RANDOMNESS * noise, -1, 1);
  return CURVE_EDGE_PX * s + line.droop * (t - 0.5);
}

/** Cubic Bézier segments through `pts` (Catmull-Rom), continuing from the path's current point */
function throughPoints(pts: Point[]): string {
  const f = (v: number) => v.toFixed(1);
  let d = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    d += ` C ${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)}`;
    d += ` ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return d;
}

/** The outline of a mark (`box` is its border box) as an SVG path for `clip-path: path()`, or null */
function outlinePath(
  look: MarkLook,
  box: Box,
  line: LineShape,
  padLeft: number,
  padRight: number
): string | null {
  const w = box.width;
  const h = box.height;
  const ends = lineEnds(look);
  const rand = mulberry32(hashSeed(`${look.id}@${look.offset}#caps`));
  // An end of the line: how far its curve bulges outward, and where its top and bottom corners sit.
  // A side where the mark meets another one on the same line is a straight cut that reaches past the
  // box: the clip's antialiased edge would otherwise thin the paint to a pale hairline at every join.
  const end = (isEnd: boolean, pad: number) => {
    const slant = (rand() * 2 - 1) * CURVE_SLANT_PX;
    if (!isEnd) return { bulge: 0, a: -CLIP_BLEED_PX, b: -CLIP_BLEED_PX };
    const bulge = CURVE_CAP * clamp(pad * 1.15, 0, 40);
    const inset = bulge * 0.75 + 0.5;
    const room = Math.max(pad - inset, 0);
    const s = clamp(slant, -room, room);
    return { bulge, a: inset + Math.max(s, 0), b: inset + Math.max(-s, 0) };
  };
  const left = end(ends.left, padLeft);
  const right = end(ends.right, padRight);
  const xTopL = left.a;
  const xBotL = left.b;
  const xTopR = w - right.b;
  const xBotR = w - right.a;
  const span = Math.max(xTopR, xBotR) - Math.min(xTopL, xBotL);
  if (span < 8) return null;

  const n = Math.max(1, Math.round(span / CURVE_SPACING_PX));
  const alongLine = box.left - line.left; // where this mark starts along its line
  const top: Point[] = [];
  const bottom: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const xt = xTopL + (xTopR - xTopL) * t;
    const xb = xBotL + (xBotR - xBotL) * t;
    const yt = CURVE_ROOM_PX + edgeOffset(line, 'top', alongLine + xt);
    const yb = h - CURVE_ROOM_PX + edgeOffset(line, 'bottom', alongLine + xb);
    top.push([xt, yt]);
    bottom.push([xb, Math.max(yb, yt + 8)]); // the stroke never thins out of existence
  }

  const f = (v: number) => v.toFixed(1);
  const last = n;
  const rightCap = `C ${f(xTopR + right.bulge)} ${f(top[last][1])} ${f(xBotR + right.bulge)} ${f(bottom[last][1])} ${f(bottom[last][0])} ${f(bottom[last][1])}`;
  const leftCap = `C ${f(xBotL - left.bulge)} ${f(bottom[0][1])} ${f(xTopL - left.bulge)} ${f(top[0][1])} ${f(top[0][0])} ${f(top[0][1])}`;
  return `M ${f(top[0][0])} ${f(top[0][1])}${throughPoints(top)} ${rightCap}${throughPoints(bottom.slice().reverse())} ${leftCap} Z`;
}

type Box = Pick<DOMRect, 'left' | 'right' | 'width' | 'height'>;

interface StrokeShape {
  image: string | null; // the line-wide fill, for a mark that shares its line with others
  path: string | null; // the curved outline
}

/**
 * Lays out the paint of a highlight's marks from their measured border boxes: where several marks share
 * a line their fill runs on across them (see fillImage), and each gets its curved outline. `padding` is
 * each box's left and right padding; a mark that is not `drawable` (it still wraps) gets no outline.
 */
function strokeShapes(
  boxes: Box[],
  looks: MarkLook[],
  padding: Array<[number, number]>,
  drawable: boolean[],
  stretches: (Stretch | null)[] = []
): StrokeShape[] {
  const extent = new Map<number, { left: number; right: number; count: number }>();
  looks.forEach((look, i) => {
    const e = extent.get(look.line);
    if (!e) extent.set(look.line, { left: boxes[i].left, right: boxes[i].right, count: 1 });
    else {
      e.left = Math.min(e.left, boxes[i].left);
      e.right = Math.max(e.right, boxes[i].right);
      e.count++;
    }
  });
  const lineShapes = new Map<number, LineShape>();
  return looks.map((look, i) => {
    const e = extent.get(look.line)!;
    // Boxes are measured on screen; a mark inside stretched text is painted before the stretch
    const { x, y } = stretches[i] ?? { x: 1, y: 1 };
    const image =
      e.count > 1
        ? strokeImage(look, {
            markX: (boxes[i].left - e.left) / x,
            lineWidth: (e.right - e.left) / x,
            height: boxes[i].height / y,
          })
        : null;
    if (!drawable[i]) return { image, path: null };
    let shape = lineShapes.get(look.line);
    if (!shape) {
      const seed = `${look.id}@${look.lineOffset}#curve`;
      const rand = mulberry32(hashSeed(`${seed}#shape`));
      shape = {
        seed,
        left: e.left,
        width: Math.max(e.right - e.left, 1),
        bowTop: rand() * 2 - 1,
        bowBottom: rand() * 2 - 1,
        droop: (rand() < 0.5 ? -1 : 1) * CURVE_TILT_PX,
      };
      lineShapes.set(look.line, shape);
    }
    const path = outlinePath(look, boxes[i], shape, padding[i][0], padding[i][1]);
    return {
      image,
      // Every command of the path takes x, y pairs
      path:
        path && (x !== 1 || y !== 1)
          ? path.replace(
              /(-?[\d.]+) (-?[\d.]+)/g,
              (_, px, py) => `${(px / x).toFixed(1)} ${(py / y).toFixed(1)}`
            )
          : path,
    };
  });
}

/**
 * Finishes a highlight's marks once they are laid out: clips each to its curved outline, and where
 * several marks share a line, lays their fill out for the whole line so it runs unbroken.
 */
function shapeMarks(marks: HTMLElement[], looks: MarkLook[]): void {
  const layers = marks.map(surface);
  const boxes = layers.map((l) => l.getBoundingClientRect());
  // How far each stroke reaches past its text to the left and right (nothing for a mark that paints itself)
  const stretches = marks.map(stretchOf);
  const padding = layers.map((l, i): [number, number] => {
    if (l === marks[i]) return [0, 0];
    const style = getComputedStyle(l);
    const x = stretches[i]?.x ?? 1;
    return [-parseFloat(style.left) * x, -parseFloat(style.right) * x];
  });
  const shapes = strokeShapes(
    boxes,
    looks,
    padding,
    // Turned text keeps the plain rounded stroke
    marks.map((m, i) => layers[i] !== m && !!stretches[i] && visibleBoxes(m).length === 1),
    stretches
  );
  layers.forEach((layer, i) => {
    const { image, path } = shapes[i];
    if (image) layer.style.setProperty('background-image', image, 'important');
    if (path) layer.style.setProperty('clip-path', `path('${path}')`, 'important');
  });
}

/**
 * (Re)draws a highlight: joins its marks back into whole chunks, cuts them at the current line
 * breaks, and styles every piece. `animate` draws the lines in one after another (a new or restored
 * highlight); a re-layout after the page reflowed just swaps the shapes in place.
 */
function layoutHighlight(id: string, animate: boolean): void {
  const found = Array.from(
    document.querySelectorAll<HTMLElement>(`mark[data-highlight-id="${id}"]`)
  );
  if (found.length === 0) return;
  const color = found[0].style.getPropertyValue(COLOR_VAR);
  const range = document.createRange();
  // Strokes are rebuilt below; the marks must hold only text while they are merged and cut
  for (const mark of found) removePaint(mark);

  const chunks: HTMLElement[] = [];
  for (const mark of found) {
    const previous = chunks[chunks.length - 1];
    // Adjacent sibling marks of one highlight are pieces of the same chunk
    if (previous && mark.previousSibling === previous) {
      while (mark.firstChild) previous.appendChild(mark.firstChild);
      mark.remove();
    } else {
      chunks.push(mark);
    }
  }
  const marks = chunks.flatMap((chunk) => splitIntoLines(chunk, id, range));
  const lines = measureLines(marks);

  let offset = 0;
  let lineOffset = 0;
  let line = -1;
  const placed = marks.map((mark, i) => {
    if (lines.startsLine[i]) {
      lineOffset = offset;
      line++;
    }
    const at = { offset, lineOffset, line };
    offset += mark.textContent?.length ?? 0;
    return at;
  });
  const lineCount = line + 1;
  const step = staggerStep(lineCount);

  const metal = isMetalColor(color);
  const looks: MarkLook[] = marks.map((mark, i) => ({
    id,
    ...placed[i],
    totalLen: offset,
    startsLine: lines.startsLine[i],
    endsLine: lines.endsLine[i],
    rtl: getComputedStyle(mark.parentElement ?? document.body).direction === 'rtl',
    metal,
  }));
  marks.forEach((mark, i) => {
    const delay = Math.round(placed[i].line * step);
    const sizeTransition = animate
      ? `background-size ${GROW_MS}ms ${EASE} ${delay}ms`
      : GROW_TRANSITION;
    const size = animate ? '0% 100%' : '100% 100%';
    if (visibleBoxes(mark).length === 1) {
      mark.style.cssText = markCss(looks[i], color);
      const layer = document.createElement(PAINT_TAG);
      layer.setAttribute('aria-hidden', 'true');
      layer.style.cssText = layerCss(looks[i], size, sizeTransition);
      mark.prepend(layer);
    } else {
      // Still wrapped: no single box to lay a layer over, so the mark paints itself until it is redrawn
      const list = `${sizeTransition}, ${PAINT_TRANSITIONS}`;
      mark.style.cssText = markCss(looks[i], color, paintCss(looks[i], size, list));
    }
  });
  shapeMarks(marks, looks);

  if (animate) {
    // Commit the 0% start style now, then grow to 100% so the transition always runs.
    // A requestAnimationFrame alone races: its callback runs before the browser has ever
    // computed this new element's style, so 0% -> 100% often collapsed to "no change" and
    // the mark appeared without animating (always, when restored from a timer).
    void marks[0].offsetWidth;
    for (const mark of marks) setStroke(mark, '100% 100%');
  }
  for (const mark of marks) {
    if (handled.has(mark)) continue;
    handled.add(mark);
    attachMarkClickHandler(mark, id);
  }
  laidOut.set(id, lineFlags(measureLines(marks)));
  watchTextLayer(marks[0], relayoutWithin);
}

/** Redraws every highlight with a mark inside `area`, whose text has changed size (a PDF's zoom) */
function relayoutWithin(area: Element): void {
  const marks = area.querySelectorAll<HTMLElement>(MARK_SELECTOR);
  for (const id of new Set(Array.from(marks, (m) => m.dataset.highlightId!))) {
    layoutHighlight(id, false);
  }
}

// ─── Selection preview ───
//
// While the + icon is up, the highlight-to-be is laid out from the selection's text boxes, with the look
// the real marks will get, in a layer of the extension's shadow root (the page's DOM is not touched, so
// the selection and anything the page watches are left alone). The layer fades in faintly while the cursor
// is over the icon. A click draws the highlight in as usual, line by line; the preview fades out under
// the strokes as they arrive.
const PREVIEW_LEVEL = 0.4; // strength of the preview
const PREVIEW_FADE_MS = 140;
const PREVIEW_MAX_TEXT_NODES = 300; // bigger selections get no preview

interface Preview {
  id: string; // the highlight's id: the real marks get the same look seeds
  color: string;
  range: Range; // the selection it was made for
  layer: HTMLElement;
  shown: boolean;
}
let preview: Preview | null = null;

interface PreviewRect {
  box: DOMRect; // one line of one text node
  fontPx: number;
  rtl: boolean;
  chars: number; // roughly how many characters the line holds
}

/** The text boxes of a selection: one per line of each text node it covers, in order. Null when there are too many or none. */
function selectionRects(range: Range): PreviewRect[] | null {
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      range.intersectsNode(node) && !node.parentElement?.closest('mark[data-highlight-id]')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    nodes.push(n as Text);
    if (nodes.length > PREVIEW_MAX_TEXT_NODES) return null;
  }
  if (nodes.length === 0 && range.commonAncestorContainer.nodeType === Node.TEXT_NODE) {
    nodes.push(range.commonAncestorContainer as Text);
  }

  const rects: PreviewRect[] = [];
  const part = document.createRange();
  for (const node of nodes) {
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end || !node.parentElement || isLayoutWhitespace(node)) continue;
    part.setStart(node, start);
    part.setEnd(node, end);
    const boxes = visibleBoxes(part).filter((b) => b.width > 0.5);
    if (boxes.length === 0) continue;
    const style = getComputedStyle(node.parentElement);
    const totalWidth = boxes.reduce((sum, b) => sum + b.width, 0);
    for (const box of boxes) {
      rects.push({
        box,
        fontPx: parseFloat(style.fontSize),
        rtl: style.direction === 'rtl',
        chars: ((end - start) * box.width) / totalWidth,
      });
    }
  }
  return rects.length > 0 ? rects : null;
}

/**
 * Lays the selection out as the strokes it will become and readies them, hidden, in the shadow root.
 * Returns the id the highlight should be saved under (so the real marks match the preview), or null when
 * there is nothing to preview.
 */
export function prepareSelectionPreview(range: Range, color: string): string | null {
  discardSelectionPreview();
  const host = document.getElementById(DRAWER_CONFIG.SHADOW_DOM_ID)?.shadowRoot;
  const rects = host ? selectionRects(range) : null;
  if (!host || !rects) return null;

  const id = crypto.randomUUID();
  const metal = isMetalColor(color);
  const totalLen = range.toString().length;
  const joined = (i: number) => i + 1 < rects.length && sameLine(rects[i].box, rects[i + 1].box);
  let offset = 0;
  let lineOffset = 0;
  let line = -1;
  const looks: MarkLook[] = rects.map((r, i) => {
    const startsLine = i === 0 || !joined(i - 1);
    if (startsLine) {
      lineOffset = Math.round(offset);
      line++;
    }
    const look: MarkLook = {
      id,
      offset: Math.round(offset),
      lineOffset,
      totalLen,
      line,
      startsLine,
      endsLine: !joined(i),
      rtl: r.rtl,
      metal,
    };
    offset += r.chars;
    return look;
  });

  // The border boxes the real marks will have: the text box plus the stroke's padding
  const metrics = looks.map(strokeMetrics);
  const pad = metrics.map((m, i) => ({
    left: Number(m.pLeft) * rects[i].fontPx,
    right: Number(m.pRight) * rects[i].fontPx,
    top: Number(m.padTop) * rects[i].fontPx + CURVE_ROOM_PX,
    bottom: Number(m.padBot) * rects[i].fontPx + CURVE_ROOM_PX,
  }));
  const boxes: Box[] = rects.map((r, i) => ({
    left: r.box.left - pad[i].left,
    right: r.box.right + pad[i].right,
    width: r.box.width + pad[i].left + pad[i].right,
    height: r.box.height + pad[i].top + pad[i].bottom,
  }));
  const shapes = strokeShapes(
    boxes,
    looks,
    pad.map((p): [number, number] => [p.left, p.right]),
    looks.map(() => true)
  );

  const layer = document.createElement('div');
  layer.style.cssText = `position:fixed;inset:0;pointer-events:none;user-select:none;opacity:0;transition:opacity ${PREVIEW_FADE_MS}ms ease-out;`;
  looks.forEach((look, i) => {
    const position = `left calc(50% + ${metrics[i].wobble.toFixed(2)}px)`;
    const clip = shapes[i].path ? `clip-path:path('${shapes[i].path}');` : '';
    const stroke = document.createElement('div');
    stroke.style.cssText =
      `position:fixed;left:${boxes[i].left}px;top:${rects[i].box.top - pad[i].top}px;width:${boxes[i].width}px;height:${boxes[i].height}px;` +
      `${COLOR_VAR}:${color};${TONE_VAR}:${metrics[i].tone.toFixed(3)};${DIM_VAR}:${PREVIEW_LEVEL};` +
      `background-image:${shapes[i].image ?? strokeImage(look)};background-position:${Array(
        metal ? 4 : 2
      )
        .fill(position)
        .join(', ')};` +
      `background-repeat:no-repeat;background-size:100% 100%;${clip}`;
    layer.appendChild(stroke);
  });
  host.insertBefore(layer, host.firstChild); // under the extension's own UI
  preview = { id, color, range: range.cloneRange(), layer, shown: false };
  return id;
}

/** Fades the prepared preview in */
export function showSelectionPreview(): void {
  if (!preview || preview.shown) return;
  preview.shown = true;
  void preview.layer.offsetWidth; // commit the hidden state so the fade runs even right after preparing
  preview.layer.style.opacity = '1';
}

/** Fades the preview out, keeping it ready */
export function hideSelectionPreview(): void {
  if (!preview?.shown) return;
  preview.shown = false;
  preview.layer.style.opacity = '0';
}

/** Drops the preview */
export function discardSelectionPreview(): void {
  preview?.layer.remove();
  preview = null;
}

/** The id the preview was made under if it still matches this selection and colour; otherwise the preview is dropped. */
export function claimSelectionPreview(range: Range, color: string): string | null {
  const p = preview;
  if (!p) return null;
  const same =
    p.color === color &&
    p.range.compareBoundaryPoints(Range.START_TO_START, range) === 0 &&
    p.range.compareBoundaryPoints(Range.END_TO_END, range) === 0;
  if (!same) {
    discardSelectionPreview();
    return null;
  }
  return p.id;
}

/** Hands the preview of highlight `id` over to its marks: it fades out while they draw in over it */
function releaseSelectionPreview(id: string): void {
  if (preview?.id !== id) return;
  const { layer, shown } = preview;
  preview = null;
  if (!shown) {
    layer.remove();
    return;
  }
  layer.style.transition = `opacity ${GROW_MS}ms ease-out`;
  layer.style.opacity = '0';
  setTimeout(() => layer.remove(), GROW_MS + 50);
}

/** True when the page reflowed since the highlight was drawn: a mark wraps, or lines joined or split. */
function needsLayout(id: string): boolean {
  const marks = Array.from(
    document.querySelectorAll<HTMLElement>(`mark[data-highlight-id="${id}"]`)
  );
  const lines = measureLines(marks);
  return lines.wrapped || lineFlags(lines) !== laidOut.get(id);
}

let relayoutTimer: ReturnType<typeof setTimeout> | undefined;
/** Redraws highlights whose lines changed (window resize, late fonts or images, a hidden tab shown). */
function scheduleRelayout(): void {
  clearTimeout(relayoutTimer);
  relayoutTimer = setTimeout(() => {
    if (document.hidden) return;
    const ids = new Set<string>();
    document
      .querySelectorAll<HTMLElement>(MARK_SELECTOR)
      .forEach((m) => ids.add(m.dataset.highlightId ?? ''));
    for (const id of ids) if (id && needsLayout(id)) layoutHighlight(id, false);
  }, RELAYOUT_DEBOUNCE_MS);
}

/**
 * Removes all <mark> elements for a given highlight ID. The text goes back as it was: pieces we cut
 * are sewn together (only ours, never the page's own text nodes, so a framework's references to its
 * nodes stay valid; the node a piece was cut from is the one that survives).
 */
export function removeHighlightMarks(
  highlightId: string,
  options?: { skipAnimation?: boolean }
): void {
  const skipAnimation = options?.skipAnimation;
  tracked.delete(highlightId); // deleted: the restore observer must not bring it back

  const marks = document.querySelectorAll<HTMLElement>(`mark[data-highlight-id="${highlightId}"]`);

  marks.forEach((mark) => {
    if (!mark.parentNode) return;

    if (skipAnimation) {
      unwrapMark(mark);
      return;
    }

    // Animate out: reverse the enter animation (100% to 0%). Only the grow-out ends it: the
    // dim fade can finish first (a group delete also clears the focused highlight). The
    // stroke's transition ends on its layer and bubbles up to the mark.
    const onEnd = (e: TransitionEvent) => {
      if (e.propertyName !== 'background-size') return;
      mark.removeEventListener('transitionend', onEnd);
      unwrapMark(mark);
    };

    mark.addEventListener('transitionend', onEnd);
    setStroke(mark, '0% 100%', EXIT_TRANSITION);
  });
}

const marksOf = (ids: string[]): HTMLElement[] => {
  const wanted = new Set(ids);
  return Array.from(document.querySelectorAll<HTMLElement>(MARK_SELECTOR)).filter((m) =>
    wanted.has(m.dataset.highlightId ?? '')
  );
};

/**
 * A page's hold-to-delete, seen on the page itself: every mark of these highlights shrinks away
 * over `ms`, the same sweep as holding a single mark, so a drawer control can run in step with it.
 */
export function startMarkDeleteSweep(ids: string[], ms: number): void {
  for (const mark of marksOf(ids)) setStroke(mark, '0% 100%', `background-size ${ms}ms linear`);
  beginConnectorRetract(ids, ms);
}

// What each blinking mark returns to (a second blink while one runs must not start from the lit state)
const blinkBase = new Map<HTMLElement, { tone: number; transition: string; priority: string }>();
// Near-instant, like the menu item's own steps. Listed after the mark's transitions, so it wins
const BLINK_TONE_TRANSITION = `${TONE_VAR} 15ms linear`;

/**
 * Copy's confirmation, seen on the page: a double blink matching the menu item's. The highlights'
 * paint is `strength` times as strong for a step, returned for a step, strong again for a step, then
 * returned with a fade. Strength, not a mix with white: that changes yellow's lightness hardly at
 * all, and on a light page works against the paint. Steps are crisp; the last return fades.
 */
export function blinkMarks(ids: string[], strength: number, stepMs: number): void {
  const marks = marksOf(ids);
  for (const mark of marks) {
    const saved = blinkBase.get(mark) ?? {
      tone: Number(mark.style.getPropertyValue(TONE_VAR)),
      transition: mark.style.getPropertyValue('transition'),
      priority: mark.style.getPropertyPriority('transition'),
    };
    blinkBase.set(mark, saved);
    mark.style.setProperty(
      'transition',
      `${saved.transition}, ${BLINK_TONE_TRANSITION}`,
      saved.priority
    );
  }
  const paint = (lit: boolean) => {
    for (const mark of marks) {
      const saved = blinkBase.get(mark);
      if (!saved) continue;
      mark.style.setProperty(TONE_VAR, String(lit ? saved.tone * strength : saved.tone));
    }
  };
  paint(true);
  setTimeout(() => paint(false), stepMs);
  setTimeout(() => paint(true), stepMs * 2);
  setTimeout(() => {
    for (const mark of marks) {
      const saved = blinkBase.get(mark);
      if (!saved) continue;
      blinkBase.delete(mark);
      mark.style.setProperty('transition', saved.transition, saved.priority); // fades back
      mark.style.setProperty(TONE_VAR, String(saved.tone));
    }
  }, stepMs * 3);
}

/** The hold ended early: the marks grow back to full */
export function cancelMarkDeleteSweep(ids: string[]): void {
  for (const mark of marksOf(ids)) setStroke(mark, '100% 100%', GROW_TRANSITION);
  cancelConnectorRetract(ids);
}

/** The hold completed: the marks are already empty, so they go without another animation */
export function removeMarksAfterSweep(ids: string[]): void {
  completeConnectorRetract(ids);
  for (const id of ids) removeHighlightMarks(id, { skipAnimation: true });
}

/**
 * Recolors a highlight's marks in place. Between plain colours the crossfade is the colour variable's
 * transition; metal has layers of its own, so a change to or from it redraws the highlight instead.
 */
export function recolorHighlightMarks(highlightId: string, color: string): void {
  const marks = document.querySelectorAll<HTMLElement>(`mark[data-highlight-id="${highlightId}"]`);
  if (marks.length === 0) return;
  const wasMetal = isMetalColor(marks[0].style.getPropertyValue(COLOR_VAR));
  marks.forEach((mark) => mark.style.setProperty(COLOR_VAR, color));
  if (wasMetal !== isMetalColor(color)) layoutHighlight(highlightId, false);
}

/** The highlights kept at full colour: the drawer's selection while it is open, else every one with a tooltip */
function focusedHighlightIds(s: DrawerState): string[] {
  if (s.isOpen) return s.selectedHighlightId ? [s.selectedHighlightId] : [];
  return s.tooltip ? [s.tooltip.target.highlightId] : [];
}

/**
 * While a highlight is focused in the open drawer, or its hover notes tooltip is showing, fade the
 * colour of every other mark on this page. Pinned tooltips don't dim anything: they stay open for
 * as long as the user likes, and their connector lines already say which highlight they belong to.
 * `html:has(<focused mark>)` keeps the rule off when the focused highlight has no marks here
 * (another page's highlight, or not restored), so a whole page is never dimmed.
 */
export function initMarkDimming(): void {
  const style = document.createElement('style');
  style.setAttribute('data-drawer-mark-dim', '');
  document.head.appendChild(style);
  // Registered so the variable can transition (unregistered, it still works but snaps)
  const registration =
    `@property ${DIM_VAR} { syntax: '<number>'; inherits: false; initial-value: 1; }\n` +
    // Inherited: it is set on the mark and read by the mark's paint layer
    `@property ${TONE_VAR} { syntax: '<number>'; inherits: true; initial-value: 1; }\n` +
    `@property ${COLOR_VAR} { syntax: '<color>'; inherits: false; initial-value: transparent; }`;
  const render = (s: DrawerState) => {
    const focusedIds = focusedHighlightIds(s);
    if (focusedIds.length === 0) {
      style.textContent = registration;
      return;
    }
    const focused = focusedIds.map((id) => `[data-highlight-id="${CSS.escape(id)}"]`);
    const anyFocused = focused.map((f) => `mark${f}`).join(', ');
    style.textContent = `${registration}
html:has(:is(${anyFocused})) mark[data-highlight-id]:not(:is(${focused.join(', ')})) { ${DIM_VAR}: ${DIM_LEVEL} !important; }`;
  };
  render(useDrawerStore.getState());
  useDrawerStore.subscribe((s, prev) => {
    if (focusedHighlightIds(s).join() !== focusedHighlightIds(prev).join()) render(s);
  });
}

// ─── Restoring marks on revisit ───
//
// Marks are plain DOM nodes inside a page we don't control. Hydrating server-rendered
// pages (Substack) rebuild their DOM shortly after load and drop our marks, and client-
// rendered pages (X/Twitter) add their text after we first look for it. So restoring is
// not a one-shot: every saved highlight of the current URL stays "tracked", and a
// debounced MutationObserver re-resolves and re-marks any whose marks are missing.

const RESTORE_DEBOUNCE_MS = 200; // wait for a burst of page mutations to settle…
const RESTORE_MAX_WAIT_MS = 1000; // …but never longer than this on pages that never settle
const RESTORE_MAX_BACKOFF_MS = 10000; // spacing between searches for text that isn't there
const RESTORE_MAX_APPLICATIONS = 25; // stop re-marking a highlight the page keeps wiping
const SETTLE_QUIET_MS = 400; // page must be loaded and mutation-free this long…
const SETTLE_DEADLINE_MS = 3000; // …or this much time since navigation start has passed

interface RestoreState {
  highlight: Highlight;
  applications: number; // times marks were applied (>1 means the page removed them)
  misses: number; // consecutive searches that found nothing
  nextTryAt: number;
}

const tracked = new Map<string, RestoreState>();
let restoreObserver: MutationObserver | null = null;
let restoreTimer: ReturnType<typeof setTimeout> | null = null;
let firstPendingAt = 0;
let restoreReady = false; // set by the settle gate; nothing is restored before it
let settleTimer: ReturnType<typeof setTimeout> | null = null;

const hasMarks = (id: string) => !!document.querySelector(`mark[data-highlight-id="${id}"]`);

/** Marks the highlight for restoring (used right after saving, before the store has it) */
export function trackHighlight(h: Highlight): void {
  if (!tracked.has(h.id))
    tracked.set(h.id, { highlight: h, applications: 1, misses: 0, nextTryAt: 0 });
  watchPageChanges();
}

/**
 * Re-applies marks for saved highlights of the current page that aren't on the page
 * (page reload / revisit / page rebuilt its DOM). `highlights` is the full saved list.
 * Highlights that can't be located yet are retried when the page changes.
 */
export function restoreHighlights(highlights: Highlight[]): void {
  const ids = new Set(highlights.map((h) => h.id));
  for (const id of tracked.keys()) if (!ids.has(id)) tracked.delete(id);
  for (const h of highlights) {
    const state = tracked.get(h.id);
    if (state) state.highlight = h;
    else tracked.set(h.id, { highlight: h, applications: 0, misses: 0, nextTryAt: 0 });
  }
  restorePending();
  watchPageChanges();
}

function watchPageChanges(): void {
  if (restoreObserver) return;
  restoreObserver = new MutationObserver(() =>
    restoreReady ? scheduleRestore() : armSettleGate()
  );
  restoreObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  window.addEventListener('load', armSettleGate, { once: true });
  // Retry when the user comes back to a tab that changed while hidden
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && restoreReady) scheduleRestore();
  });
  watchLayout();
  armSettleGate();
}

let watchingLayout = false;
/** Redraws per-line marks when the page reflows: resize, late images, web fonts, a hidden tab shown */
function watchLayout(): void {
  if (watchingLayout) return;
  watchingLayout = true;
  window.addEventListener('resize', scheduleRelayout);
  new ResizeObserver(scheduleRelayout).observe(document.documentElement);
  document.fonts?.addEventListener('loadingdone', scheduleRelayout);
  // Marks drawn while the tab was hidden had no line boxes to measure
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) scheduleRelayout();
  });
}

// Settle gate: marks applied while the page is still hydrating are thrown away a moment
// later and then re-applied, which shows as highlights flashing on, off, and on again.
// So the first restore waits until the page has finished loading and gone quiet; the
// deadline (counted from navigation start) keeps pages that never settle, like X, working.
function armSettleGate(): void {
  if (restoreReady) return;
  clearTimeout(settleTimer ?? undefined);
  const untilDeadline = Math.max(0, SETTLE_DEADLINE_MS - performance.now());
  settleTimer = setTimeout(
    () => {
      const loaded = document.readyState === 'complete';
      if (!loaded && performance.now() < SETTLE_DEADLINE_MS) return; // the load event re-arms
      restoreReady = true;
      restorePending();
    },
    Math.min(SETTLE_QUIET_MS, untilDeadline)
  );
}

function scheduleRestore(): void {
  const now = performance.now();
  if (!firstPendingAt) firstPendingAt = now;
  clearTimeout(restoreTimer ?? undefined);
  const wait = Math.max(
    0,
    Math.min(RESTORE_DEBOUNCE_MS, firstPendingAt + RESTORE_MAX_WAIT_MS - now)
  );
  restoreTimer = setTimeout(() => {
    restoreTimer = null;
    firstPendingAt = 0;
    restorePending();
  }, wait);
}

function restorePending(): void {
  if (!restoreReady || document.hidden) return;
  const url = pageUrl();
  const now = performance.now();
  for (const state of tracked.values()) {
    const h = state.highlight;
    if (h.url !== url || hasMarks(h.id)) continue;
    // A PDF's pages come and go as they are scrolled: each is searched when its text is there, and
    // being re-marked over and over is how it works, not a page fighting back
    const { pdfPage } = h.position;
    const root = pdfPage === undefined ? document.body : renderedTextLayer(pdfPage);
    if (!root) continue;
    if (
      pdfPage === undefined &&
      (state.applications >= RESTORE_MAX_APPLICATIONS || now < state.nextTryAt)
    )
      continue;

    const started = __DRAWER_DEBUG__ ? performance.now() : 0;
    const range = resolveHighlight(h.text, h.position, root);
    // Read before marks are inserted, which split the range's text nodes
    const foundText = __DRAWER_DEBUG__ && range ? range.toString() : null;
    if (range) {
      // Drawn in once; a PDF page coming back into view has its marks there already
      applyHighlightToRange(range, h.id, h.color, pdfPage === undefined || !state.applications);
      state.applications++;
      state.misses = 0;
      if (h.id === jumpingTo) showMark(h.id);
    } else {
      state.misses++;
      state.nextTryAt = now + Math.min(RESTORE_MAX_BACKOFF_MS, 250 * 2 ** state.misses);
    }
    if (__DRAWER_DEBUG__) logRestore(state, performance.now() - started, foundText);
  }
}

// Debug builds: one event per successful restore, and per failed search at attempts 1, 2,
// 4, 8… (retries run on every page change, so logging each miss would flood the log).
// `application` > 1 means the page removed the marks and they were re-applied.
function logRestore(state: RestoreState, ms: number, foundText: string | null): void {
  const h = state.highlight;
  const squeeze = (s: string) => s.replace(/\s+/g, '');
  const base = {
    id: h.id,
    text: excerpt(h.text),
    ms: Math.round(ms),
    sincePageLoadMs: Math.round(performance.now()),
  };

  if (foundText !== null) {
    const exact = squeeze(foundText) === squeeze(h.text);
    debugLog('restore.found', {
      ...base,
      application: state.applications,
      exact,
      ...(exact
        ? {}
        : {
            foundText: excerpt(foundText),
            snippet: snippetOf(document.querySelector(`mark[data-highlight-id="${h.id}"]`)),
          }),
    });
    return;
  }

  if (state.misses & (state.misses - 1)) return; // log misses 1, 2, 4, 8… only
  debugLog('restore.notFound', {
    ...base,
    misses: state.misses,
    textInPage: pageTextIncludes(h.text),
    position: {
      hasXPath: !!h.position.startXPath,
      hasBlock: !!h.position.block,
      twins: h.position.twins,
    },
    snippetAtSavedPath:
      state.misses === 1 ? snippetOf(nodeAtXPath(h.position.startXPath, document.body)) : null,
  });
}

// ─── Going to a highlight ───

let jumpingTo: string | null = null; // waiting for its PDF page to be drawn

/** Brings the highlight's first mark into view, if it is out of it */
function showMark(id: string): void {
  jumpingTo = null;
  const mark = document.querySelector(`mark[data-highlight-id="${id}"]`);
  const box = mark?.getBoundingClientRect();
  if (box && (box.bottom < 0 || box.top > window.innerHeight)) {
    mark!.scrollIntoView({ block: 'center' });
  }
}

/**
 * In the PDF viewer, picking a highlight in the drawer goes to it: a document's pages are too many
 * to find it by scrolling.
 */
export function followSelectionInPdf(): void {
  useDrawerStore.subscribe((s, prev) => {
    const id = s.selectedHighlightId;
    if (!id || id === prev.selectedHighlightId) return;
    const h = s.allHighlights.find((highlight) => highlight.id === id);
    if (h?.url !== pageUrl() || h.position.pdfPage === undefined) return;
    if (hasMarks(id)) return showMark(id);
    jumpingTo = id;
    document
      .querySelector(`.page[data-page-number="${h.position.pdfPage}"]`)
      ?.scrollIntoView({ block: 'start' });
  });
}

// ─── Quotes on extension pages ───

/**
 * Draws highlight `id`'s look over all the text in `element`: a saved quote shown on an extension
 * page (the library). It is not drawn in and a click opens nothing, but holding it deletes it, as
 * on the page it came from; it is redrawn when its lines rewrap. Call `forgetQuote` when the
 * element goes.
 */
export function paintQuote(element: HTMLElement, id: string, color: string): void {
  pictures.add(id);
  const range = document.createRange();
  range.selectNodeContents(element);
  applyHighlightToRange(range, id, color, false);
  watchLayout();
  // The library's columns resize without the window: showing or hiding the folders does. Redrawn
  // at once, not debounced: this runs before the frame is painted, and a frame of rewrapped text
  // under its old shapes shows as the marks blinking out
  quoteSizes ??= new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const id = target.querySelector<HTMLElement>(MARK_SELECTOR)?.dataset.highlightId;
      if (id && needsLayout(id)) layoutHighlight(id, false);
    }
  });
  quoteSizes.observe(element);
}

let quoteSizes: ResizeObserver | null = null;

export function forgetQuote(id: string): void {
  pictures.delete(id);
  laidOut.delete(id);
}
