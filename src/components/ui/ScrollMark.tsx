import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const TOP_GAP = 4; // where the mark rests, from the top of the box
const BOTTOM_GAP = 16; // and at the end, from its bottom

interface Props {
  /** The scroll box it reports on. Both sit in the same positioned parent, this one after it */
  scroller: RefObject<HTMLElement>;
  /** Items in the box now, and in all: the ones not drawn yet are still to be scrolled through */
  drawn: number;
  total: number;
}

/**
 * A scrollbar cut down to one short mark: it sits as far down its box as the box has been scrolled
 * through, and is gone when everything fits. It only shows the place; it cannot be dragged.
 */
export function ScrollMark({ scroller, drawn, total }: Props) {
  const markRef = useRef<HTMLSpanElement>(null);

  // Placed directly, not through state: scrolling renders nothing
  const place = useCallback(() => {
    const box = scroller.current;
    const mark = markRef.current;
    if (!box || !mark) return;
    // Undrawn items are taken to be as tall as the drawn ones, so more being drawn moves nothing
    const height = drawn ? box.scrollHeight * (total / drawn) : box.scrollHeight;
    const travel = height - box.clientHeight;
    mark.hidden = travel < 1;
    if (mark.hidden) return;
    const track = box.clientHeight - TOP_GAP - BOTTOM_GAP - mark.offsetHeight;
    const through = Math.min(1, box.scrollTop / travel);
    mark.style.transform = `translateY(${box.offsetTop + TOP_GAP + through * track}px)`;
  }, [scroller, drawn, total]);

  useLayoutEffect(place); // whatever was just drawn may have changed the box's height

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

  return (
    // kept off-scale: a 2px mark
    <span
      ref={markRef}
      aria-hidden
      data-scroll-mark
      className="pointer-events-none absolute -right-3 top-0 h-6 w-[2px] rounded-full bg-current text-muted"
    />
  );
}
