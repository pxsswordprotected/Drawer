import React, { useEffect, useRef, useState } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import type { Highlight } from '@/shared/types';
import { formatPageForCopy } from '@/shared/exportHighlights';
import { useCopyFeedback } from '@/shared/useCopyFeedback';
import { MoreIcon } from '@/shared/MoreIcon';
import { CopyIcon } from '@/shared/CopyIcon';
import { PageTitle, type PageTitleHandle } from './PageTitle';
import styles from './HighlightsDrawer.module.css';

const MENU_HEIGHT = 80; // two rows plus padding
const MENU_GAP = 8;

interface PageOptionsProps {
  url: string;
  title: string; // What the header shows now (custom title, else the saved one)
  highlights: Highlight[]; // Every highlight saved on the page
  isCollapsed: boolean;
  actionsShown: boolean; // False in export mode: the margins hold the checkboxes
}

/** The scroll container the menu has to stay inside */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if (overflowY === 'auto' || overflowY === 'scroll') return p;
  }
  return null;
}

/**
 * A page group's title with its actions in the margins: Copy on the right (the page as markdown:
 * title, URL, every quote and its notes) and, on the left, a "…" menu with Rename and Delete.
 * Both reveal on header hover. The menu opens without a fade (it is used at once), flips above
 * the trigger near the bottom of the list, and takes keys itself: arrows move, Enter picks,
 * Escape closes only the menu and returns focus to the trigger.
 */
export const PageOptions: React.FC<PageOptionsProps> = ({
  url,
  title,
  highlights,
  isCollapsed,
  actionsShown,
}) => {
  const deletePageGroup = useDrawerStore((s) => s.deletePageGroup);
  const { copied, copy } = useCopyFeedback();
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const titleRef = useRef<PageTitleHandle>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggleMenu = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const trigger = triggerRef.current;
    const scroller = trigger && scrollParent(trigger);
    if (trigger && scroller) {
      const below =
        scroller.getBoundingClientRect().bottom - trigger.getBoundingClientRect().bottom;
      setUp(below < MENU_HEIGHT + MENU_GAP);
    }
    setOpen(true);
  };

  const items = () =>
    Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);

  // Focus moves into the menu on open; a press anywhere else in the drawer closes it
  useEffect(() => {
    const menu = menuRef.current;
    if (!open || !menu) return;
    items()[0]?.focus();
    const root: EventTarget = menu.getRootNode();
    const closeOutside = (e: Event) => {
      const path = e.composedPath();
      if (!path.includes(menu) && !path.includes(triggerRef.current as EventTarget)) setOpen(false);
    };
    root.addEventListener('pointerdown', closeOutside);
    return () => root.removeEventListener('pointerdown', closeOutside);
  }, [open]);

  const onMenuKeyDown = (e: React.KeyboardEvent) => {
    // Escape closes the drawer and arrows move its selection: while the menu is open it takes them
    e.stopPropagation();
    const buttons = items();
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();
    if (e.key === 'ArrowDown') focusAt(at + 1);
    else if (e.key === 'ArrowUp') focusAt(at - 1);
    else if (e.key === 'Home') focusAt(0);
    else if (e.key === 'End') focusAt(-1);
    else if (e.key === 'Escape') {
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
      return; // Tab still moves focus on
    } else return;
    e.preventDefault();
  };

  const itemClass =
    'block w-full cursor-pointer rounded px-2 py-2 text-left text-sm outline-none hover:bg-button-hover focus-visible:bg-button-hover';

  return (
    <>
      <PageTitle ref={titleRef} url={url} title={title} isCollapsed={isCollapsed} />
      {actionsShown && (
        <>
          <button
            ref={triggerRef}
            type="button"
            aria-label="Page options"
            aria-haspopup="menu"
            aria-expanded={open}
            data-open={open ? '' : undefined}
            className={styles.pageLeftAction}
            onClick={(e) => {
              e.stopPropagation(); // the header toggles its group on click
              toggleMenu();
            }}
          >
            <MoreIcon size={14} className="text-text-main" />
          </button>
          {open && (
            <div
              ref={menuRef}
              role="menu"
              data-page-menu
              aria-label="Page options"
              onKeyDown={onMenuKeyDown}
              onClick={(e) => e.stopPropagation()}
              style={up ? { top: -MENU_GAP, transform: 'translateY(-100%)' } : { top: 28 }}
              className="absolute -left-6 z-30 w-[120px] cursor-default rounded-lg bg-button p-1 shadow-bevel-raised ring-1 ring-edge"
            >
              <button
                type="button"
                role="menuitem"
                className={`${itemClass} text-text-main`}
                onClick={() => {
                  setOpen(false);
                  titleRef.current?.rename();
                }}
              >
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                className={`${itemClass} text-error`}
                onClick={() => deletePageGroup(url)}
              >
                Delete
              </button>
            </div>
          )}
          <button
            type="button"
            aria-label="Copy page title, link, quotes and notes"
            data-active={copied ? '' : undefined}
            className={styles.pageRightAction}
            onClick={(e) => {
              e.stopPropagation();
              void copy(formatPageForCopy(title, url, highlights));
            }}
          >
            <span className="relative block h-[14px] w-[14px]">
              <CopyIcon
                size={14}
                className={`absolute inset-0 text-text-main ${styles.swapIcon} ${copied ? styles.swapIconHidden : ''}`}
              />
              <CopyIcon
                size={14}
                done
                className={`absolute inset-0 text-success ${styles.swapIcon} ${copied ? '' : styles.swapIconHidden}`}
              />
            </span>
          </button>
        </>
      )}
    </>
  );
};
