import React, { useState } from 'react';
import { PageOptions } from '@/components/PageOptions';
import { previewTargets } from '@/components/pagePreview';
import styles from '@/components/HighlightsDrawer.module.css';
import { useDrawerStore } from '@/store/drawerStore';
import { RenameField } from './RenameField';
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
}> = ({ page, selected, onSelect, matches, nearby = 0, dials }) => {
  const [renaming, setRenaming] = useState(false);
  const setPageTitle = useDrawerStore((s) => s.setPageTitle);
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const summary =
    matches === undefined
      ? count(page.highlights.length, 'highlight', 'highlights')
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
      {/* The selected row's tint, as a Mac list marks its selection. It runs past the text on each
          side (12px above the first row, which has no space of its own there) and lies behind the
          whole list: the list's parent is its stacking context */}
      {selected && (
        <span
          aria-hidden
          // Outlined, it reaches 1px up and down, to where the lines above and below the row run
          className={`absolute -z-10 group-first/row:-top-3 ${
            dials.outlineSelected
              ? '-inset-y-px border border-etched shadow-etch-outline'
              : 'inset-y-0'
          }`}
          // kept: live values while the row is being tuned (usePageRowDials)
          style={{
            left: -dials.sideReach,
            right: -dials.sideReach,
            borderRadius: dials.corners,
            background: dials.tint,
          }}
        />
      )}
      {renaming ? (
        <RenameField
          title={page.title}
          size="title"
          active={selected}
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
        >
          <span
            data-page-title
            data-hit="title"
            title={selected ? undefined : page.title}
            className={`text-title transition-colors duration-fast ${
              linkable
                ? 'group-data-[link-mod]/nav:group-hover/row:underline group-data-[link-mod]/nav:group-hover/row:underline-offset-4'
                : ''
            } ${
              selected
                ? 'block font-active text-primary'
                : 'line-clamp-2 text-muted group-hover/row:text-primary'
            }`}
          >
            {page.title}
          </span>
        </button>
      )}
      <span className={`block mt-2 text-body ${selected ? 'text-primary' : 'text-muted'}`}>
        {summary} ·{' '}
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
            className="relative underline-offset-4 hover:underline"
          >
            {page.domain}
          </a>
        ) : (
          <span data-hit="domain">{page.domain}</span>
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
