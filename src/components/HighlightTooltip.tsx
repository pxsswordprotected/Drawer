import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getPageRoot, pageOrigin } from '@/content/shadowRoot';
import { useDrawerStore } from '@/store/drawerStore';
import { DRAWER_CONFIG } from '@/shared/constants';
import { Panel } from './ui/Panel';
import { CONNECTOR_STYLE } from '@/shared/connectorStyle';
import type { TooltipEntry } from '@/shared/types';
import { placeTooltip, TOOLTIP_GAP } from '@/content/tooltipGeometry';
import type { Highlight } from '@/shared/types';
import { Pin, PinOff } from 'lucide-react';
import { isEditableFocused } from '@/content/useSelectionHandler';
import { formatHighlightForCopy } from '@/shared/exportHighlights';
import { useCopyFeedback } from '@/shared/useCopyFeedback';
import { AddNoteRow, NoteRows, newestFirst } from './Notes';
import { HighlightColorPicker } from './HighlightColorPicker';
import { syncConnectors, TooltipConnectors } from './TooltipConnectors';
import styles from './HighlightsDrawer.module.css';
import tooltipStyles from './HighlightTooltip.module.css';

const DRAG_THRESHOLD = 4; // px the pointer must travel before a press becomes a drag (and pins)
const NO_DRAG = 'button, input, textarea, select, a, [contenteditable], [data-color-picker]'; // presses here keep their own behavior
const COPY_HINT = /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘C' : 'Ctrl+C';

interface Drag {
  pointerId: number;
  startX: number;
  startY: number;
  origin: { x: number; y: number }; // offset when the press began
  rect: DOMRect; // panel box when the press began
  moved: boolean;
}

interface Item {
  entry: TooltipEntry;
  closing: boolean; // gone from the store, playing its exit animation
  deleted?: boolean; // its highlight was deleted: no panel left, only its connector fading out
}

/**
 * What is on screen: every open tooltip, plus the ones still animating out. Order never changes
 * (moving a panel in the DOM would restart its animation), new ones go last. A hover tooltip that is
 * replaced by another, or taken over by the drawer, goes at once; the rest animate out.
 */
function mergeItems(items: Item[], live: TooltipEntry[], drawerOpen: boolean): Item[] {
  const liveByKey = new Map(live.map((e) => [e.key, e]));
  const known = new Set(items.map((i) => i.entry.key));
  const hoverAdded = live.some((e) => !e.pinned && !known.has(e.key));
  const next: Item[] = [];
  for (const item of items) {
    const entry = liveByKey.get(item.entry.key);
    if (entry) {
      next.push(item.entry === entry && !item.closing ? item : { entry, closing: false });
    } else if (!item.entry.pinned && (drawerOpen || hoverAdded)) {
      continue;
    } else {
      next.push(item.closing ? item : { entry: item.entry, closing: true });
    }
  }
  for (const entry of live) if (!known.has(entry.key)) next.push({ entry, closing: false });
  const same = next.length === items.length && next.every((n, i) => n === items[i]);
  return same ? items : next;
}

/**
 * Notes for the highlights under the cursor (one hover tooltip at a time) and for every one the user
 * has pinned. Each looks and animates like the drawer (same panel shell, same enter/exit keyframes);
 * `highlightHover` decides when the hover tooltip is set. Dragging a tooltip pins it where it is: it
 * stays, and the next highlight hovered gets a tooltip of its own. A pinned one can keep being dragged
 * until its pin is clicked or Escape is pressed. Tooltips sit in the page layer (`getPageRoot`), at the
 * page position they were set down: scroll away and they scroll away with the content. They stay when
 * the drawer opens.
 */
export const HighlightTooltip: React.FC = () => {
  const hover = useDrawerStore((s) => s.tooltip);
  const pinned = useDrawerStore((s) => s.pinnedTooltips);
  const isOpen = useDrawerStore((s) => s.isOpen);
  const live = useMemo(() => (hover ? [...pinned, hover] : pinned), [hover, pinned]);

  const [items, setItems] = useState<Item[]>([]);
  const [raised, setRaised] = useState<Record<string, number>>({}); // key -> press order: the last one pressed is on top
  const raiseCount = useRef(0);
  const [hoverKey, setHoverKey] = useState<string | null>(null); // the tooltip under the cursor

  const current = mergeItems(items, live, isOpen);
  if (current !== items) setItems(current);

  const onExited = useCallback((key: string) => {
    setItems((prev) => prev.filter((i) => i.entry.key !== key || !i.closing));
  }, []);
  // A pinned tooltip's line outlives its highlight for a moment, to fade; a hover tooltip just goes
  const onDeleted = useCallback(
    (key: string, pinned: boolean) => {
      if (!pinned) return onExited(key);
      setItems((prev) => prev.map((i) => (i.entry.key === key ? { ...i, deleted: true } : i)));
      setTimeout(() => onExited(key), CONNECTOR_STYLE.exitMs);
    },
    [onExited]
  );
  const onRaise = useCallback((key: string) => {
    setRaised((prev) => ({ ...prev, [key]: ++raiseCount.current }));
  }, []);

  if (current.length === 0) return null;
  return createPortal(
    <>
      <TooltipConnectors
        items={current
          .filter((i) => i.entry.pinned)
          .map((i) => ({
            key: i.entry.key,
            highlightId: i.entry.target.highlightId,
            closing: i.closing,
            deleted: !!i.deleted,
          }))}
        hoverKey={hoverKey}
      />
      {current.map(({ entry, closing }) => (
        <TooltipPanel
          key={entry.key}
          entry={entry}
          closing={closing}
          zIndex={1000 + (raised[entry.key] ?? 0)}
          onRaise={onRaise}
          onHover={setHoverKey}
          onExited={onExited}
          onDeleted={onDeleted}
        />
      ))}
    </>,
    getPageRoot()
  );
};

interface TooltipPanelProps {
  entry: TooltipEntry;
  closing: boolean;
  zIndex: number;
  onRaise: (key: string) => void;
  onHover: (key: string | null) => void;
  onExited: (key: string) => void;
  onDeleted: (key: string, pinned: boolean) => void;
}

/** One tooltip: places itself next to its highlight when it opens, and can be dragged (which pins it) */
const TooltipPanel: React.FC<TooltipPanelProps> = ({
  entry,
  closing,
  zIndex,
  onRaise,
  onHover,
  onExited,
  onDeleted,
}) => {
  const { key, target, pinned } = entry;
  const highlight = useDrawerStore((s) => s.allHighlights.find((h) => h.id === target.highlightId));
  const [offset, setOffset] = useState({ x: 0, y: 0 }); // drag distance from the placed position
  const [origin] = useState(pageOrigin); // the page layer's corner in the viewport when it was placed
  const drag = useRef<Drag | null>(null);

  const placement = useMemo(
    () => placeTooltip(target, { width: window.innerWidth, height: window.innerHeight }),
    [target]
  );

  // Its connector line follows it, in the same commit
  useLayoutEffect(() => {
    syncConnectors();
  }, [offset]);

  // Its highlight was deleted while it was animating out: there is nothing left to animate
  useEffect(() => {
    if (closing && !highlight) onDeleted(key, pinned);
  }, [closing, highlight, key, pinned, onDeleted]);

  if (!highlight) return null;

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
      useDrawerStore.getState().pinTooltip(key);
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

  return (
    <div
      data-highlight-tooltip
      data-tooltip-key={key}
      data-tooltip-pinned={pinned ? '' : undefined}
      className={`absolute left-0 cursor-grab active:cursor-grabbing${closing ? ' pointer-events-none' : ''}`}
      style={{
        width: DRAWER_CONFIG.WIDTH,
        zIndex,
        top: placement.anchorY - origin.y,
        translate: `${placement.x - origin.x + offset.x}px calc(${above ? '-100%' : '0px'} + ${offset.y}px)`,
      }}
      onPointerDownCapture={() => onRaise(key)}
      onPointerEnter={() => onHover(key)}
      onPointerLeave={() => onHover(null)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <Panel
        key={target.highlightId}
        kind="tooltip"
        closing={closing}
        style={{
          contain: 'paint',
          outline: 'none',
          maxHeight: placement.maxHeight,
          // The highlight's edge, TOOLTIP_GAP beyond the near edge: the scale animation grows from it at any height
          transformOrigin: `${placement.originX}px ${above ? `calc(100% + ${TOOLTIP_GAP}px)` : `${-TOOLTIP_GAP}px`}`,
        }}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && closing) onExited(key);
        }}
      >
        {pinned && (
          // kept raw: one-off, the pin in the header's gutter
          <button
            type="button"
            data-tooltip-unpin
            aria-label="Unpin notes"
            title="Unpin"
            onClick={() => useDrawerStore.getState().hideTooltip(key)}
            // kept off-scale: top-[20px] centres the 12px pin on the header's 20px row
            className={`${tooltipStyles.pin} absolute top-[20px] left-4 z-10 cursor-pointer text-muted hover:text-danger focus-visible:text-danger after:absolute after:-inset-1 after:content-['']`}
          >
            <Pin size={12} fill="currentColor" className={tooltipStyles.pinOn} />
            <PinOff size={12} className={tooltipStyles.pinOff} />
          </button>
        )}
        <TooltipBody highlight={highlight} above={above} />
      </Panel>
    </div>
  );
};

/**
 * The header's "Notes" label, which is also the copy button: under the cursor it reads "Copy" (and
 * its shortcut), after a copy "Copied". Cmd/Ctrl+C over the tooltip does the same when nothing is
 * selected and no text is being edited, so the shortcut never takes a copy the user meant.
 */
const CopyLabel: React.FC<{ highlight: Highlight }> = ({ highlight }) => {
  const { copied, copy } = useCopyFeedback();
  const ref = useRef<HTMLButtonElement>(null);
  const latest = useRef(highlight);
  latest.current = highlight;
  const copyRef = useRef(copy);
  copyRef.current = copy;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'c' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey)
        return;
      const panel = ref.current?.closest('[data-highlight-tooltip]');
      if (!panel || panel.classList.contains('pointer-events-none')) return; // on its way out
      const root = ref.current?.getRootNode() as ShadowRoot;
      if (!panel.matches(':hover') && !(root.activeElement && panel.contains(root.activeElement))) {
        return;
      }
      if (e.isComposing || isEditableFocused() || window.getSelection()?.isCollapsed === false) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) void copyRef.current(formatHighlightForCopy(latest.current));
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return (
    // kept raw: one-off, the "Notes" label that is also the copy button
    <button
      ref={ref}
      type="button"
      data-tooltip-copy
      data-copied={copied ? '' : undefined}
      aria-label="Copy highlight and notes"
      onClick={() => void copy(formatHighlightForCopy(highlight))}
      className={`${tooltipStyles.copy} relative text-caption text-muted hover:text-primary focus-visible:text-primary cursor-pointer after:absolute after:-inset-1 after:content-['']`}
    >
      <span aria-hidden className={`${tooltipStyles.face} ${tooltipStyles.faceRest}`}>
        Notes
      </span>
      <span aria-hidden className={`${tooltipStyles.face} ${tooltipStyles.faceCopy}`}>
        Copy <span className="opacity-50">{COPY_HINT}</span>
      </span>
      <span aria-hidden className={`${tooltipStyles.face} ${tooltipStyles.faceDone}`}>
        Copied
      </span>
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
    <div className="shrink-0 px-drawer-inset pt-4 pb-1">
      {/* kept off-scale: 20px row, the height of the color swatches (the pin is centred on it too) */}
      <div className="flex h-[20px] items-center justify-between">
        <CopyLabel highlight={highlight} />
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
      // scrollContainer (hidden scrollbar, overflow-y) is applied here, not through `composes`:
      // composing across files adds a second copy of that stylesheet with theme() left unresolved
      className={`${styles.scrollContainer} ${tooltipStyles.list} ${above ? tooltipStyles.listAbove : tooltipStyles.listBelow}`}
    >
      <NoteRows highlightId={highlight.id} notes={notes} borderSide={above ? 'top' : 'bottom'} />
    </div>
  );

  return above ? (
    <>
      {header}
      {list}
      <div className="shrink-0 px-drawer-inset pb-2">
        {hasNotes && <div className="border-t border-etched shadow-etch-lip" />}
        <AddNoteRow highlightId={highlight.id} hasNotes={hasNotes} />
      </div>
    </>
  ) : (
    <>
      {header}
      <div className="shrink-0 px-drawer-inset">
        <AddNoteRow highlightId={highlight.id} hasNotes={hasNotes} />
        {hasNotes && <div className="border-t border-etched shadow-etch-lip" />}
      </div>
      {list}
    </>
  );
};
