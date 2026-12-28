import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SortOrder } from '@/library/search';

/** `menu`: how the order reads in the list; `short`: on the trigger, where room is tight */
const SORTS: Record<SortOrder, { menu: string; short: string }> = {
  recent: { menu: 'Recent', short: 'Recent' },
  oldest: { menu: 'Oldest', short: 'Oldest' },
  most: { menu: 'Most highlights', short: 'Most' },
  title: { menu: 'Title (A–Z)', short: 'A–Z' },
};
const ORDERS: SortOrder[] = ['recent', 'oldest', 'most', 'title'];

/**
 * The page list's order: a quiet trigger naming it, and a menu under it, flush right. The pointer
 * over the trigger opens it, and it goes once the pointer leaves the two. It opens without a fade
 * and leaves at `press`. The mouse never moves focus, so typing in the search box carries on. The
 * trigger is lit while the order is not the usual one.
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
      className="relative ml-auto flex"
      // Touch has no hover: a tap opens it through the click below
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') setOpen(true);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') close();
      }}
      // A press must not take focus, as on the scopes
      onMouseDown={(e) => e.preventDefault()}
      // Focus taken elsewhere (Cmd+K) closes it. A press that focuses nothing is left to the above
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      {/* kept off-scale: the press area runs 6px past the text on each side */}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sort pages: ${SORTS[value].menu}`}
        // Enter and Space click with no press count. A pointer's click leaves it open: hovering
        // has usually opened it already
        onClick={(e) => (e.detail === 0 ? openWithFocus() : setOpen(true))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          setKeyNav(true);
          openWithFocus();
        }}
        className={`relative flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-square text-compact outline-none transition-colors after:absolute after:inset-y-0 after:-inset-x-[6px] focus-visible:ring-1 focus-visible:ring-divider ${
          lit ? 'text-primary' : 'text-muted hover:text-primary'
        }`}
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
          <path d="M5.5 3.5v9M3 6l2.5-2.5L8 6M10.5 12.5v-9M8 10l2.5 2.5L13 10" />
        </svg>
        {SORTS[value].short}
      </button>
      {/* Stays mounted so that it can fade out; only the closed state has a transition */}
      <div
        ref={menuRef}
        role="menu"
        aria-label="Sort pages by"
        onKeyDown={onMenuKeyDown}
        onPointerMove={() => setKeyNav(false)}
        // The ::before fills the gap under the trigger, so crossing it is not leaving
        className={`absolute right-0 top-full z-30 mt-1 w-library-sort-menu cursor-default rounded-square bg-control p-1 shadow-bevel-raised ring-1 ring-edge before:absolute before:inset-x-0 before:bottom-full before:h-1 ${
          open ? '' : 'pointer-events-none invisible opacity-0 transition-all duration-press'
        }`}
      >
        {ORDERS.map((order) => (
          <button
            key={order}
            type="button"
            role="menuitemradio"
            aria-checked={order === value}
            tabIndex={-1}
            onClick={() => {
              onChange(order);
              close();
            }}
            className={`flex h-8 w-full cursor-pointer items-center justify-between gap-2 whitespace-nowrap rounded-square px-2 text-left text-compact text-primary outline-none transition-colors hover:bg-control-hover ${
              keyNav ? 'focus:bg-control-hover' : ''
            } ${order === value ? 'font-active' : ''}`}
          >
            {SORTS[order].menu}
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
              className={order === value ? 'shrink-0' : 'invisible shrink-0'}
            >
              <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
};
