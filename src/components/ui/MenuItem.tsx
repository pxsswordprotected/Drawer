import type { ButtonHTMLAttributes } from 'react';

/** `keyNav`: the menu is being driven by arrow keys, so the focused item shows */
export const menuItemClass = (keyNav: boolean) =>
  `block w-full cursor-pointer rounded-control px-2 py-2 text-left text-compact outline-none hover:bg-control-hover ${keyNav ? 'focus:bg-control-hover' : ''}`;

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'style' | 'role'> & {
  keyNav: boolean;
  /** A confirmation blink: lit at `litPct` of text.primary, or forced dark between blinks */
  flash?: 'on' | 'off';
  litPct?: number;
};

export function MenuItem({ keyNav, flash, litPct, ...props }: Props) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`${menuItemClass(keyNav)} text-primary ${flash === 'off' ? '!bg-transparent' : ''}`}
      // kept: text.primary at a runtime strength, matched to the marks' blink
      style={flash === 'on' ? { backgroundColor: `rgb(245 245 245 / ${litPct}%)` } : undefined}
      {...props}
    />
  );
}
