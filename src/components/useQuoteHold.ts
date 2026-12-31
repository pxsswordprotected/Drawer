import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import {
  CLICK_GRACE_MS,
  FEEDBACK_DELAY_MS,
  cancelMarkDeleteSweep,
  removeMarksAfterSweep,
  startMarkDeleteSweep,
  sweepQuoteBacking,
} from '@/content/pageHighlighter';
import { duration } from '@/design/tokens';
import { useDrawerStore } from '@/store/drawerStore';

const SWEEP_MS = duration.hold - FEEDBACK_DELAY_MS;

/**
 * Hold-to-delete for a quote in the drawer's list, with the timing of a mark on the page: a press
 * shorter than CLICK_GRACE_MS is still a click, the strokes (here and on the page) start sweeping
 * away after FEEDBACK_DELAY_MS, and the highlight is gone at `duration.hold`. Letting go early or
 * moving off the row brings them back. Presses inside `[data-no-hold]` are left alone.
 */
export function useQuoteHold(id: string, backing: RefObject<HTMLElement>, enabled: boolean) {
  const abortRef = useRef<(() => void) | null>(null);
  const spentRef = useRef(false); // the last press was a hold: its click must not expand the row

  useEffect(() => () => abortRef.current?.(), []);

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    spentRef.current = false;
    if (!enabled || !e.isPrimary || e.button !== 0) return;
    if ((e.target as Element).closest('[data-no-hold]')) return;

    abortRef.current?.();
    const row = e.currentTarget;
    const root = row.getRootNode() as Document | ShadowRoot;
    const { pointerId } = e;
    const started = performance.now();
    let x = e.clientX;
    let y = e.clientY;
    let sweeping = false;

    const onRow = () => row.contains(root.elementFromPoint(x, y));

    const end = () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      if (row.hasPointerCapture(pointerId)) row.releasePointerCapture(pointerId);
      row.style.userSelect = '';
      abortRef.current = null;
    };
    const abort = () => {
      end();
      if (!sweeping) return;
      sweepQuoteBacking(backing.current, null);
      cancelMarkDeleteSweep([id]);
    };
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      x = ev.clientX;
      y = ev.clientY;
      if (onRow()) return;
      spentRef.current = true;
      abort();
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      spentRef.current = performance.now() - started >= CLICK_GRACE_MS;
      abort();
    };
    const cancel = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      spentRef.current = true;
      abort();
    };

    let timer = setTimeout(() => {
      sweeping = true;
      row.style.userSelect = 'none';
      window.getSelection()?.removeAllRanges();
      row.setPointerCapture(pointerId);
      sweepQuoteBacking(backing.current, SWEEP_MS);
      startMarkDeleteSweep([id], SWEEP_MS);

      timer = setTimeout(() => {
        spentRef.current = true;
        // The row may have scrolled or closed from under a still pointer
        if (!onRow()) return abort();
        end();
        removeMarksAfterSweep([id]);
        useDrawerStore.getState().deleteHighlight(id);
      }, SWEEP_MS);
    }, FEEDBACK_DELAY_MS);

    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    abortRef.current = abort;
  };

  return { onPointerDown, spentRef };
}
