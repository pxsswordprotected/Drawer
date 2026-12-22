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
import { HoldButton } from './ui/HoldButton';
import { MenuItem } from './ui/MenuItem';
import { usePageHint } from './usePageHint';

const MENU_WIDTH = 120;
const MENU_HEIGHT = 116; // three rows plus padding
const MENU_GAP = 8; // least distance kept from the list's edges
const CURSOR_GAP = 2; // keeps the pointer off the first item it opens next to
const HOLD_DELETE_MS = 2000; // how long Delete is held to remove the page; its marks sweep away in step
const HELD_TITLE_SCALE = 0.7; // how small the page's title has drawn in by then
const HELD_TITLE_OPACITY = 0.4; // under reduced motion it fades this far instead
// Picking Copy confirms like a Mac menu item: the item takes a solid highlight, which goes off and
// back on once, then the menu fades away. The label never changes, so nothing has to be read to
// know it worked. The page's rows in the list and its highlights on the page flash in step.
const FADE_MS = 150;
const BLINK_STEP_MS = 65; // one step of the blink: lit, off, lit
const ITEM_LIT_PCT = 10; // % of white the picked menu item shows while lit
const MARKS_LIT_STRENGTH = 1.8; // how many times stronger each highlight's paint is while lit
// (the wash over the page's rows in the list is in HighlightsDrawer.module.css, [data-copy-blink])

interface PageOptionsProps {
  url: string;
  title: string; // What the header shows now (custom title, else the saved one)
  highlights: Highlight[]; // Every highlight saved on the page
  menuEnabled: boolean; // False in export mode: right-click is left to the browser
  hint?: boolean; // Resting the pointer on the header says that right-click has options
  onRename: () => void; // Rename was picked: the parent turns its title into a RenameField
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * The page's title (in the header `anchor` sits in) draws in toward the middle of its own text
 * while Delete is held, and springs back if it is let go: a transform, so nothing around it moves.
 * `motion` holds the animation under way.
 */
function animateTitle(
  anchor: Element | null,
  motion: React.MutableRefObject<Animation | null>,
  held: boolean
) {
  const title = anchor
    ?.closest('[data-page-header]')
    ?.querySelector<HTMLElement>('[data-page-title]');
  if (!title) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const property = still ? 'opacity' : 'transform';
  const from = getComputedStyle(title)[property]; // where a motion cut short has it
  motion.current?.cancel();
  if (held) {
    // Measured with no motion applied: the title's box is wider than a short title's text
    const range = document.createRange();
    range.selectNodeContents(title);
    const text = range.getBoundingClientRect();
    const middle = text.left + text.width / 2 - title.getBoundingClientRect().left;
    title.style.transformOrigin = `${middle}px 50%`;
  }
  const drawnIn = still ? HELD_TITLE_OPACITY : `scale(${HELD_TITLE_SCALE})`;
  const atRest = still ? 1 : 'none';
  motion.current = title.animate([{ [property]: from }, { [property]: held ? drawnIn : atRest }], {
    duration: held ? HOLD_DELETE_MS : duration['hold-release'],
    easing: held ? 'linear' : ease.overshoot,
    fill: held ? 'forwards' : 'none', // held: it stays drawn in until the page is gone
  });
}

/**
 * A page's menu, shared by the drawer and the library: right-clicking anywhere on the header it sits
 * in (the nearest `[data-page-header]`) opens Copy (the page as markdown: title, URL, every quote
 * and its notes), Rename and Delete at the cursor. The menu opens without a fade (it is used at
 * once), stays inside the list (flipping above the cursor near the bottom), and takes keys itself:
 * arrows move, Enter picks, Escape closes only the menu. Right-clicking a link, or a title being
 * renamed, keeps the browser's own menu. Copy also washes the nearest `[data-copy-group]`.
 *
 * Delete is hold-to-confirm: pressing it fills the item red from left to right over
 * HOLD_DELETE_MS while this page's highlights shrink away (when the page is open) and its title
 * (the header's `[data-page-title]`) draws in on itself, both in step with it; releasing early
 * reverses all of it. Enter or Space held does the same from the keyboard.
 */
export const PageOptions: React.FC<PageOptionsProps> = ({
  url,
  title,
  highlights,
  menuEnabled,
  hint: hinted = false,
  onRename,
}) => {
  const deletePageGroup = useDrawerStore((s) => s.deletePageGroup);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const open = pos !== null;
  const [copyPhase, setCopyPhase] = useState<'idle' | 'lit' | 'off' | 'relit' | 'leaving'>('idle');
  const anchorRef = useRef<HTMLSpanElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const copyTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const hint = usePageHint(anchorRef, hinted && menuEnabled && !open);

  // Focus lands on the first item when the menu opens, but it only shows (as a hover shade) once the
  // keys are used inside the menu: the browser's own :focus-visible also fires after any earlier key
  // press on the page, which shaded Copy as if hovered after a plain right-click
  const [keyNav, setKeyNav] = useState(false);
  const [holding, setHolding] = useState(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idsRef = useRef<string[]>([]);
  idsRef.current = highlights.map((h) => h.id);
  const titleMotion = useRef<Animation | null>(null);

  const startHold = () => {
    if (holdTimer.current) return;
    const ids = idsRef.current;
    setHolding(true);
    animateTitle(anchorRef.current, titleMotion, true);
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
    animateTitle(anchorRef.current, titleMotion, false);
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
      if ((e.target as HTMLElement).closest('textarea, input, a')) return; // native menu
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
    blinkMarks(idsRef.current, MARKS_LIT_STRENGTH, stepMs);
    // The drawer's whole page group; the library's row
    const group = anchorRef.current?.closest<HTMLElement>('[data-copy-group]');
    if (group) {
      group.removeAttribute('data-copy-blink');
      void group.offsetWidth; // restart the animation if it is already running
      group.setAttribute('data-copy-blink', '');
      copyTimers.current.push(
        setTimeout(() => group.removeAttribute('data-copy-blink'), stepMs * 3 + FADE_MS)
      );
    }
  };

  return (
    <>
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
          <MenuItem
            keyNav={keyNav}
            flash={copyPhase === 'off' ? 'off' : copyPhase === 'idle' ? undefined : 'on'}
            litPct={ITEM_LIT_PCT}
            onClick={() => void copyPage()}
          >
            Copy
          </MenuItem>
          <MenuItem
            keyNav={keyNav}
            onClick={() => {
              closeMenu();
              onRename();
            }}
          >
            Rename
          </MenuItem>
          <HoldButton
            variant="menuitem"
            label="Delete"
            keyNav={keyNav}
            holding={holding}
            holdMs={HOLD_DELETE_MS}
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
          />
        </div>
      )}
    </>
  );
};
