import React, { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { ease } from '@/design/tokens';
import { scrollParent } from '@/shared/scrollParent';

const MENU_WIDTH = 120;
const MENU_GAP = 8; // least distance kept from the list's edges
const CURSOR_GAP = 2; // keeps the pointer off the first item it opens next to

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

interface Options {
  /** Selector of the row, around the anchor, that a right-click opens the menu on */
  row: string;
  /** The menu's height: its rows plus padding */
  height: number;
  enabled?: boolean; // false: right-click is left to the browser
}

/**
 * A row's right-click menu. It opens at the cursor without a fade (it is used at once), stays inside
 * the list (flipping above the cursor near the bottom), and takes keys itself: arrows move, Enter
 * picks, Escape closes only the menu; so does scrolling the list, which would carry it away.
 * Right-clicking a link, or a field, keeps the browser's own menu. `anchor` is any element inside
 * the row; draw the menu there too, with `ContextMenu`.
 */
export function useContextMenu(
  anchor: RefObject<HTMLElement>,
  { row, height, enabled = true }: Options
) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pos !== null;
  // Focus lands on the first item when the menu opens, but it only shows (as a hover shade) once the
  // keys are used inside the menu: the browser's own :focus-visible also fires after any earlier key
  // press on the page, which shaded the first item as if hovered after a plain right-click
  const [keyNav, setKeyNav] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const close = (restoreFocus = false) => {
    setPos(null);
    setKeyNav(false);
    // keeps the drawer's own keys (Escape) working
    if (restoreFocus) returnFocusRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const element = anchor.current?.closest<HTMLElement>(row);
    if (!element) return;
    const onContextMenu = (e: MouseEvent) => {
      if (!enabledRef.current) return;
      if ((e.target as HTMLElement).closest('textarea, input, a')) return; // native menu
      e.preventDefault();
      e.stopPropagation();
      const list = scrollParent(element);
      const bounds = (list ?? element).getBoundingClientRect();
      const origin = element.getBoundingClientRect();
      // A folder name pinned over the list's top covers a menu that flips up to there
      const pinned = element.matches('[data-folder-label]')
        ? 0
        : (list?.querySelector<HTMLElement>('[data-folder-label]')?.offsetHeight ?? 0);
      const left = clamp(
        e.clientX + CURSOR_GAP,
        bounds.left + MENU_GAP,
        bounds.right - MENU_WIDTH - MENU_GAP
      );
      const below = e.clientY + CURSOR_GAP;
      const top =
        below + height + MENU_GAP > bounds.bottom ? e.clientY - CURSOR_GAP - height : below;
      returnFocusRef.current = (element.getRootNode() as Document | ShadowRoot)
        .activeElement as HTMLElement | null;
      setPos({
        left: left - origin.left,
        top: Math.max(top, bounds.top + pinned + MENU_GAP) - origin.top,
      });
    };
    element.addEventListener('contextmenu', onContextMenu);
    return () => element.removeEventListener('contextmenu', onContextMenu);
  }, [anchor, row, height]);

  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);

  // Focus moves into the menu on open; a press anywhere outside it, or scrolling its list, closes it
  useEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    items()[0]?.focus({ preventScroll: true });
    const list = anchor.current && scrollParent(anchor.current);
    const closeOnScroll = () => close(menu.matches(':focus-within'));
    list?.addEventListener('scroll', closeOnScroll, { passive: true });
    const root: EventTarget = menu.getRootNode();
    const closeOutside = (e: Event) => {
      if (!e.composedPath().includes(menu)) close();
    };
    root.addEventListener('pointerdown', closeOutside);
    return () => {
      root.removeEventListener('pointerdown', closeOutside);
      list?.removeEventListener('scroll', closeOnScroll);
    };
  }, [open, anchor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // Escape closes the drawer and arrows move its selection: while the menu is open it takes them
    e.stopPropagation();
    setKeyNav(true);
    const buttons = items();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    if (e.key === 'ArrowDown') focusAt(at + 1);
    else if (e.key === 'ArrowUp') focusAt(at - 1);
    else if (e.key === 'Home') focusAt(0);
    else if (e.key === 'End') focusAt(-1);
    else if (e.key === 'Escape') close(true);
    else if (e.key === 'Tab') {
      close();
      return; // Tab still moves focus on
    } else return;
    e.preventDefault();
  };

  return { pos, open, keyNav, menuRef, close, onKeyDown };
}

interface ContextMenuProps {
  menu: ReturnType<typeof useContextMenu>;
  label: string;
  /** Set as the menu is on its way out: it fades over this many ms */
  fadeMs?: number;
  children: ReactNode;
}

export function ContextMenu({ menu, label, fadeMs, children }: ContextMenuProps) {
  if (!menu.pos) return null;
  return (
    <div
      ref={menu.menuRef}
      role="menu"
      data-context-menu
      aria-label={label}
      onKeyDown={menu.onKeyDown}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: menu.pos.left,
        top: menu.pos.top,
        width: MENU_WIDTH,
        ...(fadeMs !== undefined && {
          opacity: 0,
          pointerEvents: 'none',
          transition: `opacity ${fadeMs}ms ${ease['out-expo']}`,
        }),
      }}
      className="absolute z-30 cursor-default rounded-square bg-control p-1 shadow-bevel-raised ring-1 ring-edge"
    >
      {children}
    </div>
  );
}
