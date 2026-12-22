import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import type { Highlight, PageTitles } from '@/shared/types';
import { NoteInput, NoteItem, newestFirst } from '@/components/Notes';
import { forgetQuote, paintQuote } from '@/content/pageHighlighter';
import { watchPageTitles } from '@/components/pagePreview';
import { PageRow, type SavedPage } from '@/components/ui/PageRow';
import { SearchRow } from '@/components/ui/SearchRow';
import { SCOPE_LABELS, indexPages, searchPages, type Filter } from './search';

// "1 May 2026", "20 Dec 2026", "3 Sept 2026": day, short month, year, whatever the browser's language
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Every page with highlights, most recently highlighted first */
function savedPages(highlights: Highlight[], pageTitles: PageTitles): SavedPage[] {
  const byUrl = new Map<string, SavedPage>();
  for (const highlight of highlights) {
    let page = byUrl.get(highlight.url);
    if (!page) {
      page = {
        url: highlight.url,
        title: '',
        domain: domainOf(highlight.url),
        highlights: [],
        lastSaved: 0,
      };
      byUrl.set(highlight.url, page);
    }
    page.highlights.push(highlight); // the store lists highlights oldest first
    page.lastSaved = highlight.timestamp;
    page.title ||= highlight.pageTitle;
  }
  for (const page of byUrl.values()) page.title = pageTitles[page.url] || page.title || page.url;
  return [...byUrl.values()].sort((a, b) => b.lastSaved - a.lastSaved);
}

export const LibraryApp: React.FC = () => {
  const allHighlights = useDrawerStore((s) => s.allHighlights);
  const pageTitles = useDrawerStore((s) => s.pageTitles);
  const isLoading = useDrawerStore((s) => s.isLoading);
  const pages = useMemo(() => savedPages(allHighlights, pageTitles), [allHighlights, pageTitles]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter | null>(null);
  const scope = filter?.scope ?? null;
  const index = useMemo(() => indexPages(pages), [pages]);
  const { results, counts, total } = useMemo(
    () => searchPages(index, query, scope),
    [index, query, scope]
  );
  const searching = query.trim() !== '';
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  // The chosen page if it is listed, else the first one that is (a search can hide the choice; it
  // comes back when the search is cleared)
  const selected = results.find((result) => result.page.url === selectedUrl) ?? results[0];
  const shownUrl = selected?.page.url;

  const highlightsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    highlightsRef.current?.scrollTo({ top: 0 });
  }, [shownUrl, query, scope]);
  // New results are read from the top
  useEffect(() => {
    navRef.current?.scrollTo({ top: 0 });
  }, [searching, query, scope]);

  // The selected row shows its whole title and the one before it folds back to two lines, so rows
  // change height. Where the clicked row sat is kept, and put back once the new heights are laid
  // out, so the row under the pointer doesn't slide away.
  const navRef = useRef<HTMLElement>(null);
  // Cmd/Ctrl held over a page shows its picture; a click then opens the page
  useEffect(() => watchPageTitles(navRef.current!, ':scope > button > span'), []);
  const clickedTop = useRef<number | null>(null);
  const selectPage = (url: string, row: HTMLElement) => {
    if (url === shownUrl) return;
    clickedTop.current = row.getBoundingClientRect().top;
    setSelectedUrl(url);
  };
  useLayoutEffect(() => {
    const row = navRef.current?.querySelector('[aria-current]');
    if (row && clickedTop.current !== null && navRef.current) {
      navRef.current.scrollTop += row.getBoundingClientRect().top - clickedTop.current;
    }
    clickedTop.current = null;
  }, [shownUrl]);

  return (
    <div className="h-screen px-12 pt-12 flex overflow-hidden">
      <aside className="w-library-list shrink-0 flex flex-col min-h-0">
        <SearchRow
          query={query}
          onQueryChange={setQuery}
          filter={filter}
          onFilterChange={setFilter}
          counts={counts}
        />
        <nav
          ref={navRef}
          aria-label="Saved pages"
          className="group/nav flex-1 min-h-0 overflow-y-auto scrollbar-hide pb-12"
        >
          {results.map(({ page, matches }) => (
            <PageRow
              key={page.url}
              page={page}
              selected={page.url === shownUrl}
              onSelect={(row) => selectPage(page.url, row)}
              // Under Pages the page itself is the match, so its row keeps the highlight count
              matches={searching && scope !== 'pages' ? matches : undefined}
            />
          ))}
          {!isLoading && pages.length === 0 && (
            <p className="text-body text-muted">No saved pages yet</p>
          )}
          {/* Never a dead end: point at the scopes that do match, or offer to start over */}
          {pages.length > 0 && results.length === 0 && (
            // kept off-scale: 20px, which with the 12px under the search line is 32px
            <div className="mt-[20px] text-body text-muted">
              <p className="break-words">
                {scope && total
                  ? `No matches in ${SCOPE_LABELS[scope]} for “${query.trim()}”.`
                  : `Nothing matches “${query.trim()}”.`}
              </p>
              {/* kept raw: one-off, the way out of an empty search */}
              <button
                type="button"
                // As on the scope line: the press must not take focus from the search box
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (!total) setQuery('');
                  setFilter(null);
                }}
                className="mt-2 text-primary underline underline-offset-4"
              >
                {total ? `Show all ${total}` : 'Clear search'}
              </button>
            </div>
          )}
        </nav>
      </aside>

      {/* The scroll box fills everything between the page list and the right margin; the column
          sits in the middle of it, up to 800px wide, and shrinks with the window. px-8 keeps it off
          the list and leaves room for the marks' paint, which reaches past the text; -mt-4 pt-4 does
          the same above. No bottom margin: the box runs to the window's bottom edge, and the last
          block's own padding clears it */}
      <main
        ref={highlightsRef}
        className="flex-1 min-w-0 -mt-4 px-8 pt-4 overflow-y-auto overflow-x-hidden scrollbar-hide"
      >
        <div className="mx-auto max-w-library-column">
          {selected?.highlights.map((highlight) => (
            <HighlightBlock key={highlight.id} highlight={highlight} />
          ))}
        </div>
      </main>
    </div>
  );
};

/** A highlight with its date and notes; every note can be edited in place, as in the drawer */
const HighlightBlock: React.FC<{ highlight: Highlight }> = ({ highlight }) => {
  const notes = useMemo(() => newestFirst(highlight.notes), [highlight.notes]);
  return (
    <article className="py-12 first:pt-0 border-b border-divider last:border-b-0">
      <HighlightQuote id={highlight.id} text={highlight.text} color={highlight.color} />
      <p className="mt-6 text-body text-muted">{dateFormat.format(highlight.timestamp)}</p>
      {/* The notes sit one step in from the quote and its date, 32px apart (a flex column, so a
          note's text field leaves no baseline gap below it). The add field stays on top and the
          list is newest-first, so a new note lands directly beneath it. */}
      <div className="mt-12 pl-6 flex flex-col gap-8">
        <NoteInput highlightId={highlight.id} hasNotes={notes.length > 0} textSize="text-body" />
        {notes.map((note) => (
          <NoteItem
            key={note.id}
            noteId={note.id}
            highlightId={highlight.id}
            text={note.text}
            textSize="text-body"
          />
        ))}
      </div>
    </article>
  );
};

/** The quote in its highlight colour, drawn with the same marks as on the page it came from */
const HighlightQuote: React.FC<{ id: string; text: string; color: string }> = ({
  id,
  text,
  color,
}) => {
  const ref = useRef<HTMLParagraphElement>(null);
  // The marks cut and wrap the text, so React does not own it: it is set and painted here
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.textContent = text;
    paintQuote(element, id, color);
    return () => {
      element.textContent = '';
      forgetQuote(id);
    };
  }, [id, text, color]);
  return <p ref={ref} className="text-quote text-primary whitespace-pre-line" />;
};
