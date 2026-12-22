import type { ButtonHTMLAttributes } from 'react';

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style'> & {
  /** Set it (false included) on a toggle: on reads as text, off recedes. Unset, it is a link. */
  pressed?: boolean;
};

/**
 * A line of text that does something, in the search results. A press does not take focus, so
 * typing in the search box carries on.
 */
export function TextAction({ pressed, onMouseDown, ...props }: Props) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      className={`text-left text-body ${
        pressed === undefined
          ? 'text-primary underline underline-offset-4'
          : pressed
            ? 'text-primary'
            : 'text-muted hover:text-primary'
      }`}
      onMouseDown={(e) => {
        e.preventDefault();
        onMouseDown?.(e);
      }}
      {...props}
    />
  );
}
