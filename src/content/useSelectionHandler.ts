import { useState, useEffect, useCallback, useRef } from 'react';
import { selectionTouchesExtensionUi } from './shadowRoot';
import { Highlight } from '@/shared/types';
import { debugLog, describeRangeEnds, errorInfo, excerpt, snippetOf } from '@/shared/debugLog';
import { useDrawerStore } from '@/store/drawerStore';
import {
  applyHighlightToRange,
  claimSelectionPreview,
  discardSelectionPreview,
  prepareSelectionPreview,
  trackHighlight,
} from './pageHighlighter';
import { describeRange, domTextOf, trimRangeToText } from './anchoring';
import { pageUrl } from '@/shared/pageUrl';
import { requestPageCapture } from './requestPageCapture';

interface SelectionState {
  visible: boolean;
  x: number;
  y: number;
  selectedText: string;
}

// Single shared object: setting it while already hidden is an Object.is no-op, so
// ordinary clicks on the host page don't re-render the app tree.
const HIDDEN_SELECTION: SelectionState = Object.freeze({
  visible: false,
  x: 0,
  y: 0,
  selectedText: '',
});

// Plus icon: ~30px button. Offsets keep it clear of the arrow cursor's glyph (~12x19px).
const ICON_SIZE = 30;
const ICON_OFFSET_X = 12;
const ICON_OFFSET_Y = 14;
// How far past the selection's bounding box the icon may drift to follow the cursor
const ICON_SELECTION_MARGIN = 16;
const ICON_VIEWPORT_MARGIN = 8;

/** True when the selection was made right-to-left / bottom-to-top (focus before anchor) */
function isBackwardSelection(selection: Selection): boolean {
  const { anchorNode, focusNode } = selection;
  if (!anchorNode || !focusNode) return false;
  // setEnd before the start collapses the range onto the end, so a collapsed result means backward
  const probe = document.createRange();
  probe.setStart(anchorNode, selection.anchorOffset);
  probe.setEnd(focusNode, selection.focusOffset);
  return probe.collapsed;
}

/**
 * Top-left for the plus icon: next to where the pointer was released (below-right after a
 * forward drag, above-left after a backward one, so it stays off the selected text), but kept
 * within a small margin of the selection so it never strays from the highlighted text.
 */
function placePlusIcon(rect: DOMRect, pointerX: number, pointerY: number, backward: boolean) {
  const half = ICON_SIZE / 2;
  const dir = backward ? -1 : 1;
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  const centerX = clamp(
    pointerX + dir * (ICON_OFFSET_X + half),
    rect.left - ICON_SELECTION_MARGIN,
    rect.right + ICON_SELECTION_MARGIN
  );
  const centerY = clamp(
    pointerY + dir * (ICON_OFFSET_Y + half),
    rect.top - ICON_SELECTION_MARGIN,
    rect.bottom + ICON_SELECTION_MARGIN
  );
  return {
    x: clamp(
      centerX - half,
      ICON_VIEWPORT_MARGIN,
      window.innerWidth - ICON_SIZE - ICON_VIEWPORT_MARGIN
    ),
    y: clamp(
      centerY - half,
      ICON_VIEWPORT_MARGIN,
      window.innerHeight - ICON_SIZE - ICON_VIEWPORT_MARGIN
    ),
  };
}

/** True when focus is in a text <input> or <textarea> (looking through open shadow roots) */
function isTextFieldFocused(): boolean {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (active instanceof HTMLTextAreaElement) return true;
  // selectionStart is null for non-text inputs (checkbox, button, range...)
  return active instanceof HTMLInputElement && active.selectionStart !== null;
}

export function useSelectionHandler() {
  const [selectionState, setSelectionState] = useState<SelectionState>(HIDDEN_SELECTION);
  const defaultColor = useDrawerStore((state) => state.defaultColor);
  const [isSaving, setIsSaving] = useState(false);
  // Click count (1 drag/click, 2 double, 3 triple) of the press that made the selection
  const clickCountRef = useRef(0);
  const defaultColorRef = useRef(defaultColor);
  defaultColorRef.current = defaultColor;

  // Handle mouse up - fires once when selection is done
  const handleMouseUp = useCallback((event: MouseEvent) => {
    // Ignore if clicking on the plus icon itself (prevents re-showing after save)
    const target = event.target as HTMLElement;
    if (target.closest('[data-selection-plus-icon]')) {
      return;
    }
    clickCountRef.current = event.detail;
    const pointerX = event.clientX;
    const pointerY = event.clientY;

    // Small delay to let selection settle
    setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) {
        setSelectionState(HIDDEN_SELECTION);
        return;
      }

      const selectedText = selection.toString().trim();

      // Hide icon if no text is selected
      if (!selectedText || selectedText.length === 0) {
        setSelectionState(HIDDEN_SELECTION);
        return;
      }

      // Hide icon for text selected inside an <input>/<textarea>: a field's value isn't
      // part of the page's text nodes, so there's nothing to mark or re-find later
      if (isTextFieldFocused()) {
        setSelectionState(HIDDEN_SELECTION);
        return;
      }

      // Hide icon when the selection is inside the extension's own UI (drawer text, notes).
      // Covers the real extension, where the drawer is in a shadow root.
      if (selectionTouchesExtensionUi(selection)) {
        setSelectionState(HIDDEN_SELECTION);
        return;
      }

      // Hide icon if the selection is entirely inside one existing highlight (its marks
      // cover contiguous text, so matching start and end means nothing new is selected).
      // The range is trimmed to its visible text first, so a triple-click's overshoot into
      // the next block can't misplace the plus icon or defeat this check.
      const rawRange = selection.getRangeAt(0);
      const selRange = trimRangeToText(rawRange) ?? rawRange;
      const highlightIdAt = (node: Node) =>
        (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)
          ?.closest('mark[data-highlight-id]')
          ?.getAttribute('data-highlight-id');
      const startHighlightId = highlightIdAt(selRange.startContainer);
      if (startHighlightId && startHighlightId === highlightIdAt(selRange.endContainer)) {
        setSelectionState(HIDDEN_SELECTION);
        return;
      }

      // Check if drawer is open and selection is inside the drawer
      const isOpen = useDrawerStore.getState().isOpen;
      if (isOpen) {
        const range = selection.getRangeAt(0);
        const container = range.commonAncestorContainer;
        const element =
          container.nodeType === Node.ELEMENT_NODE
            ? (container as Element)
            : container.parentElement;

        // Ignore selections inside the drawer
        if (element?.closest('[data-drawer]')) {
          setSelectionState(HIDDEN_SELECTION);
          return;
        }
      }

      // Get the bounding rect of the selection
      const rect = selRange.getBoundingClientRect();

      // Position the plus icon next to where the pointer was released, near the selection
      const { x, y } = placePlusIcon(rect, pointerX, pointerY, isBackwardSelection(selection));

      setSelectionState({
        visible: true,
        x,
        y,
        selectedText,
      });
      // Lay the highlight-to-be out now, while the icon is up, so the click has nothing left to compute
      const previewRange = selRange.cloneRange();
      setTimeout(() => prepareSelectionPreview(previewRange, defaultColorRef.current), 0);
    }, 10); // 10ms delay to let selection stabilize
  }, []);

  // Hide icon on scroll (prevents "ghost" icon floating in wrong position)
  const handleScroll = useCallback(() => {
    if (selectionState.visible) {
      setIsSaving(false);
      setSelectionState(HIDDEN_SELECTION);
    }
  }, [selectionState.visible]);

  // Save highlight when plus icon is clicked
  const handleSaveHighlight = useCallback(async (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!selectionState.selectedText || isSaving) return;
    const ui = event.currentTarget.getRootNode();
    const canCapture = event.isTrusted && !useDrawerStore.getState().isOpen;

    // Disable button immediately to prevent rapid clicks
    setIsSaving(true);

    // Capture the live range before marks split its text nodes or the selection clears.
    // Trim it to the visible text: triple-click ranges end at the start of the next block.
    const selection = window.getSelection();
    const rawRange = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const range = rawRange ? trimRangeToText(rawRange) : null;
    const rawEnds = __DRAWER_DEBUG__ && rawRange ? describeRangeEnds(rawRange) : null;
    // Read before marks are inserted, which split the nodes the range points at
    const wasTrimmed =
      __DRAWER_DEBUG__ &&
      !!rawRange &&
      !!range &&
      (rawRange.startContainer !== range.startContainer ||
        rawRange.startOffset !== range.startOffset ||
        rawRange.endContainer !== range.endContainer ||
        rawRange.endOffset !== range.endOffset);

    const highlight: Highlight = {
      // The preview's id when it is still for this selection, so the marks match what was previewed
      id: (range && claimSelectionPreview(range, defaultColor)) || crypto.randomUUID(),
      // The page's own text, not the browser's rendered selection text: they differ under
      // text-transform and hidden text, and restoring a highlight matches against the DOM
      text: (range && domTextOf(range, document.body)) || selectionState.selectedText,
      url: pageUrl(),
      pageTitle: document.title,
      notes: [],
      color: defaultColor,
      timestamp: Date.now(),
      position: range
        ? describeRange(range, document.body)
        : {
            startXPath: '',
            endXPath: '',
            startOffset: 0,
            endOffset: 0,
            textContext: { before: '', after: '' },
          },
    };

    // The common ancestor survives mark insertion; used for the debug snippet on failure
    const ancestor = range?.commonAncestorContainer ?? null;

    try {
      // Wrap selected text in <mark> elements on the page
      let skippedWhitespaceNodes = 0;
      if (range) {
        skippedWhitespaceNodes = applyHighlightToRange(range, highlight.id, highlight.color);
      }

      await useDrawerStore.getState().saveHighlight(highlight);
      // Keep it marked if the host page rebuilds its DOM (see restoreHighlights)
      trackHighlight(highlight);

      if (__DRAWER_DEBUG__) {
        const markCount = document.querySelectorAll(`mark[data-highlight-id="${highlight.id}"]`).length;
        debugLog('highlight.save', {
          id: highlight.id,
          text: excerpt(highlight.text),
          length: highlight.text.length,
          hadRange: !!range,
          markCount,
          skippedWhitespaceNodes,
          clickCount: clickCountRef.current,
          trimmed: wasTrimmed,
          rawRange: rawEnds,
          position: {
            hasXPath: !!highlight.position.startXPath,
            hasBlock: !!highlight.position.block,
            at: highlight.position.at,
            path: highlight.position.path,
            twins: highlight.position.twins,
          },
          ...(markCount === 0 ? { snippet: snippetOf(ancestor) } : {}),
        });
      }

      // Clear the selection and hide the plus icon
      window.getSelection()?.removeAllRanges();
      setSelectionState(HIDDEN_SELECTION);
      setIsSaving(false);
      if (canCapture && ui instanceof ShadowRoot) {
        void requestPageCapture(ui, highlight);
      }
    } catch (error) {
      console.error('Failed to save highlight:', error);
      if (__DRAWER_DEBUG__) {
        debugLog('highlight.saveError', { ...errorInfo(error), snippet: snippetOf(ancestor) });
      }
      setSelectionState(HIDDEN_SELECTION);
      setIsSaving(false);
    }
  }, [selectionState.selectedText, isSaving, defaultColor]);

  // Set up mouseup listener (fires once when selection is done)
  useEffect(() => {
    document.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
    };
  }, [handleMouseUp]);

  // Set up scroll listener to hide icon when user scrolls
  useEffect(() => {
    window.addEventListener('scroll', handleScroll, true); // Use capture to catch all scroll events

    return () => {
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [handleScroll]);

  // The preview of the highlight-to-be lives as long as the icon; a resize invalidates its geometry
  useEffect(() => {
    if (!selectionState.visible) {
      discardSelectionPreview();
      return;
    }
    window.addEventListener('resize', discardSelectionPreview);
    return () => window.removeEventListener('resize', discardSelectionPreview);
  }, [selectionState.visible]);

  return {
    selectionState,
    handleSaveHighlight,
    isSaving,
  };
}
