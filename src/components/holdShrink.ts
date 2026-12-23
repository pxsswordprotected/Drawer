import type { MutableRefObject } from 'react';
import { duration, ease } from '@/design/tokens';

const HELD_SCALE = 0.7; // how small a name has drawn in by the end of the hold
const HELD_OPACITY = 0.4; // under reduced motion it fades this far instead

/**
 * The name of what is being deleted draws in toward the middle of its own text while Delete is held
 * (`holdMs`), and springs back if it is let go: a transform, so nothing around it moves. `motion`
 * holds the animation under way.
 */
export function holdShrink(
  name: HTMLElement | null | undefined,
  motion: MutableRefObject<Animation | null>,
  held: boolean,
  holdMs: number
) {
  if (!name) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const property = still ? 'opacity' : 'transform';
  const from = getComputedStyle(name)[property]; // where a motion cut short has it
  motion.current?.cancel();
  if (held) {
    // Measured with no motion applied: the name's box may be wider than a short name's text
    const range = document.createRange();
    range.selectNodeContents(name);
    const text = range.getBoundingClientRect();
    const middle = text.left + text.width / 2 - name.getBoundingClientRect().left;
    name.style.transformOrigin = `${middle}px 50%`;
  }
  const drawnIn = still ? HELD_OPACITY : `scale(${HELD_SCALE})`;
  const atRest = still ? 1 : 'none';
  motion.current = name.animate([{ [property]: from }, { [property]: held ? drawnIn : atRest }], {
    duration: held ? holdMs : duration['hold-release'],
    easing: held ? 'linear' : ease.overshoot,
    fill: held ? 'forwards' : 'none', // held: it stays drawn in until it is gone
  });
}
