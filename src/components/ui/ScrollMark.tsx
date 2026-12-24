import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import styles from './ScrollMark.module.css';

const BOTTOM_GAP = 16; // where the rail ends, from the bottom of the box; it starts with the list
const GUTTER = 36; // the space right of the list that wakes the mark: to its press target's far edge
const FADE = 32; // an edge fade's height (h-8), and the scrolling it takes to come in fully
const SCROLL_END_MS = 250; // no scrolling for this long and it has stopped; spans a wheel's notches
const INTENT_MS = 200; // scrolling this soon after a wheel, touch or key is the reader's own
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Tab']);

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** How strong an edge fade is with `beyond` px of list past that edge: eased in and out */
const fadeFor = (beyond: number) => {
  const t = clamp(beyond / FADE);
  return String(t * t * (3 - 2 * t));
};

interface Props {
  /**
   * The scroll box it reports on. Both sit in the same positioned parent, this one after it. The
   * parent's right edge is the list's, with the reading column's padding outside it
   */
  scroller: RefObject<HTMLElement>;
  /** Items in the box now, and in all: the ones not drawn yet are still to be scrolled through */
  drawn: number;
  total: number;
  /** A drag has gone as far as item `upTo`: it has to be drawn for the box to scroll there */
  onReach: (upTo: number) => void;
}

/**
 * A list's scrollbar, quiet until wanted, and the soft edges of the list it belongs to. At rest it
 * is a hairline on a fainter one. Scrolling, or bringing the pointer near, wakes it into a pill in
 * its groove, which can be dragged, or pressed anywhere along to jump there. Scrolling the list
 * from the code (a new search, keeping a clicked row in place) does not wake it. The edges fade
 * where there is more list past them. All of it is gone when everything fits.
 */
export function ScrollMark({ scroller, drawn, total, onReach }: Props) {
  const railRef = useRef<HTMLDivElement>(null);
  const carriageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  // While held: how far through the drag has asked to be, and where on the pill it was taken hold of
  const drag = useRef<{ through: number; grip: number } | null>(null);
  const near = useRef(false);
  const intent = useRef(-Infinity); // when the reader last did something that scrolls
  const scrolling = useRef<ReturnType<typeof setTimeout>>(); // set while the reader is scrolling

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
    const carriage = carriageRef.current;
    const top = topRef.current;
    const bottom = bottomRef.current;
    if (!box || !rail || !carriage || !top || !bottom) return;
    const distance = travel();
    rail.hidden = top.hidden = bottom.hidden = distance < 1;
    if (rail.hidden) return;

    // The box's own padding is not list: the rail starts below the top one
    const { paddingTop, paddingBottom } = getComputedStyle(box);
    const length = box.clientHeight - parseFloat(paddingTop) - BOTTOM_GAP;
    rail.style.top = `${box.offsetTop + parseFloat(paddingTop)}px`;
    rail.style.height = `${length}px`;
    // Under a drag the pill stays with the pointer, even before the rows there are drawn
    const through = drag.current?.through ?? clamp(box.scrollTop / distance);
    carriage.style.transform = `translateY(${through * (length - carriage.offsetHeight)}px)`;

    for (const fade of [top, bottom]) {
      fade.style.left = `${box.offsetLeft}px`;
      fade.style.width = `${box.offsetWidth}px`;
    }
    top.style.top = `${box.offsetTop}px`;
    bottom.style.top = `${box.offsetTop + box.clientHeight - FADE}px`;
    top.style.opacity = fadeFor(box.scrollTop);
    bottom.style.opacity = fadeFor(distance - box.scrollTop - parseFloat(paddingBottom));
  }, [scroller, travel]);

  const follow = useCallback(() => {
    if (drag.current) scroller.current!.scrollTop = drag.current.through * travel();
    place();
  }, [scroller, travel, place]);

  // Whatever was just drawn may have changed the box's height, or be what a drag was waiting for
  useLayoutEffect(follow);

  // Shows the pill in its groove
  const wake = useCallback(() => {
    railRef.current!.dataset.awake = '';
  }, []);

  // Back to hairlines at once, unless something still wants the pill
  const rest = useCallback(() => {
    if (!near.current && !drag.current && !scrolling.current) {
      delete railRef.current!.dataset.awake;
    }
  }, []);

  useEffect(() => () => clearTimeout(scrolling.current), []);

  useEffect(() => {
    const box = scroller.current;
    const list = box?.parentElement;
    if (!box || !list) return;

    const meant = () => {
      intent.current = performance.now();
    };
    const scrolled = () => {
      place();
      if (performance.now() - intent.current > INTENT_MS) return;
      meant(); // a glide goes on after the finger has left
      wake();
      clearTimeout(scrolling.current);
      scrolling.current = setTimeout(() => {
        scrolling.current = undefined;
        rest();
      }, SCROLL_END_MS);
    };
    // A press on a row is not scrolling, though keeping the row in place may scroll the list
    const pressed = () => {
      intent.current = -Infinity;
    };
    const keyed = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches('input, textarea');
      const space = e.key === ' ' && e.target === document.body;
      if (e.key === 'Tab' || space || (!typing && SCROLL_KEYS.has(e.key))) meant();
    };
    const setNear = (next: boolean) => {
      if (next === near.current) return;
      near.current = next;
      if (next) wake();
      else rest();
    };
    // Anywhere in the gutter right of the list: none of the list itself, where titles are clicked,
    // nor of the highlights beyond it
    const pointed = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const { top, bottom } = box.getBoundingClientRect();
      const edge = list.getBoundingClientRect().right;
      setNear(
        !railRef.current!.hidden &&
          e.clientX > edge &&
          e.clientX <= edge + GUTTER &&
          e.clientY >= top &&
          e.clientY <= bottom
      );
    };
    const left = () => setNear(false);

    const resized = new ResizeObserver(place);
    resized.observe(box);
    const passive = { passive: true };
    box.addEventListener('scroll', scrolled, passive);
    box.addEventListener('wheel', meant, passive);
    box.addEventListener('touchmove', meant, passive);
    box.addEventListener('pointerdown', pressed, passive);
    window.addEventListener('keydown', keyed, true);
    window.addEventListener('pointermove', pointed, passive);
    document.documentElement.addEventListener('pointerleave', left);
    return () => {
      resized.disconnect();
      box.removeEventListener('scroll', scrolled);
      box.removeEventListener('wheel', meant);
      box.removeEventListener('touchmove', meant);
      box.removeEventListener('pointerdown', pressed);
      window.removeEventListener('keydown', keyed, true);
      window.removeEventListener('pointermove', pointed);
      document.documentElement.removeEventListener('pointerleave', left);
    };
  }, [scroller, place, wake, rest]);

  const scrub = (pointerY: number) => {
    const held = drag.current!;
    const rail = railRef.current!.getBoundingClientRect();
    const room = rail.height - carriageRef.current!.offsetHeight;
    held.through = clamp((pointerY - held.grip - rail.top) / room);
    onReach(Math.ceil(held.through * total));
    follow();
  };

  const release = () => {
    drag.current = null;
    delete railRef.current!.dataset.dragging;
    place();
    rest();
  };

  return (
    <>
      <div
        ref={topRef}
        aria-hidden
        data-scroll-fade="top"
        className={`${styles.fadeTop} pointer-events-none absolute z-10 h-8`}
      />
      <div
        ref={bottomRef}
        aria-hidden
        data-scroll-fade="bottom"
        className={`${styles.fadeBottom} pointer-events-none absolute z-10 h-8`}
      />
      {/* kept off-scale: the 24px press target is centred 24px right of the list */}
      <div
        ref={railRef}
        aria-hidden
        data-scroll-mark
        className={`${styles.rail} absolute -right-[36px] z-10 w-6 touch-none`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault(); // no text selection while scrubbing
          e.currentTarget.setPointerCapture(e.pointerId); // the drag holds wherever the pointer goes
          const pill = carriageRef.current!.getBoundingClientRect();
          const onPill = e.clientY >= pill.top && e.clientY <= pill.bottom;
          drag.current = {
            through: clamp(scroller.current!.scrollTop / travel()),
            grip: onPill ? e.clientY - pill.top : pill.height / 2,
          };
          e.currentTarget.dataset.dragging = '';
          wake();
          if (!onPill) scrub(e.clientY); // pressed on the groove: the pill comes to the pointer
        }}
        onPointerMove={(e) => {
          if (drag.current) scrub(e.clientY);
        }}
        // Fires after a release and after a cancelled touch alike
        onLostPointerCapture={release}
        // Over the scrollbar, the wheel still scrolls its list
        onWheel={(e) => {
          intent.current = performance.now();
          scroller.current!.scrollTop += e.deltaY;
        }}
      >
        {/* kept off-scale: the groove runs 2px past the pill's ends */}
        <span className={`${styles.restRail} absolute inset-0 mx-auto w-px`} />
        <span
          className={`${styles.groove} absolute inset-x-0 -inset-y-[2px] mx-auto w-3 rounded-control`}
        />
        <div ref={carriageRef} className={`${styles.carriage} absolute inset-x-0 top-0 h-8`}>
          <span className={`${styles.hair} absolute inset-0 mx-auto w-px`} />
          <span className={`${styles.pill} absolute inset-0 mx-auto w-2 rounded-control`} />
        </div>
      </div>
    </>
  );
}
