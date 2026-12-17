import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPageRoot, pageOrigin } from '@/content/shadowRoot';
import { useDrawerStore } from '@/store/drawerStore';
import { DRAWER_CONFIG, PANEL_SURFACE_CLASS } from '@/shared/constants';
import type { TooltipTarget } from '@/shared/types';
import { placeTooltip, TOOLTIP_GAP } from '@/content/tooltipGeometry';
import type { Highlight } from '@/shared/types';
import { Check, Copy, PinOff } from 'lucide-react';
import { formatHighlightForCopy } from '@/shared/exportHighlights';
import { useCopyFeedback } from '@/shared/useCopyFeedback';
import { AddNoteRow, NoteRows, newestFirst } from './Notes';
import { HighlightColorPicker } from './HighlightColorPicker';
import styles from './HighlightsDrawer.module.css';
import tooltipStyles from './HighlightTooltip.module.css';

const DRAG_THRESHOLD = 4; // px the pointer must travel before a press becomes a drag (and pins)
const NO_DRAG = 'button, input, textarea, select, a, [contenteditable]'; // presses here keep their own behavior

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  origin: { x: number; y: number }; // offset when the press began
  rect: DOMRect; // panel box when the press began
  moved: boolean;
}

/**
 * Notes for the highlight under the cursor. Looks and animates like the drawer (same panel
 * shell, same enter/exit keyframes); `highlightHover` decides when `tooltip` is set.
 * Dragging it pins it where it is (`tooltipPinned`, see `highlightHover`); it can keep being
 * dragged until the pin is clicked, another highlight's tooltip opens, or Escape is pressed.
 * It sits in the page layer (`getPageRoot`), at the page position it was set down: scroll away and it
 * scrolls away with the content, scroll back and it is still there. It also stays when the drawer opens.
 */
export const HighlightTooltip: React.FC = () => {
  const tooltip = useDrawerStore((s) => s.tooltip);
  const isOpen = useDrawerStore((s) => s.isOpen);
  const pinned = useDrawerStore((s) => s.tooltipPinned);

  // `shown` outlives `tooltip` by the exit animation
  const [shown, setShown] = useState<TooltipTarget | null>(null);
  const [closing, setClosing] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 }); // drag distance from the placed position
  const [origin, setOrigin] = useState({ x: 0, y: 0 }); // the page layer's corner in the viewport when it was placed
  const drag = useRef<Drag | null>(null);

  const highlight = useDrawerStore((s) => s.allHighlights.find((h) => h.id === shown?.highlightId));

  if (tooltip && shown !== tooltip) {
    setShown(tooltip);
    setClosing(false);
    setOffset({ x: 0, y: 0 });
    setOrigin(pageOrigin());
  }
  if (!tooltip && shown && !closing) setClosing(true);
  // The drawer took over a hover tooltip: gone at once, no exit animation. A pinned one stays.
  const hiddenByDrawer = isOpen && !pinned;
  if (hiddenByDrawer && shown) {
    setShown(null);
    setClosing(false);
  }

  const placement = useMemo(
    () =>
      shown ? placeTooltip(shown, { width: window.innerWidth, height: window.innerHeight }) : null,
    [shown]
  );

  if (!shown || !highlight || !placement || hiddenByDrawer) return null;

  const above = placement.side === 'above';

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || closing || (e.target as Element).closest(NO_DRAG)) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origin: offset,
      rect: e.currentTarget.getBoundingClientRect(),
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      d.moved = true;
      useDrawerStore.getState().pinTooltip();
    }
    // Keep the whole panel inside the viewport
    const margin = DRAWER_CONFIG.EDGE_MARGIN;
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
    setOffset({
      x: clamp(
        d.origin.x + dx,
        d.origin.x + margin - d.rect.left,
        d.origin.x + window.innerWidth - margin - d.rect.right
      ),
      y: clamp(
        d.origin.y + dy,
        d.origin.y + margin - d.rect.top,
        d.origin.y + window.innerHeight - margin - d.rect.bottom
      ),
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId === e.pointerId) drag.current = null;
  };

  return createPortal(
    <div
      data-highlight-tooltip
      className={`absolute left-0 cursor-grab active:cursor-grabbing${closing ? ' pointer-events-none' : ''}`}
      style={{
        width: DRAWER_CONFIG.WIDTH,
        zIndex: 1000,
        top: placement.anchorY - origin.y,
        translate: `${placement.x - origin.x + offset.x}px calc(${above ? '-100%' : '0px'} + ${offset.y}px)`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div
        key={shown.highlightId}
        className={`${PANEL_SURFACE_CLASS} relative flex flex-col selection:bg-selected selection:text-bg-main ${closing ? styles.drawerClosing : styles.drawerEntering}`}
        style={{
          contain: 'paint',
          outline: 'none',
          maxHeight: placement.maxHeight,
          // The highlight's edge, TOOLTIP_GAP beyond the near edge: the scale animation grows from it at any height
          transformOrigin: `${placement.originX}px ${above ? `calc(100% + ${TOOLTIP_GAP}px)` : `${-TOOLTIP_GAP}px`}`,
        }}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && closing) {
            setShown(null);
            setClosing(false);
          }
        }}
      >
        {pinned && (
          <button
            type="button"
            data-tooltip-unpin
            aria-label="Unpin notes"
            title="Unpin"
            onClick={() => useDrawerStore.getState().hideTooltip()}
            className="absolute top-5 left-4 z-10 flex items-center cursor-pointer text-error opacity-80 transition-opacity hover:opacity-100 after:absolute after:-inset-[4px] after:content-['']"
          >
            <PinOff size={12} />
          </button>
        )}
        <TooltipBody highlight={highlight} above={above} />
      </div>
    </div>,
    getPageRoot()
  );
};

/** Copies the highlight and its notes; shows a check for a moment */
const CopyButton: React.FC<{ highlight: Highlight }> = ({ highlight }) => {
  const { copied, copy } = useCopyFeedback();

  return (
    <button
      type="button"
      data-tooltip-copy
      aria-label="Copy highlight and notes"
      onClick={() => void copy(formatHighlightForCopy(highlight))}
      className="relative flex items-center cursor-pointer text-text-secondary hover:text-text-main after:absolute after:-inset-[2px] after:content-['']"
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  );
};

/**
 * Notes label pinned top-left, the add-note input at the end nearest the highlight, notes
 * stacked away from it (newest next to the input). State lives here so it resets with the panel `key`.
 */
const TooltipBody: React.FC<{ highlight: Highlight; above: boolean }> = ({ highlight, above }) => {
  const notes = useMemo(() => newestFirst(highlight.notes), [highlight.notes]);
  const hasNotes = notes.length > 0;
  const listRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ top: false, bottom: false });

  const updateFade = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const offset = Math.abs(el.scrollTop); // distance from the input end
    const hiddenNear = offset > 1;
    const hiddenFar = el.scrollHeight - el.clientHeight - offset > 1;
    const next = above
      ? { top: hiddenFar, bottom: hiddenNear }
      : { top: hiddenNear, bottom: hiddenFar };
    setFade((prev) => (prev.top === next.top && prev.bottom === next.bottom ? prev : next));
  }, [above]);

  // Panel height changes, notes added/removed, a note's textarea growing
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    updateFade();
    const ro = new ResizeObserver(updateFade);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => ro.disconnect();
  }, [notes, updateFade]);

  // Keep the list at the input end when a note is added
  const count = notes.length;
  const prevCount = useRef(count);
  useEffect(() => {
    if (count > prevCount.current) listRef.current?.scrollTo({ top: 0 });
    prevCount.current = count;
  }, [count]);

  const header = (
    <div className="shrink-0 px-[38px] pt-4 pb-1">
      <div className="flex h-5 items-center justify-between">
        <div className="flex items-center gap-2">
          <p className="text-text-secondary text-xs">Notes</p>
          <CopyButton highlight={highlight} />
        </div>
        <HighlightColorPicker highlightId={highlight.id} color={highlight.color} />
      </div>
    </div>
  );
  const list = (
    <div
      ref={listRef}
      data-tooltip-list
      data-fade-top={fade.top ? '' : undefined}
      data-fade-bottom={fade.bottom ? '' : undefined}
      onScroll={updateFade}
      className={`${tooltipStyles.list} ${above ? tooltipStyles.listAbove : tooltipStyles.listBelow}`}
    >
      <NoteRows highlightId={highlight.id} notes={notes} borderSide={above ? 'top' : 'bottom'} />
    </div>
  );

  return above ? (
    <>
      {header}
      {list}
      <div className="shrink-0 px-[38px] pb-2">
        {hasNotes && <div className="border-t border-divider" />}
        <AddNoteRow highlightId={highlight.id} hasNotes={hasNotes} />
      </div>
    </>
  ) : (
    <>
      {header}
      <div className="shrink-0 px-[38px]">
        <AddNoteRow highlightId={highlight.id} hasNotes={hasNotes} />
        {hasNotes && <div className="border-t border-divider" />}
      </div>
      {list}
    </>
  );
};
