import React from 'react';
import { previewTargets } from '@/components/pagePreview';
import { isLinkModifier, openSavedPage } from '@/shared/openPage';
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
}> = ({ page, selected, onSelect, matches, nearby = 0 }) => {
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
    // The button covers the whole row (after:inset-0); the domain link sits above it
    <div
      ref={(row) => {
        if (row && linkable) previewTargets.set(row, page.url);
      }}
      data-linkable={linkable ? '' : undefined}
      // The first row's top space is the search line's reserved slot
      className="group/row relative py-6 first:pt-0 border-b border-divider"
    >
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
    </div>
  );
};
