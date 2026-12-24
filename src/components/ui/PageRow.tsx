import React, { useState } from 'react';
import { Folder } from 'lucide-react';
import { PageOptions } from '@/components/PageOptions';
import { previewTargets } from '@/components/pagePreview';
import styles from '@/components/HighlightsDrawer.module.css';
import { useDrawerStore } from '@/store/drawerStore';
import { RenameField } from './RenameField';
import { SelectionFill } from './SelectionFill';
import { isLinkModifier, openSavedPage } from '@/shared/openPage';
import type { PageRowDials } from '@/library/usePageRowDials';
import { isWebUrl } from '@/shared/pageUrl';
import type { Highlight } from '@/shared/types';

export interface SavedPage {
  url: string;
  title: string;
  domain: string;
  highlights: Highlight[]; // oldest first
  lastSaved: number; // newest highlight's time
}

export const PageRow: React.FC<{
  page: SavedPage;
  selected: boolean;
  onSelect: (row: HTMLElement) => void;
  /** While searching: how much on this page matched, shown instead of its highlight count */
  matches?: number;
  /** Of those, how many only in the unseen text around a highlight */
  nearby?: number;
  /** The tunable parts of the row's look */
  dials: PageRowDials;
  /** The name of the folder the page is in; none: it is in no folder, and nothing says so */
  folder?: string;
  /** The title was pressed and may be dragged: see dragPage.ts */
  onTitlePress?: (press: React.PointerEvent, row: HTMLElement, summary: string) => void;
}> = ({ page, selected, onSelect, matches, nearby = 0, dials, folder, onTitlePress }) => {
  const [renaming, setRenaming] = useState(false);
  const setPageTitle = useDrawerStore((s) => s.setPageTitle);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // After the domain: how many highlights, or while searching how many matched
  const summary =
    matches === undefined
      ? String(page.highlights.length)
      : !nearby
        ? count(matches, 'match', 'matches')
        : nearby === matches
          ? count(nearby, 'nearby match', 'nearby matches')
          : `${count(matches - nearby, 'match', 'matches')}, ${nearby} nearby`;
  const linkable = isWebUrl(page.url);
  return (
    // The button covers the whole row (after:inset-0); the domain link sits above it. Right-click
    // anywhere else on the row opens the page's menu
    <div
      ref={(row) => {
        if (row && linkable) previewTargets.set(row, page.url);
      }}
      data-linkable={linkable ? '' : undefined}
      data-page-header
      data-copy-group
      // The outline takes the two straight lines' place, so they go either way
      data-lines-hidden={
        (selected && (dials.hideLinesBesideSelected || dials.outlineSelected)) || undefined
      }
      // The first row's top space is the search line's reserved slot. The divider under each row is
      // etched: a dark cut with a lit lower lip
      className={`${styles.libraryRow} group/row relative py-[var(--row-pad)] first:pt-0 border-b border-etched shadow-etch-lip`}
      style={{ '--row-pad': `${dials.rowPadding}px` } as React.CSSProperties}
    >
      {selected && <SelectionFill dials={dials} place="page" />}
      {renaming ? (
        <RenameField
          title={page.title}
          size="title"
          active={false}
          onDone={(next) => {
            setRenaming(false);
            if (next !== null) void setPageTitle(page.url, next);
          }}
        />
      ) : (
        // kept raw: one-off, the row's own press target
        <button
          type="button"
          onClick={(e) => {
            // Cmd/Ctrl-click opens the page instead of selecting it
            if (linkable && isLinkModifier(e)) void openSavedPage(page.url);
            else onSelect(e.currentTarget);
          }}
          aria-current={selected || undefined}
          className="block w-full text-left after:absolute after:inset-0"
          // Only the title is a handle: the rest of the row just selects
          onPointerDown={(e) => {
            if (!onTitlePress || e.button !== 0 || e.pointerType === 'touch') return;
            if (isLinkModifier(e) || e.ctrlKey) return;
            const title = e.currentTarget.firstElementChild!.getBoundingClientRect();
            if (e.clientY > title.bottom || e.clientY < title.top) return;
            onTitlePress(e, e.currentTarget.parentElement!, summary);
          }}
        >
          <span
            data-page-title
            data-hit="title"
            title={selected ? undefined : page.title}
            className={`select-none text-title transition-colors duration-fast ${
              linkable
                ? 'group-data-[link-mod]/nav:group-hover/row:underline group-data-[link-mod]/nav:group-hover/row:underline-offset-4'
                : ''
            } ${
              selected
                ? 'block text-primary'
                : 'line-clamp-2 text-muted group-hover/row:text-primary'
            }`}
          >
            {page.title}
          </span>
        </button>
      )}
      <span
        className={`mt-2 flex items-center gap-2 text-body ${selected ? 'text-primary' : 'text-muted'}`}
      >
        <span className="flex min-w-0">
          {linkable ? (
            // Switches to the tab already showing the page, else opens it in a new tab. Shift/Alt
            // clicks keep the browser's own behaviour (new window, download).
            <a
              href={page.url}
              target="_blank"
              rel="noopener noreferrer"
              data-hit="domain"
              aria-label={`Open ${page.title}`}
              onClick={(e) => {
                if (e.button !== 0 || e.shiftKey || e.altKey) return;
                e.preventDefault();
                void openSavedPage(page.url);
              }}
              className="relative truncate underline-offset-4 hover:underline"
            >
              {page.domain}
            </a>
          ) : (
            <span data-hit="domain" className="truncate">
              {page.domain}
            </span>
          )}
          <span className="shrink-0 whitespace-pre"> / {summary}</span>
          {matches === undefined && <span className="sr-only"> highlights</span>}
        </span>
        {/* The folder the page is in, if any. kept off-scale: a long name is cut at 144px */}
        {folder && (
          <span className="flex h-6 max-w-[144px] shrink-0 items-center gap-1 rounded-tight px-2 text-caption ring-1 ring-inset ring-edge">
            <Folder size={12} strokeWidth={1.5} aria-hidden className="shrink-0" />
            <span className="sr-only">Folder: </span>
            <span className="truncate" data-hit="folder">
              {folder}
            </span>
          </span>
        )}
      </span>
      <PageOptions
        url={page.url}
        title={page.title}
        highlights={page.highlights}
        menuEnabled
        onRename={() => setRenaming(true)}
      />
    </div>
  );
};
