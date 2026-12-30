import React, {
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import type { Highlight, PageTitles } from '@/shared/types';
import { ADD_NOTE, DashedNote, NoteInput, NoteItem, newestFirst } from '@/components/Notes';
import { forgetQuote, paintQuote } from '@/content/pageHighlighter';
import { watchPageTitles } from '@/components/pagePreview';
import { PageRow, type SavedPage } from '@/components/ui/PageRow';
import { ScrollMark } from '@/components/ui/ScrollMark';
import { SearchRow } from '@/components/ui/SearchRow';
import { SortMenu } from '@/components/ui/SortMenu';
import { TextAction } from '@/components/ui/TextAction';
import {
  SCOPE_LABELS,
  browseSuggestions,
  buildIndex,
  searchPages,
  sortResults,
  type ColorName,
  type Scope,
  type SortOrder,
} from './search';
import { markHits } from './searchMarks';
import { usePageRowDials } from './usePageRowDials';
import { ALL_PAGES, UNFILED, FolderNav } from './FolderNav';
import { NEW_FOLDER, startPageDrag } from './dragPage';
import { SidebarToggle } from './SidebarToggle';
import { useReadingSpacing, type ReadingSpacing } from './useReadingDials';
import { size } from '@/design/tokens';

/** "2026 / 12 / 21", in local time */
const formatDate = (timestamp: number) => {
  const date = new Date(timestamp);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join(' / ');
};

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

const ROWS_PER_DRAW = 50;
// What is beside the highlights with the sidebar away: the 48px gutter, the list, the 48px margin
const AWAY_BESIDE = 48 + size['library-list'] + 48;
const FOLDERS_KEY = 'drawer:library-folders'; // 'closed' while the sidebar is put away
const SORT_KEY = 'drawer:library-sort'; // the order pages are browsed in

export const LibraryApp: React.FC = () => {
  const allHighlights = useDrawerStore((s) => s.allHighlights);
  const pageTitles = useDrawerStore((s) => s.pageTitles);
  const folders = useDrawerStore((s) => s.folders);
  const siteFolders = useDrawerStore((s) => s.siteFolders);
  const isLoading = useDrawerStore((s) => s.isLoading);
  const pages = useMemo(() => savedPages(allHighlights, pageTitles), [allHighlights, pageTitles]);
  const setSiteFolder = useDrawerStore((s) => s.setSiteFolder);
  const [foldersOpen, setFoldersOpen] = useState(
    () => localStorage.getItem(FOLDERS_KEY) !== 'closed'
  );
  const toggleFolders = () => {
    localStorage.setItem(FOLDERS_KEY, foldersOpen ? 'closed' : 'open');
    setFoldersOpen(!foldersOpen);
  };
  const names = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);
  const [chosenView, setView] = useState(ALL_PAGES);
  // The page dropped on New folder, until the folder is named
  const [filing, setFiling] = useState<string | null>(null);
  // A deleted folder's view falls back to everything
  const view =
    chosenView === ALL_PAGES || chosenView === UNFILED || names.has(chosenView)
      ? chosenView
      : ALL_PAGES;
  const viewName = view === ALL_PAGES ? undefined : view === UNFILED ? 'Unfiled' : names.get(view);
  const { inView, folderCounts } = useMemo(() => {
    const folderCounts = new Map<string, number>([[ALL_PAGES, pages.length]]);
    const inView: SavedPage[] = [];
    for (const page of pages) {
      const folder = siteFolders[page.url];
      const at = names.has(folder) ? folder : UNFILED;
      folderCounts.set(at, (folderCounts.get(at) ?? 0) + 1);
      if (view === ALL_PAGES || view === at) inView.push(page);
    }
    return { inView, folderCounts };
  }, [pages, siteFolders, names, view]);
  const [typed, setTyped] = useState('');
  // The box shows each keystroke at once; the results follow in a render typing can interrupt
  const query = useDeferredValue(typed);
  const [scope, setScope] = useState<Scope | null>(null);
  const [colors, setColors] = useState<ColorName[]>([]);
  const rowDials = usePageRowDials();
  const spacing = useReadingSpacing();
  // Times and colors the reader has turned off for this search
  const [cuesOff, setCuesOff] = useState<ReadonlySet<string>>(new Set());
  const searching = query.trim() !== '' || colors.length > 0;
  if (!searching && cuesOff.size) setCuesOff(new Set());
  const [browseSort, setBrowseSort] = useState<SortOrder>(
    () => (localStorage.getItem(SORT_KEY) as SortOrder | null) ?? 'recent'
  );
  // Every search starts at Recent; another order picked for it lasts as long as the search
  const [searchSort, setSearchSort] = useState<SortOrder | null>(null);
  if (!searching && searchSort) setSearchSort(null);
  const sort = searching ? (searchSort ?? 'recent') : browseSort;
  const index = useMemo(
    () => buildIndex(inView, (url) => names.get(siteFolders[url])),
    [inView, names, siteFolders]
  );
  const {
    tier,
    results: matched,
    counts,
    total,
    partial,
    cues,
    hits,
  } = useMemo(
    () => searchPages(index, query, scope, cuesOff, colors),
    [index, query, scope, cuesOff, colors]
  );
  const results = useMemo(() => sortResults(matched, sort), [matched, sort]);
  const suggestions = useMemo(
    () => (results.length === 0 ? browseSuggestions(index) : []),
    [results, index]
  );
  const toggleCue = (key: string) => {
    const next = new Set(cuesOff);
    if (!next.delete(key)) next.add(key);
    setCuesOff(next);
  };
  const [selectedUrl, setSelectedUrl] = useState<string | null>(null);
  // The chosen page if it is listed, else the first one that is (a search can hide the choice; it
  // comes back when the search is cleared)
  const selected = results.find((result) => result.page.url === selectedUrl) ?? results[0];
  const shownUrl = selected?.page.url;
  const changeSort = (order: SortOrder) => {
    // Reordering keeps the page being read, even if it was only selected by coming first
    setSelectedUrl(shownUrl ?? null);
    if (searching) setSearchSort(order);
    else {
      localStorage.setItem(SORT_KEY, order);
      setBrowseSort(order);
    }
  };

  // A long list is drawn a screenful or several at a time: more as the end comes near. Any change
  // to the search starts over, and the selected row is always among those drawn.
  const listKey = `${view}\n${query}\n${scope}\n${colors}\n${[...cuesOff]}\n${sort}`;
  const [drawn, setDrawn] = useState({ key: '', rows: ROWS_PER_DRAW });
  const rows = drawn.key === listKey ? drawn.rows : ROWS_PER_DRAW;
  const listed = results.slice(0, selected ? Math.max(rows, results.indexOf(selected) + 1) : rows);
  const drawMore = () => {
    const nav = navRef.current!;
    const left = nav.scrollHeight - nav.scrollTop - nav.clientHeight;
    if (left < nav.clientHeight && listed.length < results.length) {
      setDrawn({ key: listKey, rows: listed.length + ROWS_PER_DRAW });
    }
  };

  // Mark the matched words where they count for the scope: titles and domains always
  const rootRef = useRef<HTMLDivElement>(null);
  // The sidebar's first row lines up with the top of the scope bar, which moves down when the
  // search's chips wrap
  const searchRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [sidebarTop, setSidebarTop] = useState(0);
  useLayoutEffect(() => {
    const search = searchRef.current!;
    const measure = () =>
      setSidebarTop(
        barRef.current!.getBoundingClientRect().top - search.getBoundingClientRect().top
      );
    const resized = new ResizeObserver(measure);
    resized.observe(search);
    measure();
    return () => resized.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!hits.words.length) return;
    const kinds = new Set(['title', 'domain', 'folder']);
    if (scope === null || scope === 'highlights') kinds.add('quote');
    if (scope === null || scope === 'notes') kinds.add('note');
    return markHits(rootRef.current!, hits, kinds);
  }, [hits, scope]);

  const highlightsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    highlightsRef.current?.scrollTo({ top: 0 });
  }, [shownUrl, query, scope, colors, cuesOff]);
  // New results, or a new order, are read from the top
  useEffect(() => {
    navRef.current?.scrollTo({ top: 0 });
  }, [view, searching, query, scope, colors, cuesOff, sort]);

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

  // Docked beside the list, or peeking over the page from the button
  const folderNav = (
    <FolderNav
      folders={folders}
      counts={folderCounts}
      view={view}
      onView={setView}
      dials={rowDials}
      filing={filing}
      onFiled={() => setFiling(null)}
    />
  );

  // The highlights sit in their space as they do with the sidebar away: docking it takes width
  // from them, down to a readable least, and leaves their margins be. 100% is the column's space;
  // what lies past the widest column when the sidebar is away is the margin to keep
  const margins = `max(0px, 100vw - ${AWAY_BESIDE + 2 * spacing.sidePadding + size['library-column']}px)`;
  const columnWidth = `max(min(100%, ${size['library-column-min']}px), calc(100% - ${margins}))`;

  return (
    // The docked sidebar sits at the window's edge: 8px in, so that its icons, 8px into their
    // rows, line up with the toggle's. Without it the list keeps its 48px gutter, for the toggle
    <div
      ref={rootRef}
      className={`h-screen ${foldersOpen ? 'pl-2' : 'pl-12'} pr-12 pt-12 flex overflow-hidden`}
    >
      <SidebarToggle docked={foldersOpen} onToggle={toggleFolders} rowsAt={barRef}>
        {folderNav}
      </SidebarToggle>
      {/* Two columns, the sidebar (when docked) and the list; the search heads the list's column,
          and the sidebar's first row is level with the scope bar under the search box */}
      <div className="grid min-h-0 shrink-0 grid-cols-[auto_auto] grid-rows-[auto_minmax(0,1fr)]">
        <div ref={searchRef} className="col-start-2 w-library-list">
          <SearchRow
            barRef={barRef}
            query={typed}
            onQueryChange={setTyped}
            scope={scope}
            onScopeChange={setScope}
            colors={colors}
            onColorsChange={setColors}
            counts={counts}
            within={viewName}
            sortMenu={<SortMenu value={sort} onChange={changeSort} />}
          />
        </div>
        {foldersOpen && (
          <div
            className="col-start-1 row-span-2 row-start-1 mr-12 flex min-h-0"
            style={{ paddingTop: sidebarTop }} // kept: measured
          >
            {folderNav}
          </div>
        )}
        {/* isolate: what the selected row's tint lies behind */}
        <aside className="relative isolate col-start-2 row-start-2 w-library-list flex flex-col min-h-0">
          <nav
            ref={navRef}
            aria-label="Saved pages"
            onScroll={drawMore}
            // The negative margins and matching padding move nothing: they give a row's tint, rename
            // ring and copy wash room inside the scroll box, which would otherwise cut them off
            className="group/nav -mx-2 -mt-3 flex-1 min-h-0 overflow-y-auto scrollbar-hide px-2 pt-3 pb-12"
          >
            {/* What the search did beyond the words as typed: said quietly, above what it found */}
            {(cues.length > 0 || tier === 'close' || partial) && (
              <div className="text-body text-muted">
                {tier === 'close' && <p>Showing close matches</p>}
                {partial && (
                  <p className="break-words">
                    Matched {partial.matched} of {partial.of} words
                    {partial.missing.length > 0 &&
                      ` — not found: ${partial.missing.map((word) => `“${word}”`).join(', ')}`}
                  </p>
                )}
                {cues.length > 0 && (
                  <div className="flex flex-wrap gap-x-3">
                    <span>Also matching</span>
                    {cues.map((cue) => (
                      <TextAction key={cue.key} pressed={cue.on} onClick={() => toggleCue(cue.key)}>
                        {cue.label}
                      </TextAction>
                    ))}
                  </div>
                )}
              </div>
            )}
            {listed.map(({ page, matches, nearby }) => (
              <PageRow
                key={page.url}
                page={page}
                selected={page.url === shownUrl}
                dials={rowDials}
                folder={names.get(siteFolders[page.url])}
                onSelect={(row) => selectPage(page.url, row)}
                onTitlePress={(press, row, summary) =>
                  startPageDrag(
                    press,
                    row,
                    {
                      title: page.title,
                      summary: `${page.domain} / ${summary}`,
                      folderId: names.has(siteFolders[page.url]) ? siteFolders[page.url] : null,
                    },
                    (folderId) => {
                      if (folderId === NEW_FOLDER) setFiling(page.url);
                      else void setSiteFolder(page.url, folderId);
                    }
                  )
                }
                // Under Pages the page itself is the match, so its row keeps the highlight count
                matches={searching && scope !== 'pages' ? matches : undefined}
                nearby={nearby}
              />
            ))}
            {!isLoading && pages.length === 0 && (
              <p className="text-body text-muted">No saved pages yet</p>
            )}
            {pages.length > 0 && inView.length === 0 && !searching && (
              <p className="mt-3 text-body text-muted">
                {view === UNFILED ? 'Every page is in a folder.' : `No pages in ${viewName} yet.`}
              </p>
            )}
            {/* Never a dead end: point at the scope that does match, or at ways into the library */}
            {pages.length > 0 && results.length === 0 && (searching || inView.length > 0) && (
              // 12px, which with the 20px under the scopes is 32px
              <div className="mt-3 flex flex-col items-start gap-2 text-body text-muted">
                <p className="break-words">
                  {scope && total
                    ? `No matches in ${SCOPE_LABELS[scope]} for “${query.trim()}”.`
                    : !query.trim()
                      ? `No ${colors.join(' or ')} highlights.`
                      : colors.length
                        ? `Nothing matches “${query.trim()}” in ${colors.join(' or ')} highlights.`
                        : `Nothing matches “${query.trim()}”${viewName ? ` in ${viewName}` : ''}.`}
                </p>
                {viewName && (
                  <TextAction onClick={() => setView(ALL_PAGES)}>Search all pages</TextAction>
                )}
                {scope && total > 0 ? (
                  <TextAction onClick={() => setScope(null)}>Show all {total}</TextAction>
                ) : (
                  <>
                    {colors.length > 0 && query.trim() !== '' && (
                      <TextAction onClick={() => setColors([])}>Search every color</TextAction>
                    )}
                    {suggestions.map((suggestion) => (
                      <TextAction
                        key={suggestion.label}
                        onClick={() => {
                          setScope(null);
                          setColors(suggestion.color ? [suggestion.color] : []);
                          setTyped(suggestion.query ?? '');
                        }}
                      >
                        Browse {suggestion.label} ({suggestion.count})
                      </TextAction>
                    ))}
                    <TextAction
                      onClick={() => {
                        setScope(null);
                        setColors([]);
                        setTyped('');
                      }}
                    >
                      Clear search
                    </TextAction>
                  </>
                )}
              </div>
            )}
          </nav>
          <ScrollMark
            scroller={navRef}
            drawn={listed.length}
            total={results.length}
            onReach={(upTo) => {
              if (upTo > listed.length) setDrawn({ key: listKey, rows: upTo + ROWS_PER_DRAW });
            }}
          />
        </aside>
      </div>

      {/* The scroll box fills everything between the page list and the right margin; the column
          sits in the middle of it, up to 800px wide, and shrinks with the window. px-8 keeps it off
          the list and leaves room for the marks' paint, which reaches past the text; -mt-4 pt-4 does
          the same above. No bottom margin: the box runs to the window's bottom edge, and the last
          block's own padding clears it */}
      {/* kept: the column's spacing is being tuned (useReadingSpacing), here and in the blocks */}
      <main
        ref={highlightsRef}
        className="flex-1 min-w-0 -mt-4 pt-4 overflow-y-auto overflow-x-hidden scrollbar-hide"
        style={{ paddingInline: spacing.sidePadding }}
      >
        <div className="mx-auto" style={{ width: columnWidth, paddingTop: spacing.topSpace }}>
          {selected?.highlights.map((highlight) => (
            <HighlightBlock key={highlight.id} highlight={highlight} spacing={spacing} />
          ))}
        </div>
      </main>
    </div>
  );
};

/** A highlight with its date and notes; every note can be edited in place, as in the drawer */
const HighlightBlock: React.FC<{ highlight: Highlight; spacing: ReadingSpacing }> = ({
  highlight,
  spacing,
}) => {
  const notes = useMemo(() => newestFirst(highlight.notes), [highlight.notes]);
  return (
    <article
      className="py-[var(--block)] first:pt-0 border-b border-etched shadow-etch-lip last:border-b-0 last:shadow-none"
      style={{ '--block': `${spacing.betweenHighlights}px` } as React.CSSProperties}
    >
      <HighlightQuote id={highlight.id} text={highlight.text} color={highlight.color} />
      <p className="text-body text-muted" style={{ marginTop: spacing.quoteToDate }}>
        {formatDate(highlight.timestamp)}
      </p>
      {/* The notes sit a step in from the quote and its date (a flex column, so a note's text field
          leaves no baseline gap below it). The add field stays on top and the list is
          newest-first, so a new note lands directly beneath it. */}
      <div
        className="flex flex-col"
        style={{
          marginTop: spacing.dateToNotes,
          paddingLeft: spacing.noteIndent,
          gap: spacing.betweenNotes,
        }}
      >
        <NoteInput
          highlightId={highlight.id}
          hasNotes={notes.length > 0}
          textSize="text-body"
          placeholder={ADD_NOTE}
        />
        {notes.map((note) => (
          <DashedNote key={note.id} textSize="text-body" gap={spacing.dashGap}>
            <NoteItem
              noteId={note.id}
              highlightId={highlight.id}
              text={note.text}
              textSize="text-body"
              mirrored
            />
          </DashedNote>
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
  return <p ref={ref} data-hit="quote" className="text-quote text-primary whitespace-pre-line" />;
};
