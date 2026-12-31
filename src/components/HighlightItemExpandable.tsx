import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Highlight } from '@/shared/types';
import { drawQuoteBacking } from '@/content/pageHighlighter';
import { useDrawerStore } from '@/store/drawerStore';
import { NotesSection } from './Notes';
import { useQuoteHold } from './useQuoteHold';
import styles from './HighlightItemExpandable.module.css';
import { staggerDelayMs } from '@/shared/constants';

interface HighlightItemExpandableProps {
  highlight: Highlight;
  index: number;
  isStaggering?: boolean;
  onScrollToItem: (index: number) => void;
  disableHold?: boolean;
  expandInstantly?: boolean;
  checkboxSlot?: React.ReactNode;
}

// memo + boolean selector: selecting a highlight re-renders only the rows whose
// expanded state changed, not every row in the list
export const HighlightItemExpandable = React.memo(function HighlightItemExpandable({
  highlight,
  index,
  isStaggering = false,
  onScrollToItem,
  disableHold = false,
  expandInstantly = false,
  checkboxSlot,
}: HighlightItemExpandableProps) {
  const isExpanded = useDrawerStore((s) => s.selectedHighlightId === highlight.id);
  const selectHighlight = useDrawerStore((s) => s.selectHighlight);
  const clearSelectedHighlight = useDrawerStore((s) => s.clearSelectedHighlight);

  // Track previous expanded state to detect switch-collapse (another highlight selected)
  const prevExpandedRef = useRef(isExpanded);
  useEffect(() => {
    prevExpandedRef.current = isExpanded;
  });
  // Only evaluated in the render where this row just collapsed. Reading the store here
  // (instead of subscribing) keeps other rows from re-rendering when selection
  // toggles between none and some. Collapses while the drawer is closed (deselect after
  // the exit animation) are instant too, so nothing animates on the next open.
  const isSwitchCollapse =
    prevExpandedRef.current &&
    !isExpanded &&
    (useDrawerStore.getState().selectedHighlightId != null || !useDrawerStore.getState().isOpen);

  // The quote's strokes, again whenever its lines change (expanding, fonts arriving). The observer
  // reports once on starting, and before the frame is painted
  const textRef = useRef<HTMLParagraphElement>(null);
  const backingRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const text = textRef.current!;
    const sizes = new ResizeObserver(() =>
      drawQuoteBacking(backingRef.current!, text, highlight.id, highlight.color)
    );
    sizes.observe(text);
    return () => sizes.disconnect();
  }, [highlight.id, highlight.color, highlight.text, isExpanded]);

  const hold = useQuoteHold(highlight.id, backingRef, !disableHold);

  const handleClick = useCallback(() => {
    if (hold.spentRef.current) {
      hold.spentRef.current = false;
      return;
    }
    if (isExpanded) {
      clearSelectedHighlight();
    } else {
      selectHighlight(highlight.id);
    }
    // Top edge stays in place for both expand and collapse — scroll immediately
    requestAnimationFrame(() => onScrollToItem(index));
  }, [
    hold.spentRef,
    isExpanded,
    clearSelectedHighlight,
    selectHighlight,
    highlight.id,
    onScrollToItem,
    index,
  ]);

  const handleNotesClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
  }, []);

  const staggerDelay = staggerDelayMs(index);

  return (
    <div
      className={`${styles.expandableItem} ${isStaggering ? styles.staggerEntry : ''}`}
      data-expanded={isExpanded ? 'true' : 'false'}
      onClick={handleClick}
      onPointerDown={hold.onPointerDown}
      style={isStaggering ? { animationDelay: `${staggerDelay}ms` } : undefined}
    >
      <div
        className={styles.highlightVisual}
        style={{ position: 'relative' }}
        // no notes: Copy's wash covers the quote alone (HighlightsDrawer.module.css)
        data-bare-quote={highlight.notes?.length ? undefined : ''}
      >
        {checkboxSlot}
        <div ref={backingRef} aria-hidden className={styles.backing} />
        <p
          ref={textRef}
          className={`${isExpanded ? styles.highlightTextExpanded : styles.highlightText} text-primary`}
        >
          {highlight.text}
        </p>
      </div>

      <div
        className={
          isExpanded
            ? expandInstantly
              ? styles.notesOuterExpandedInstant
              : styles.notesOuterExpanded
            : isSwitchCollapse
              ? styles.notesOuterInstant
              : styles.notesOuter
        }
        aria-hidden={!isExpanded}
      >
        <div className={styles.notesInner} onClick={handleNotesClick} data-no-hold>
          <div className={`${isExpanded ? styles.notesFadeInActive : styles.notesFadeIn}`}>
            <NotesSection highlightId={highlight.id} notes={highlight.notes} />
          </div>
        </div>
      </div>
    </div>
  );
});
