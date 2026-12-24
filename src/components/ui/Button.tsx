import type { ButtonHTMLAttributes } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style'> & {
  /** md and sm set the side padding, full fills its container, square is 32 by 32 */
  size?: 'md' | 'sm' | 'full' | 'square';
  /** A secondary action: muted until hovered */
  quiet?: boolean;
  /** The label sits 1px lower (optical) and digits keep one width */
  nudge?: boolean;
  /** Set it (false included) on a button that confirms success in place; true shows the check */
  done?: boolean;
  /** Ignores the pointer without looking disabled */
  blocked?: boolean;
  /** 2px corners rather than a control's: the settings' buttons */
  sharp?: boolean;
};

// square holds a glyph, which keeps the text size around it
const sizes = {
  md: 'px-4 text-compact font-default',
  sm: 'px-3 text-compact font-default',
  full: 'w-full text-compact font-default',
  square: 'w-8 shrink-0',
};

const CheckMark = ({ overlay }: { overlay?: boolean }) => (
  <svg
    className={overlay ? 'absolute text-success' : undefined}
    width="14"
    height="11"
    viewBox="0 0 14 11"
    fill="none"
  >
    <path
      d="M1 5.5L5 9.5L13 1.5"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="miter"
      strokeLinecap="square"
    />
  </svg>
);

/** No className or style prop on purpose: placement belongs to the parent, looks belong here. */
export function Button({
  size = 'md',
  quiet,
  nudge,
  done,
  blocked,
  sharp,
  type = 'button',
  children,
  ...props
}: Props) {
  return (
    <button
      type={type}
      className={`flex h-8 cursor-pointer items-center justify-center ${sharp ? 'rounded-square' : 'rounded-control'} shadow-bevel transition-colors disabled:pointer-events-none disabled:opacity-40 ${sizes[size]} ${
        done ? 'bg-success-subtle' : 'bg-control hover:bg-control-hover'
      } ${quiet ? 'text-muted hover:text-primary' : 'text-primary'} ${nudge ? 'pt-px tabular-nums' : ''} ${
        done === undefined ? '' : 'relative overflow-hidden'
      } ${blocked ? 'pointer-events-none' : ''}`}
      {...props}
    >
      {done === undefined ? (
        children
      ) : (
        <>
          <span className={done ? 'invisible' : ''}>{children}</span>
          {done && <CheckMark overlay />}
        </>
      )}
    </button>
  );
}

/** Stands where a full-width button was, once its action has succeeded */
export const ButtonDone = () => (
  <div className="flex h-8 w-full items-center justify-center rounded-control bg-success-subtle text-success shadow-bevel">
    <CheckMark />
  </div>
);
