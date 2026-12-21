import React, { useEffect, useRef, useState } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import type { Highlight } from '@/shared/types';
import { copyMarkdown, formatPageForCopy } from '@/shared/exportHighlights';
import {
  blinkMarks,
  cancelMarkDeleteSweep,
  removeMarksAfterSweep,
  startMarkDeleteSweep,
} from '@/content/pageHighlighter';
import { scrollParent } from '@/shared/scrollParent';
import { duration, ease } from '@/design/tokens';
import { PageTitle, type PageTitleHandle } from './PageTitle';
import { usePageHint } from './usePageHint';

const MENU_WIDTH = 120;
const MENU_HEIGHT = 116; // three rows plus padding
const MENU_GAP = 8; // least distance kept from the list's edges
const CURSOR_GAP = 2; // keeps the pointer off the first item it opens next to
const HOLD_DELETE_MS = 2000; // how long Delete is held to remove the page; its marks sweep away in step
// Picking Copy confirms like a Mac menu item: the item takes a solid highlight, which goes off and
// back on once, then the menu fades away. The label never changes, so nothing has to be read to
// know it worked. The page's rows in the list and its highlights on the page flash in step.
const FADE_MS = 150;
const BLINK_STEP_MS = 65; // one step of the blink: lit, off, lit
const ITEM_LIT_PCT = 10; // % of white the picked menu item shows while lit
const MARKS_WHITE_PCT = 35; // % of white each highlight on the page is mixed with
// (the wash over the page's rows in the list is in HighlightsDrawer.module.css, [data-copy-blink])

interface PageOptionsProps {
  url: string;
  title: string; // What the header shows now (custom title, else the saved one)
  highlights: Highlight[]; // Every highlight saved on the page
  isCollapsed: boolean;
  menuEnabled: boolean; // False in export mode: right-click is left to the browser
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * A page group's title, and the page's menu: right-clicking anywhere on the header opens
 * Copy (the page as markdown: title, URL, every quote and its notes), Rename and Delete at the
 * cursor. The menu opens without a fade (it is used at once), stays inside the list (flipping
 * above the cursor near the bottom), and takes keys itself: arrows move, Enter picks, Escape
 * closes only the menu. Right-clicking a title being renamed keeps the browser's own menu.
 *
 * Delete is hold-to-confirm: pressing it fills the item red from left to right over
 * HOLD_DELETE_MS while this page's highlights shrink away in step with it (when the page is
 * open); releasing early reverses both. Enter or Space held does the same from the keyboard.
 */
export const PageOptions: React.FC<PageOptionsProps> = ({
  url,
  title,
  highlights,
  isCollapsed,
  menuEnabled,
}) => {
  const deletePageGroup = useDrawerStore((s) => s.deletePageGroup);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pos !== null;
  const [copyPhase, setCopyPhase] = useState<'idle' | 'lit' | 'off' | 'relit' | 'leaving'>('idle');
  const titleRef = useRef<PageTitleHandle>(null);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const copyTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hint = usePageHint(anchorRef, menuEnabled && !open);

  // Focus lands on the first item when the menu opens, but it only shows (as a hover shade) once the
  // keys are used inside the menu: the browser's own :focus-visible also fires after any earlier key
  // press on the page, which shaded Copy as if hovered after a plain right-click
  const [keyNav, setKeyNav] = useState(false);
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idsRef = useRef<string[]>([]);
  idsRef.current = highlights.map((h) => h.id);

  const startHold = () => {
    if (holdTimer.current) return;
    const ids = idsRef.current;
    setHolding(true);
    startMarkDeleteSweep(ids, HOLD_DELETE_MS);
    holdTimer.current = setTimeout(() => {
      holdTimer.current = null;
      removeMarksAfterSweep(ids);
      void deletePageGroup(url);
    }, HOLD_DELETE_MS);
  };

  // Releasing early, leaving the item, closing the menu or unmounting: everything reverses
  const stopHold = () => {
    if (!holdTimer.current) return; // idle, or the delete already went through
    clearTimeout(holdTimer.current);
    holdTimer.current = null;
    setHolding(false);
    cancelMarkDeleteSweep(idsRef.current);
  };

  const closeMenu = (restoreFocus = false) => {
    setPos(null);
    if (restoreFocus) returnFocusRef.current?.focus(); // keeps the drawer's own keys (Escape) working
  };

  useEffect(() => {
    if (!open) {
      stopHold();
      setCopyPhase('idle');
      setKeyNav(false);
    }
  }, [open]);
  useEffect(
    () => () => {
      stopHold();
      copyTimers.current.forEach(clearTimeout);
    },
    []
  );

  // Right-clicking the header (the element this sits in) opens the menu at the cursor
  const menuEnabledRef = useRef(menuEnabled);
  menuEnabledRef.current = menuEnabled;
  useEffect(() => {
    const header = anchorRef.current?.closest<HTMLElement>('[data-page-header]');
    if (!header) return;
    const onContextMenu = (e: MouseEvent) => {
      if (!menuEnabledRef.current) return;
      if ((e.target as HTMLElement).closest('textarea, input')) return; // renaming: native menu
      e.preventDefault();
      e.stopPropagation();
      const scroller = scrollParent(header);
      const bounds = (scroller ?? header).getBoundingClientRect();
      const origin = header.getBoundingClientRect();
      const left = clamp(
        e.clientX + CURSOR_GAP,
        bounds.left + MENU_GAP,
        bounds.right - MENU_WIDTH - MENU_GAP
      );
      const below = e.clientY + CURSOR_GAP;
      const top =
        below + MENU_HEIGHT + MENU_GAP > bounds.bottom
          ? e.clientY - CURSOR_GAP - MENU_HEIGHT
          : below;
      returnFocusRef.current = (header.getRootNode() as Document | ShadowRoot)
        .activeElement as HTMLElement | null;
      setPos({
        left: left - origin.left,
        top: Math.max(top, bounds.top + MENU_GAP) - origin.top,
      });
    };
    header.addEventListener('contextmenu', onContextMenu);
    return () => header.removeEventListener('contextmenu', onContextMenu);
  }, []);

  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);

  // Focus moves into the menu on open; a press anywhere outside it closes it
  useEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    items()[0]?.focus();
    const root: EventTarget = menu.getRootNode();
    const closeOutside = (e: Event) => {
      if (!e.composedPath().includes(menu)) closeMenu();
    };
    root.addEventListener('pointerdown', closeOutside);
    return () => root.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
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
    else if (e.key === 'Escape') closeMenu(true);
    else if (e.key === 'Tab') {
      closeMenu();
      return; // Tab still moves focus on
    } else return;
    e.preventDefault();
  };

  const copyPage = async () => {
    if (copyPhase !== 'idle') return;
    try {
      await copyMarkdown(formatPageForCopy(title, url, highlights));
    } catch {
      closeMenu(true); // no clipboard access on this page
      return;
    }
    const stepMs = BLINK_STEP_MS;
    setCopyPhase('lit');
    copyTimers.current = [
      setTimeout(() => setCopyPhase('off'), stepMs),
      setTimeout(() => setCopyPhase('relit'), stepMs * 2),
      setTimeout(() => setCopyPhase('leaving'), stepMs * 3),
      setTimeout(() => closeMenu(true), stepMs * 3 + FADE_MS),
    ];
    blinkMarks(idsRef.current, MARKS_WHITE_PCT, stepMs);
    // The whole page group: its title block and every highlight row are siblings inside this wrapper
    const group =
      anchorRef.current?.closest<HTMLElement>('[data-page-header]')?.parentElement?.parentElement;
    if (group) {
      group.removeAttribute('data-copy-blink');
      void group.offsetWidth; // restart the animation if it is already running
      group.setAttribute('data-copy-blink', '');
      copyTimers.current.push(
        setTimeout(() => group.removeAttribute('data-copy-blink'), stepMs * 3 + FADE_MS)
      );
    }
  };

  const itemClass = `block w-full cursor-pointer rounded-control px-2 py-2 text-left text-compact outline-none hover:bg-control-hover ${keyNav ? 'focus:bg-control-hover' : ''}`;

  return (
    <>
      <PageTitle ref={titleRef} url={url} title={title} isCollapsed={isCollapsed} />
      <span ref={anchorRef} hidden />
      {hint}
      {open && (
        <div
          ref={menuRef}
          role="menu"
          data-page-menu
          aria-label="Page options"
          onKeyDown={onMenuKeyDown}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            left: pos.left,
            top: pos.top,
            width: MENU_WIDTH,
            ...(copyPhase === 'leaving' && {
              opacity: 0,
              pointerEvents: 'none',
              transition: `opacity ${FADE_MS}ms ${ease['out-expo']}`,
            }),
          }}
          className="absolute z-30 cursor-default rounded-panel bg-control p-1 shadow-bevel-raised ring-1 ring-edge"
        >
          <button
            type="button"
            role="menuitem"
            className={`${itemClass} text-primary ${copyPhase === 'off' ? '!bg-transparent' : ''}`}
            style={
              copyPhase === 'lit' || copyPhase === 'relit' || copyPhase === 'leaving'
                ? // kept: text.primary at a runtime strength, matched to the marks' blink
                  { backgroundColor: `rgb(245 245 245 / ${ITEM_LIT_PCT}%)` }
                : undefined
            }
            onClick={() => void copyPage()}
          >
            Copy
          </button>
          <button
            type="button"
            role="menuitem"
            className={`${itemClass} text-primary`}
            onClick={() => {
              closeMenu();
              titleRef.current?.rename();
            }}
          >
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            // kept: scale-[97%] is the press feedback amount, not a spacing value
            className={`${itemClass} relative select-none overflow-hidden text-danger transition-transform duration-press ${holding ? 'scale-[97%]' : 'scale-100'}`}
            onPointerDown={(e) => {
              if (e.button === 0) startHold();
            }}
            onPointerUp={stopHold}
            onPointerLeave={stopHold}
            onPointerCancel={stopHold}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) startHold();
            }}
            onKeyUp={stopHold}
            onBlur={stopHold}
          >
            <span>Delete</span>
            {/* The fill carries its own light label, clipped with it: red text would vanish on red */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-danger px-2 py-2 text-compact text-primary"
              style={{
                clipPath: holding ? 'inset(0px 0% 0px 0px)' : 'inset(0px 100% 0px 0px)',
                transitionProperty: 'clip-path',
                transitionDuration: `${holding ? HOLD_DELETE_MS : duration['hold-release']}ms`,
                transitionTimingFunction: holding ? ease.linear : ease.overshoot,
              }}
            >
              Delete
            </span>
          </button>
        </div>
      )}
    </>
  );
};
