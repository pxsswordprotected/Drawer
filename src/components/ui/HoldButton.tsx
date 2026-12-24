import type { ButtonHTMLAttributes } from 'react';
import { duration, ease } from '@/design/tokens';
import { menuItemClass } from './MenuItem';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style' | 'children'> & {
  /** solid: the red button. menuitem: a row of a menu */
  variant: 'solid' | 'menuitem';
  holding: boolean;
  /** How long the fill takes; the parent's timer must match */
  holdMs: number;
  label: string;
  /** solid: it has fired; shows "Deleted" over the filled button */
  done?: boolean;
  /** solid: nothing to delete */
  empty?: boolean;
  /** menuitem: see MenuItem */
  keyNav?: boolean;
  /** solid: see Button */
  sharp?: boolean;
};

// The fill sweeps in over the hold and springs back on release
const sweep = (filled: boolean, holding: boolean, holdMs: number, property: string) => ({
  clipPath: filled ? 'inset(0px 0% 0px 0px)' : 'inset(0px 100% 0px 0px)',
  transitionProperty: property,
  transitionDuration: `${holding ? holdMs : duration['hold-release']}ms`,
  transitionTimingFunction: holding ? ease.linear : ease.overshoot,
});

/**
 * Hold to delete. The timer and what it deletes are the parent's: this only draws the hold, and
 * passes the parent's pointer and key handlers to the button.
 */
export function HoldButton({
  variant,
  holding,
  holdMs,
  label,
  done = false,
  empty = false,
  keyNav = false,
  sharp,
  ...props
}: Props) {
  // kept: scale-[97%] is the press feedback amount, not a spacing value
  const press = `relative select-none overflow-hidden transition-transform duration-press ${holding ? 'scale-[97%]' : 'scale-100'}`;

  if (variant === 'menuitem') {
    return (
      <button
        type="button"
        role="menuitem"
        className={`${menuItemClass(keyNav)} ${press} text-danger`}
        {...props}
      >
        <span>{label}</span>
        {/* The fill carries its own light label, clipped with it: red text would vanish on red */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-danger px-2 py-2 text-compact text-primary"
          style={sweep(holding, holding, holdMs, 'clip-path')}
        >
          {label}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`flex h-8 items-center justify-center ${sharp ? 'rounded-square' : 'rounded-control'} bg-danger px-4 text-compact font-default text-primary ${press} ${
        // Faded only when empty, not while it says "Deleted"
        !done && empty ? 'opacity-40' : ''
      } ${!done && !empty ? 'cursor-pointer' : 'pointer-events-none'}`}
      {...props}
    >
      <span className={`relative z-10 ${done ? 'invisible' : ''}`}>{label}</span>
      {done && (
        <span className="absolute inset-0 z-10 flex items-center justify-center text-primary">
          Deleted
        </span>
      )}
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-px bg-danger-pressed"
        style={sweep(holding || done, holding, holdMs, 'clip-path, background-color')}
      />
    </button>
  );
}
