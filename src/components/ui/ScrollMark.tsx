import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import styles from './ScrollMark.module.css';

const TOP_GAP = 4; // where the track starts, from the top of the box
const BOTTOM_GAP = 16; // and where it ends, from its bottom

interface Props {
  /** The scroll box it reports on. Both sit in the same positioned parent, this one after it */
  scroller: RefObject<HTMLElement>;
  /** Items in the box now, and in all: the ones not drawn yet are still to be scrolled through */
  drawn: number;
  total: number;
  /** A drag has gone as far as item `upTo`: it has to be drawn for the box to scroll there */
  onReach: (upTo: number) => void;
}

/**
 * A scrollbar cut down to one short pill: it sits as far down its box as the box has been scrolled
 * through, and is gone when everything fits. It can be dragged, and while it is held the groove it
 * runs in shows.
 */
export function ScrollMark({ scroller, drawn, total, onReach }: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  // While held: how far through the drag has asked to be, and where on the mark it was taken hold of
  const drag = useRef<{ through: number; grip: number } | null>(null);

  // How far the box can scroll. Undrawn items are taken to be as tall as the drawn ones, so more
  // being drawn moves nothing
  const travel = useCallback(() => {
    const box = scroller.current!;
    const height = drawn ? box.scrollHeight * (total / drawn) : box.scrollHeight;
    return height - box.clientHeight;
  }, [scroller, drawn, total]);

  // Placed directly, not through state: scrolling renders nothing
  const place = useCallback(() => {
    const box = scroller.current;
    const rail = railRef.current;
    const thumb = thumbRef.current;
    if (!box || !rail || !thumb) return;
    const distance = travel();
    rail.hidden = distance < 1;
    if (rail.hidden) return;
    const length = box.clientHeight - TOP_GAP - BOTTOM_GAP;
    rail.style.top = `${box.offsetTop + TOP_GAP}px`;
    rail.style.height = `${length}px`;
    // Under a drag the mark stays with the pointer, even before the rows there are drawn
    const through = drag.current?.through ?? Math.min(1, box.scrollTop / distance);
    thumb.style.transform = `translateY(${through * (length - thumb.offsetHeight)}px)`;
  }, [scroller, travel]);

  const follow = useCallback(() => {
    if (drag.current) scroller.current!.scrollTop = drag.current.through * travel();
    place();
  }, [scroller, travel, place]);

  // Whatever was just drawn may have changed the box's height, or be what a drag was waiting for
  useLayoutEffect(follow);

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const resized = new ResizeObserver(place);
    resized.observe(box);
    box.addEventListener('scroll', place, { passive: true });
    return () => {
      resized.disconnect();
      box.removeEventListener('scroll', place);
    };
  }, [scroller, place]);

  const release = () => {
    drag.current = null;
    delete railRef.current!.dataset.dragging;
    place();
  };

  return (
    // kept off-scale: the 16px press target puts its 8px pill 7px from the list
    <div
      ref={railRef}
      aria-hidden
      data-scroll-mark
      className="group/rail pointer-events-none absolute -right-[19px] w-4"
    >
      {/* kept off-scale: the groove, 2px wider than the pill on each side */}
      <span
        className={`${styles.track} absolute -inset-y-[2px] left-[2px] w-3 rounded-full opacity-0 transition-opacity duration-fast group-data-[dragging]/rail:opacity-100`}
      />
      <div
        ref={thumbRef}
        className={`${styles.grip} pointer-events-auto absolute inset-x-0 top-0 flex h-8 cursor-grab touch-none justify-center active:cursor-grabbing`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault(); // no text selection while dragging
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = {
            through: Math.min(1, scroller.current!.scrollTop / travel()),
            grip: e.clientY - e.currentTarget.getBoundingClientRect().top,
          };
          railRef.current!.dataset.dragging = '';
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const rail = railRef.current!.getBoundingClientRect();
          const at = e.clientY - drag.current.grip - rail.top;
          const through = at / (rail.height - e.currentTarget.offsetHeight);
          drag.current.through = Math.max(0, Math.min(1, through));
          onReach(Math.ceil(drag.current.through * total));
          follow();
        }}
        // Fires after a release and after a cancelled touch alike
        onLostPointerCapture={release}
      >
        <span className={`${styles.pill} h-full w-2 rounded-full`} />
      </div>
    </div>
  );
}
