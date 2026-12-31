import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SortOrder } from '@/library/search';

/** How each order reads on the trigger */
const NAMES: Record<SortOrder, string> = {
  recent: 'Recent',
  oldest: 'Oldest',
  most: 'Most',
  least: 'Least',
  title: 'A–Z',
  'title-desc': 'Z–A',
};

/** A menu row per thing sorted by: the way it is first picked (up arrow), then the way back (down) */
const ROWS: { label: string; orders: [SortOrder, SortOrder] }[] = [
  { label: 'Date', orders: ['recent', 'oldest'] },
  { label: 'Highlights', orders: ['most', 'least'] },
  { label: 'Title', orders: ['title', 'title-desc'] },
];

/**
 * The page list's order, as two buttons with one job each: an arrow for which way it runs, which
 * turns it round, and its name, which opens a menu under it, flush right, of what to sort by.
 * Nothing happens until a click. Neither moves when the order changes: the name has a fixed width.
 * The menu opens without a fade and leaves at `press`. The mouse never moves focus, so typing in
 * the search box carries on. Both are lit while the order is not the usual one.
 */
export const SortMenu: React.FC<{
  value: SortOrder;
  onChange: (order: SortOrder) => void;
}> = ({ value, onChange }) => {
  const [open, setOpen] = useState(false);
  // The focused item shows only once keys are used, as in the right-click menus
  const [keyNav, setKeyNav] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const lit = open || value !== 'recent';
  // h-6 to look at, 32px to press
  const half = `relative flex h-6 cursor-pointer items-center rounded-square outline-none transition-colors after:absolute after:inset-x-0 after:-inset-y-1 hover:bg-control focus-visible:ring-1 focus-visible:ring-divider ${
    lit ? 'text-primary' : 'text-muted hover:text-primary'
  }`;
  const [first, back] = ROWS.find((row) => row.orders.includes(value))!.orders;
  const up = value === first;

  const close = () => {
    setOpen(false);
    setKeyNav(false);
    // Focus that was in the menu goes back to the trigger
    if (menuRef.current?.contains(document.activeElement)) triggerRef.current?.focus();
  };

  // Opened from the keyboard, focus starts on the current order
  const openWithFocus = () => {
    flushSync(() => setOpen(true)); // the items must be visible to take focus
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      const wrap = menuRef.current?.parentElement;
      if (!wrap?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    const items = Array.from(menuRef.current!.querySelectorAll('button'));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    let to: number;
    if (e.key === 'ArrowDown') to = at + 1;
    else if (e.key === 'ArrowUp') to = at - 1;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = -1;
    else {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'Tab') close(); // Tab still moves focus on
      return;
    }
    e.preventDefault();
    setKeyNav(true);
    items[(to + items.length) % items.length].focus();
  };

  return (
    <div
      className="relative ml-auto flex h-8 items-center"
      // A press must not take focus, as on the scopes
      onMouseDown={(e) => e.preventDefault()}
      // Focus taken elsewhere (Cmd+K) closes it. A press that focuses nothing is left to the above
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <button
        type="button"
        aria-label="Reverse the order"
        onClick={() => {
          close();
          onChange(up ? back : first);
        }}
        className={`${half} w-6 justify-center`}
      >
        <svg
          aria-hidden
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={up ? 'M8 12.5v-9M4.5 7 8 3.5 11.5 7' : 'M8 3.5v9M4.5 9 8 12.5 11.5 9'} />
        </svg>
      </button>
      {/* -mr-1 and px-1: the hover tint runs past the name, which stays on the column's edge */}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sort pages: ${NAMES[value]}`}
        // Enter and Space click with no press count: focus then goes into the menu
        onClick={(e) => (open ? close() : e.detail === 0 ? openWithFocus() : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          setKeyNav(true);
          openWithFocus();
        }}
        className={`${half} -mr-1 px-1 text-compact`}
      >
        {/* w-12 holds the longest name */}
        <span className="w-12 whitespace-nowrap text-left">{NAMES[value]}</span>
      </button>
      {/* Stays mounted so that it can fade out; only the closed state has a transition */}
      <div
        ref={menuRef}
        role="menu"
        aria-label="Sort pages by"
        onKeyDown={onMenuKeyDown}
        onPointerMove={() => setKeyNav(false)}
        className={`absolute right-0 top-full z-30 mt-1 w-library-sort-menu cursor-default rounded-square bg-control p-1 shadow-bevel-raised ring-1 ring-edge ${
          open ? '' : 'pointer-events-none invisible opacity-0 transition-all duration-press'
        }`}
      >
        {ROWS.map(({ label, orders }) => {
          const on = orders.includes(value);
          return (
            <button
              key={label}
              type="button"
              role="menuitemradio"
              aria-checked={on}
              tabIndex={-1}
              onClick={() => {
                // The one already on keeps the way it runs
                if (!on) onChange(orders[0]);
                close();
              }}
              className={`flex h-8 w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-square px-2 text-left text-compact text-primary outline-none transition-colors hover:bg-control-hover ${
                keyNav ? 'focus:bg-control-hover' : ''
              } ${on ? 'font-active' : ''}`}
            >
              {label}
              <svg
                aria-hidden
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={on ? 'shrink-0' : 'invisible shrink-0'}
              >
                <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
              </svg>
            </button>
          );
        })}
      </div>
    </div>
  );
};
