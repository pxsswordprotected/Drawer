import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import { useShallow } from 'zustand/react/shallow';
import { Highlight, ExportScope } from '@/shared/types';
import type { PageMatch, Scope } from '@/library/search';
import { DRAWER_CONFIG, staggerDelayMs } from '@/shared/constants';
import { Button, ButtonDone } from './ui/Button';
import { GutterCheckbox } from './ui/GutterCheckbox';
import { Panel } from './ui/Panel';
import { ToggleRow } from './ui/ToggleRow';
import styles from './HighlightsDrawer.module.css';
import { setDrawerElement, setDrawerLayout } from '@/shared/drawerDom';
import { HighlightItemExpandable } from './HighlightItemExpandable';
import { DrawerToolbar } from './DrawerToolbar';
import { generateMarkdown, downloadMarkdown, copyMarkdown } from '@/shared/exportHighlights';
import { DrawerSettings } from './DrawerSettings';
import { PageTitle } from './PageTitle';
import { NewFolderRow } from './NewFolderRow';
import { SearchRow } from './ui/SearchRow';
import { SearchEmpty, SearchNotices } from './SearchStatus';
import { useDrawerSearch } from './useDrawerSearch';
import { markHits, hasHit } from '@/library/searchMarks';
import { NEW_FOLDER, startPageDrag } from '@/shared/dragPage';
import { duration, ease } from '@/design/tokens';
import { flushSync } from 'react-dom';
import { FolderSectionLabel } from './FolderSectionLabel';
import { domainOf, isWebUrl, pageUrl } from '@/shared/pageUrl';
import { isLinkModifier, openSavedPage } from '@/shared/openPage';
import { previewTargets, watchPageTitles } from './pagePreview';

const EDGE_MARGIN = DRAWER_CONFIG.EDGE_MARGIN;

// A folder's name label sticks to the top of the list: 16 top padding + 20 line + 4 bottom (see .folderLabel)
const FOLDER_LABEL_HEIGHT = 40;
const UNFILED_LABEL = 'Unfiled';
/**
 * The folders have just closed up: each label slides from where it was, so it shows which way the
 * list went. None travels further than the drawer is tall. Fades only under reduced motion.
 */
function slideLabels(before: Map<HTMLElement, number>) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const [label, top] of before) {
    const far = DRAWER_CONFIG.HEIGHT;
    const by = Math.max(-far, Math.min(far, top - label.getBoundingClientRect().top));
    if (!by) continue;
    label.animate(still ? [{ opacity: 0 }, {}] : [{ transform: `translateY(${by}px)` }, {}], {
      duration: duration.fast,
      easing: ease['out-expo'],
    });
  }
}

/**
 * The list has just jumped by `by` to bring an opened folder to the top: slide it the same way so
 * the move is seen. A long jump travels no further than the drawer is tall, so it is as quick as a
 * short one. No motion under reduced motion.
 */
function slideList(content: HTMLElement, by: number) {
  if (!by || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = Math.max(-DRAWER_CONFIG.HEIGHT, Math.min(DRAWER_CONFIG.HEIGHT, by));
  content.animate([{ transform: `translateY(${from}px)` }, {}], {
    duration: duration.base,
    easing: ease['out-expo'],
  });
}

// Key of a section in collapsedSections: pages in no folder share one
const UNFILED_KEY = 'no-folder';
const sectionKeyOf = (folderId: string | null) => folderId ?? UNFILED_KEY;

// ─── Page grouping types ───
interface PageGroup {
  url: string;
  pageTitle: string;
  highlights: Highlight[];
  isCurrentPage: boolean;
  mostRecentTimestamp: number;
  folderId: string | null; // null: in no folder
}

const NO_COUNTS = { highlights: 0, notes: 0, pages: 0 };
const stayPut = () => {}; // a result that is opened stays where it was clicked
const RESULT_ROWS = 20; // highlights drawn before the list is scrolled, and added each time it nears the end

/** Under a result's title, as on the library page: the site, how much matched, and the folder */
const ResultMeta: React.FC<{
  url: string;
  found: PageMatch;
  count: number;
  folder?: string;
  linkable: boolean;
  scope: Scope | null;
  searching: boolean;
}> = ({ url, found, count, folder, linkable, scope, searching }) => {
  const matched = searching && scope !== 'pages';
  const { matches, nearby } = found;
  const times = (n: number) => `${n} ${n === 1 ? 'match' : 'matches'}`;
  const summary = !matched
    ? String(count)
    : !nearby
      ? times(matches)
      : nearby === matches
        ? `${nearby} nearby`
        : `${times(matches - nearby)}, ${nearby} nearby`;
  return (
    <p className="mt-1 flex items-center gap-1 text-caption text-muted">
      {linkable ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          data-hit="domain"
          onClick={(e) => {
            e.stopPropagation();
            if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            void openSavedPage(url);
          }}
          className="truncate underline-offset-2 transition-colors hover:text-primary hover:underline"
        >
          {domainOf(url)}
        </a>
      ) : (
        <span data-hit="domain" className="truncate">
          {domainOf(url)}
        </span>
      )}
      <span className="shrink-0">/ {summary}</span>
      {folder && (
        <span data-hit="folder" className="ml-2 truncate">
          {folder}
        </span>
      )}
    </p>
  );
};

// memo: no props, so parent re-renders (e.g. every host-page mouseup) never reach it
export const HighlightsDrawer = React.memo(function HighlightsDrawer() {
  // useShallow: re-render only when these fields change, not on unrelated store
  // updates (defaultColor, logoResetCount)
  const {
    isOpen,
    allHighlights,
    isLoading,
    logoPosition,
    closeDrawer,
    drawerTrigger,
    loadAllHighlights,
    selectedHighlightId,
    lastAddedHighlightId,
    clearLastAdded,
    expandedGroupUrl,
    toggleGroupExpanded,
    setExpandedGroupUrl,
    clearSelectedHighlight,
    selectHighlight,
    requestNoteFocus,
    pendingScrollHighlightId,
    clearPendingScrollHighlight,
    pageTitles,
    folders,
    siteFolders,
  } = useDrawerStore(
    useShallow((s) => ({
      isOpen: s.isOpen,
      allHighlights: s.allHighlights,
      isLoading: s.isLoading,
      logoPosition: s.logoPosition,
      closeDrawer: s.closeDrawer,
      drawerTrigger: s.drawerTrigger,
      loadAllHighlights: s.loadAllHighlights,
      selectedHighlightId: s.selectedHighlightId,
      lastAddedHighlightId: s.lastAddedHighlightId,
      clearLastAdded: s.clearLastAdded,
      expandedGroupUrl: s.expandedGroupUrl,
      toggleGroupExpanded: s.toggleGroupExpanded,
      setExpandedGroupUrl: s.setExpandedGroupUrl,
      clearSelectedHighlight: s.clearSelectedHighlight,
      selectHighlight: s.selectHighlight,
      requestNoteFocus: s.requestNoteFocus,
      pendingScrollHighlightId: s.pendingScrollHighlightId,
      clearPendingScrollHighlight: s.clearPendingScrollHighlight,
      pageTitles: s.pageTitles,
      folders: s.folders,
      siteFolders: s.siteFolders,
    }))
  );

  const currentUrl = typeof window !== 'undefined' ? pageUrl() : '';

  // ─── Grouping logic ───
  const pageGroups = useMemo<PageGroup[]>(() => {
    if (allHighlights.length === 0) return [];

    const folderIds = new Set(folders.map((f) => f.id));
    const groupMap = new Map<string, PageGroup>();
    for (const h of allHighlights) {
      let group = groupMap.get(h.url);
      if (!group) {
        const folderId = siteFolders[h.url];
        group = {
          url: h.url,
          pageTitle: pageTitles[h.url] || h.pageTitle,
          highlights: [],
          isCurrentPage: h.url === currentUrl,
          mostRecentTimestamp: 0,
          folderId: folderId && folderIds.has(folderId) ? folderId : null,
        };
        groupMap.set(h.url, group);
      }
      group.highlights.push(h);
      if (h.timestamp > group.mostRecentTimestamp) {
        group.mostRecentTimestamp = h.timestamp;
      }
    }

    const groups = Array.from(groupMap.values());

    // Folders first, by folder name (`folders` is already by name); pages in no folder last.
    // Within each, most recent highlight first.
    const folderRank = new Map(folders.map((f, i) => [f.id, i]));
    const rank = (g: PageGroup) => (g.folderId ? folderRank.get(g.folderId)! : folders.length);
    groups.sort((a, b) => rank(a) - rank(b) || b.mostRecentTimestamp - a.mostRecentTimestamp);

    return groups;
  }, [allHighlights, pageTitles, folders, siteFolders, currentUrl]);


  // Global highlight index map (headers excluded) for itemRefs and stagger
  const highlightGlobalIndices = useMemo(() => {
    const map = new Map<string, number>();
    let idx = 0;
    for (const group of pageGroups) {
      for (const h of group.highlights) {
        map.set(h.id, idx++);
      }
    }
    return { map, total: idx };
  }, [pageGroups]);

  // The page being dragged onto a folder, and the one dropped on New folder waiting for its name
  const [drag, setDrag] = useState<{ url: string; from: string | null } | null>(null);
  const [filing, setFiling] = useState<string | null>(null);
  const folded = drag !== null || filing !== null; // every folder closes up to be aimed at
  const scrollBeforeDrag = useRef<number | null>(null);
  const takesOut = !!drag?.from; // it is in a folder, so Unfiled is somewhere to put it

  const search = useDrawerSearch(allHighlights, pageTitles, folders, siteFolders);
  const { searching } = search;
  const contentRef = useRef<HTMLDivElement>(null); // the search box and what is under it
  const listScroll = useRef(0); // where the list was, for when a search ends
  const resultListRef = useRef<HTMLDivElement>(null);
  // Results are all open; a click on a title folds that one until the search changes
  const [foldedResults, setFoldedResults] = useState<ReadonlySet<string>>(new Set());
  const [drawnRows, setDrawnRows] = useState(RESULT_ROWS);
  const searchKey = `${search.query}\n${search.scope}\n${search.colors}\n${[...search.cuesOff]}`;
  const [drawnKey, setDrawnKey] = useState(searchKey);
  if (drawnKey !== searchKey) {
    setDrawnKey(searchKey);
    setDrawnRows(RESULT_ROWS);
    setFoldedResults(new Set());
  }
  const toggleResult = (url: string) =>
    setFoldedResults((prev) => {
      const next = new Set(prev);
      if (!next.delete(url)) next.add(url);
      return next;
    });
  // A broad search matches hundreds of highlights: they are drawn a few pages at a time
  const results = search.outcome?.results ?? [];
  let drawn = 0;
  for (let rows = 0; drawn < results.length && rows < drawnRows; drawn++) {
    rows += search.scope === 'pages' ? 1 : results[drawn].highlights.length;
  }
  const drawMore = () => {
    const list = scrollContainerRef.current!;
    const left = list.scrollHeight - list.scrollTop - list.clientHeight;
    if (left < list.clientHeight && drawn < results.length) setDrawnRows((n) => n + RESULT_ROWS);
  };
  // The search box scrolls with what is under it: one scroll box, so its place in the list is kept
  // here while results are showing
  const handleScroll = () => {
    if (searching) drawMore();
    else listScroll.current = scrollContainerRef.current!.scrollTop;
  };
  useLayoutEffect(() => {
    const box = scrollContainerRef.current;
    if (box) box.scrollTop = searching ? 0 : listScroll.current;
  }, [searching]);
  // New results are read from the top
  useLayoutEffect(() => {
    if (searching) scrollContainerRef.current?.scrollTo({ top: 0 });
  }, [searching, searchKey]);
  // The matched words one step heavier, as on the library page
  const hits = search.outcome?.hits;
  useLayoutEffect(() => {
    if (!searching || !hits?.words.length) return;
    const kinds = new Set(['title', 'domain', 'folder']);
    if (search.scope === null || search.scope === 'highlights') kinds.add('quote');
    if (search.scope === null || search.scope === 'notes') kinds.add('note');
    return markHits(resultListRef.current!, hits, kinds);
  }, [searching, hits, search.scope]);
  const notesMatched = (highlight: Highlight) =>
    (search.scope === null || search.scope === 'notes') &&
    highlight.notes.some((note) => hasHit(note.text, search.isHit));
  // Cmd/Ctrl held over a result's title shows the page, as over any title here
  useEffect(() => {
    if (isOpen && searching) return watchPageTitles(resultListRef.current!);
  }, [isOpen, searching]);
  // Anything that brings a highlight up in the list ends the search, so that the list is there
  const resetSearch = search.reset;
  useEffect(() => {
    if (pendingScrollHighlightId || lastAddedHighlightId) resetSearch();
  }, [pendingScrollHighlightId, lastAddedHighlightId, resetSearch]);

  // One section per folder, empty ones too, then the pages in none. Its name label sticks while they scroll
  const sections = useMemo(() => {
    const out: { folderId: string | null; name: string | null; groups: PageGroup[] }[] = folders.map(
      (f) => ({ folderId: f.id, name: f.name, groups: pageGroups.filter((g) => g.folderId === f.id) })
    );
    const unfiled = pageGroups.filter((g) => g.folderId === null);
    if (unfiled.length > 0 || takesOut) out.push({ folderId: null, name: null, groups: unfiled });
    return out;
  }, [pageGroups, folders, takesOut]);

  const groupByUrl = useMemo(() => new Map(pageGroups.map((g) => [g.url, g])), [pageGroups]);

  const drawerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const currentPageSectionRef = useRef<HTMLDivElement | null>(null);
  const exportSelectRef = useRef<HTMLDivElement>(null);
  const exportOptionsRef = useRef<HTMLDivElement>(null);
  const [exportBarHeight, setExportBarHeight] = useState<number | undefined>(undefined);
  const [drawerStyle, setDrawerStyle] = useState<React.CSSProperties>({});
  const [innerStyle, setInnerStyle] = useState<React.CSSProperties>({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isClosing, setIsClosing] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isStaggering, setIsStaggering] = useState(false);
  // Highlight whose notes expand without animation (drawer opened from its page mark)
  const [instantExpandId, setInstantExpandId] = useState<string | null>(null);
  const [exportMode, setExportMode] = useState(false);
  const [exportScreen, setExportScreen] = useState<'select' | 'options'>('select');
  const [exportSuccess, setExportSuccess] = useState<'copy' | 'download' | null>(null);
  const [exportExiting, setExportExiting] = useState(false);
  const [exportScope, setExportScope] = useState<ExportScope>('current');
  const [exportSelectedIds, setExportSelectedIds] = useState<Set<string>>(new Set());
  const [exportIncludeNotes, setExportIncludeNotes] = useState(false);
  const [exportIncludeTimestamps, setExportIncludeTimestamps] = useState(false);
  const [exportIncludePageTitles, setExportIncludePageTitles] = useState(false);
  const [settingsMode, setSettingsMode] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set()); // folder sections folded in the list
  const [openingSection, setOpeningSection] = useState<string | null>(null); // the one a click just opened
  const [bottomRoom, setBottomRoom] = useState(0); // lets an opened folder near the end reach the top
  const [exportEmptyMessage, setExportEmptyMessage] = useState(false);

  const currentPageHighlights = useMemo(
    () => allHighlights.filter((h) => h.url === currentUrl),
    [allHighlights, currentUrl]
  );

  // Export selection helpers
  const toggleExportHighlight = useCallback((id: string) => {
    setExportScope('selected');
    setExportSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleExportPage = useCallback((highlights: Highlight[]) => {
    setExportScope('selected');
    setExportSelectedIds((prev) => {
      const next = new Set(prev);
      const anySelected = highlights.some((h) => prev.has(h.id));
      for (const h of highlights) {
        if (anySelected) next.delete(h.id);
        else next.add(h.id);
      }
      return next;
    });
  }, []);

  const handleExportScopeChange = useCallback(
    (newScope: ExportScope) => {
      if (newScope === 'current') {
        setExportSelectedIds(new Set(currentPageHighlights.map((h) => h.id)));
      } else if (newScope === 'all') {
        setExportSelectedIds(new Set(allHighlights.map((h) => h.id)));
      }
      if (newScope === 'selected') {
        setExportSelectedIds(new Set());
      }
      setExportScope(newScope);
      setExportIncludePageTitles(newScope !== 'current');
    },
    [currentPageHighlights, allHighlights]
  );

  const cycleExportScope = useCallback(() => {
    const order: ExportScope[] = ['current', 'all', 'selected'];
    let nextIndex = (order.indexOf(exportScope) + 1) % order.length;
    // Skip 'current' if no highlights on this page
    if (order[nextIndex] === 'current' && currentPageHighlights.length === 0) {
      nextIndex = (nextIndex + 1) % order.length;
    }
    handleExportScopeChange(order[nextIndex]);
  }, [exportScope, handleExportScopeChange, currentPageHighlights]);

  const highlightsToExport = useMemo(
    () => allHighlights.filter((h) => exportSelectedIds.has(h.id)),
    [allHighlights, exportSelectedIds]
  );

  // Measure active export screen height for smooth container morph
  useLayoutEffect(() => {
    const activeRef = exportScreen === 'select' ? exportSelectRef : exportOptionsRef;
    if (activeRef.current) {
      setExportBarHeight(activeRef.current.scrollHeight);
    }
  }, [
    exportMode,
    exportScreen,
    exportIncludeNotes,
    exportIncludeTimestamps,
    exportIncludePageTitles,
  ]);

  const resetExportState = useCallback(() => {
    setExportMode(false);
    setExportScreen('select');
    setExportScope('current');
    setExportSelectedIds(new Set());
    setExportSuccess(null);
    setExportExiting(false);
    setExportIncludeNotes(true);
    setExportIncludeTimestamps(true);
    setExportIncludePageTitles(true);
    setExportBarHeight(undefined);
  }, []);

  // Leave export mode in place: only the export UI goes away (after its 200ms exit), so the
  // list keeps its scroll position and whichever pages are expanded or collapsed
  const exitExportMode = useCallback(() => {
    setExportExiting(true);
    setTimeout(() => resetExportState(), 200);
  }, [resetExportState]);

  const handleExportCopy = useCallback(async () => {
    const md = generateMarkdown(
      highlightsToExport,
      {
        includeNotes: exportIncludeNotes,
        includeTimestamps: exportIncludeTimestamps,
        includePageTitles: exportIncludePageTitles,
      },
      pageTitles
    );
    try {
      await copyMarkdown(md);
      setExportSuccess('copy');
      setTimeout(() => {
        setExportExiting(true);
        setTimeout(() => resetExportState(), 200);
      }, 1000);
    } catch {
      /* silently fail */
    }
  }, [
    highlightsToExport,
    pageTitles,
    exportIncludeNotes,
    exportIncludeTimestamps,
    exportIncludePageTitles,
    resetExportState,
  ]);

  const handleExportDownload = useCallback(() => {
    const md = generateMarkdown(
      highlightsToExport,
      {
        includeNotes: exportIncludeNotes,
        includeTimestamps: exportIncludeTimestamps,
        includePageTitles: exportIncludePageTitles,
      },
      pageTitles
    );
    downloadMarkdown(md);
    setExportSuccess('download');
    setTimeout(() => {
      setExportExiting(true);
      setTimeout(() => resetExportState(), 200);
    }, 1000);
  }, [
    highlightsToExport,
    pageTitles,
    exportIncludeNotes,
    exportIncludeTimestamps,
    exportIncludePageTitles,
    resetExportState,
  ]);

  const hasOpenedBefore = useRef(false);

  // Sync visibility and stagger with isOpen + trigger intent
  useEffect(() => {
    if (isOpen) {
      setIsVisible(true);
      setIsClosing(false);
      if (drawerTrigger === 'logo' && !hasOpenedBefore.current) setIsStaggering(true);
      hasOpenedBefore.current = true;
    } else {
      setIsClosing(true);
      setIsStaggering(false);
    }
  }, [isOpen, drawerTrigger]);

  const handleDrawerAnimationEnd = useCallback(
    (e: React.AnimationEvent) => {
      // isClosing comes from the last render and can be stale: a reopen click may already
      // have flipped the store back to open before this exit animation's end event fires.
      if (e.target === e.currentTarget && isClosing && !useDrawerStore.getState().isOpen) {
        setIsVisible(false);
        setIsClosing(false);
        setExportMode(false);
        setExportScreen('select');
        setExportScope('current');
        setExportSelectedIds(new Set());
        setExportIncludeNotes(true);
        setExportIncludeTimestamps(true);
        setExportIncludePageTitles(true);
        setExportBarHeight(undefined);
        setSettingsMode(false);
        resetSearch();
        setDrag(null);
        setFiling(null);
        setBottomRoom(0);
        // Deselect only now that the drawer is hidden, so nothing moves during the exit
        clearSelectedHighlight();
      }
    },
    [isClosing, clearSelectedHighlight, resetSearch]
  );

  const handleStaggerEnd = useCallback(() => {
    setIsStaggering(false);
  }, []);

  // ─── Unified scroll controller ───
  const scrollTo = useCallback(
    (el: HTMLElement, alignment: 'top' | 'center' = 'top', behavior: ScrollBehavior = 'smooth') => {
      const container = scrollContainerRef.current;
      if (!container || !el) return;

      const containerRect = container.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      // Rects include the open animation's scale; divide it out to get scroll-space pixels
      const scale = containerRect.height / container.offsetHeight || 1;
      const elTopInScroll = (elRect.top - containerRect.top) / scale + container.scrollTop;
      const target =
        alignment === 'center'
          ? elTopInScroll - container.clientHeight / 2 + elRect.height / scale / 2
          : elTopInScroll - 16 - (el.closest('[data-folder-section]') ? FOLDER_LABEL_HEIGHT : 0);

      container.scrollTo({ top: Math.max(0, target), behavior });
    },
    []
  );

  // Back to where the list was once the drag, and any naming after it, is done
  useLayoutEffect(() => {
    const list = scrollContainerRef.current;
    if (folded || !list || scrollBeforeDrag.current === null) return;
    list.scrollTop = scrollBeforeDrag.current;
    scrollBeforeDrag.current = null;
  }, [folded]);

  // A press on a page's title that travels is a drag, as on the library page
  const pressTitle = (e: React.PointerEvent<HTMLElement>, group: PageGroup) => {
    if (exportMode || e.button !== 0 || e.pointerType === 'touch') return;
    if (isLinkModifier(e) || e.ctrlKey) return;
    if ((e.target as Element).closest('[data-context-menu], textarea, input, button')) return;
    const token = { url: group.url, from: group.folderId };
    const count = group.highlights.length;
    startPageDrag(
      e,
      e.currentTarget,
      {
        title: group.pageTitle || group.url,
        summary: `${domainOf(group.url)} / ${count}`,
        folderId: group.folderId,
      },
      (folderId) => {
        if (folderId === NEW_FOLDER) setFiling(group.url);
        else void useDrawerStore.getState().setSiteFolder(group.url, folderId);
      },
      {
        host: drawerRef.current!.parentElement!,
        onStart: () => {
          const list = scrollContainerRef.current!;
          scrollBeforeDrag.current = list.scrollTop;
          const labels = list.querySelectorAll<HTMLElement>('[data-folder-label]');
          const before = new Map([...labels].map((l) => [l, l.getBoundingClientRect().top]));
          flushSync(() => {
            setIsStaggering(false);
            setOpeningSection(null);
            setDrag(token);
          });
          list.scrollTop = 0;
          slideLabels(before);
        },
        // Only its own drag: a new one may have begun during the blink
        onEnd: () => setDrag((now) => (now === token ? null : now)),
      }
    );
  };

  // The list dims round what is open, so only while that can be seen: not once its folder is folded
  const openGroup = pageGroups.find((g) => g.url === expandedGroupUrl);
  const openShown =
    !!openGroup &&
    !folded &&
    !(folders.length > 0 && collapsedSections.has(sectionKeyOf(openGroup.folderId)));
  const selectedShown = openShown && openGroup.highlights.some((h) => h.id === selectedHighlightId);

  // `opening`: the click unfolds it, so its rows enter and it goes to the top. Folding is instant
  const toggleSectionCollapsed = useCallback((key: string, opening: boolean) => {
    const list = scrollContainerRef.current!;
    const from = list.scrollTop;
    flushSync(() => {
      setIsStaggering(false); // ends the drawer's own, slower entrance
      setOpeningSection(opening ? key : null);
      setBottomRoom(0);
      setCollapsedSections((prev) => {
        const next = new Set(prev);
        if (!next.delete(key)) next.add(key);
        return next;
      });
    });
    if (!opening) return;
    const section = list.querySelector(`[data-section="${CSS.escape(key)}"]`)!;
    const top = section.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
    const short = list.clientHeight - (list.scrollHeight - top);
    if (short > 0) flushSync(() => setBottomRoom(short));
    list.scrollTop = top;
    slideList(contentRef.current!, list.scrollTop - from);
  }, []);

  // Whatever expands a page (opening from its mark, a new highlight) also
  // reopens the folder section holding it
  useEffect(() => {
    const group = pageGroups.find((g) => g.url === expandedGroupUrl);
    if (!group) return;
    const key = sectionKeyOf(group.folderId);
    setCollapsedSections((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, [expandedGroupUrl]);

  // Stable identity so memoized HighlightItemExpandable rows can skip re-renders
  const handleScrollToItem = useCallback(
    (idx: number) => {
      const el = itemRefs.current[idx];
      if (el) scrollTo(el);
    },
    [scrollTo]
  );

  // Calculate drawer position based on logo position
  useEffect(() => {
    if (!logoPosition) return;

    const drawerWidth = DRAWER_CONFIG.WIDTH;
    const drawerHeight = DRAWER_CONFIG.HEIGHT;
    const LOGO_SIZE = 40; // Logo width/height (should match DraggableLogo.tsx)
    const LOGO_RADIUS = LOGO_SIZE / 2; // Half the logo size (20px)
    const DESIRED_GAP = 10; // Actual spacing between logo and drawer
    const gap = LOGO_RADIUS + DESIRED_GAP; // 30px total - clears logo + adds spacing
    // Determine which side of the FAB the drawer opens on
    const spaceOnRight = window.innerWidth - logoPosition.x;
    const minSpaceNeeded = EDGE_MARGIN + drawerWidth + gap;
    const drawerSide = spaceOnRight >= minSpaceNeeded ? 'right' : 'left';

    // Calculate offset based on which side drawer is on
    const offset = drawerSide === 'right' ? gap : -drawerWidth - gap;

    // Store layout for DraggableLogo rAF writes
    setDrawerLayout({ width: drawerWidth, height: drawerHeight, offset });

    // Compute numeric x/y clamped to viewport
    const x = Math.max(
      EDGE_MARGIN,
      Math.min(logoPosition.x + offset, window.innerWidth - drawerWidth - EDGE_MARGIN)
    );
    const y = Math.max(
      EDGE_MARGIN,
      Math.min(logoPosition.y - drawerHeight / 2, window.innerHeight - drawerHeight - EDGE_MARGIN)
    );
    const originY = logoPosition.y - y; // FAB's Y offset within drawer's local space

    // Outer div: translate only (positioning)
    setDrawerStyle({
      translate: `${x}px ${y}px`,
    });

    // Inner div: transformOrigin for scale animation pivot
    setInnerStyle({
      transformOrigin:
        drawerSide === 'right' ? `${-gap}px ${originY}px` : `${drawerWidth + gap}px ${originY}px`,
    });
  }, [logoPosition]);

  // Load stored data (highlights, page titles, settings) eagerly on mount
  useEffect(() => {
    loadAllHighlights();
  }, []);

  // Changes from this tab and others arrive on their own; reloading on open covers any this
  // tab missed while it was in the background
  useEffect(() => {
    if (isOpen) {
      loadAllHighlights();
    }
  }, [isOpen]);

  // Auto-expand current page group when drawer opens
  useEffect(() => {
    if (isOpen && !isLoading) {
      const currentGroup = pageGroups.find((g) => g.isCurrentPage);
      if (currentGroup) setExpandedGroupUrl(currentGroup.url);
    }
  }, [isOpen, isLoading]);

  useEffect(() => {
    if (isOpen && !exportMode && !settingsMode && listRef.current) {
      return watchPageTitles(listRef.current);
    }
  }, [isOpen, exportMode, settingsMode]);

  // ESC key handler. Inside the drawer the keydown reaches its own root, where inner fields (a title
  // being renamed, the folder menu, notes) get to take the key first. Once focus is on the page, e.g.
  // after clicking it, nothing inside the drawer sees keys, so a window listener in the capture phase
  // takes Escape from the page: it runs before the page's own handlers and, while the drawer is open,
  // keeps them from also reacting to the same press.
  useEffect(() => {
    if (!isOpen) return;

    const dismiss = () => {
      // In export mode Escape leaves it (and does nothing while it is already leaving);
      // the drawer closes on the next press
      if (exportMode) {
        if (!exportExiting) exitExportMode();
        return;
      }
      closeDrawer();
    };

    // Shadow roots and documents are both EventTargets; type the handler as Event so one
    // listener signature fits either root.
    const handleEscape = (e: Event) => {
      if ((e as KeyboardEvent).key !== 'Escape') return;
      dismiss();
    };

    const handlePageEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return; // Escape cancels an IME composition
      const drawer = drawerRef.current;
      if (!drawer || e.composedPath().includes(drawer)) return; // from inside: handled by its root
      e.stopImmediatePropagation();
      e.preventDefault();
      dismiss();
    };

    const root: EventTarget = drawerRef.current?.getRootNode() ?? document;
    root.addEventListener('keydown', handleEscape);
    window.addEventListener('keydown', handlePageEscape, true);
    return () => {
      root.removeEventListener('keydown', handleEscape);
      window.removeEventListener('keydown', handlePageEscape, true);
    };
  }, [isOpen, closeDrawer, exportMode, exportExiting, exitExportMode]);

  // Initialize current index when drawer opens
  useEffect(() => {
    if (isOpen) {
      setCurrentIndex(0);
    }
  }, [isOpen]);

  // Focus inner div on open for keyboard navigation
  useEffect(() => {
    if (isOpen && isVisible && innerRef.current) {
      innerRef.current.focus();
    }
  }, [isOpen, isVisible]);

  // Clamp stale itemRefs when highlights change
  useEffect(() => {
    itemRefs.current = itemRefs.current.slice(0, highlightGlobalIndices.total);
  }, [highlightGlobalIndices.total]);

  // Keyboard navigation handler (cross-page navigation)
  const keyNavActive = useRef(false);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();

      keyNavActive.current = true;
      setCurrentIndex((prev) => {
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        return Math.max(0, Math.min(highlightGlobalIndices.total - 1, prev + dir));
      });
    },
    [highlightGlobalIndices.total]
  );

  // Programmatic scroll on keyboard navigation only
  useEffect(() => {
    if (!keyNavActive.current) return;
    keyNavActive.current = false;

    const el = itemRefs.current[currentIndex];
    if (!el) return;
    scrollTo(el, 'center');
  }, [currentIndex, scrollTo]);

  // Clamp currentIndex when list shrinks
  useEffect(() => {
    setCurrentIndex((prev) => Math.min(prev, Math.max(0, highlightGlobalIndices.total - 1)));
  }, [highlightGlobalIndices.total]);

  // Auto-focus newly added highlight
  useEffect(() => {
    if (!lastAddedHighlightId) return;

    const globalIndex = highlightGlobalIndices.map.get(lastAddedHighlightId);
    if (globalIndex === undefined) return;

    // Don't auto-scroll if user is expanded on a highlight — avoid interrupting their flow
    if (!selectedHighlightId) {
      // Ensure the group containing the new highlight is expanded
      const newHighlight = allHighlights.find((h) => h.id === lastAddedHighlightId);
      if (newHighlight && expandedGroupUrl !== newHighlight.url) {
        setExpandedGroupUrl(newHighlight.url);
      }
      selectHighlight(lastAddedHighlightId);
      setCurrentIndex(globalIndex);
      // Wait for React to mount refs after group expansion
      setTimeout(() => {
        const el = itemRefs.current[globalIndex];
        if (el) scrollTo(el, 'center');
      }, 0);
    }
    clearLastAdded();
  }, [
    lastAddedHighlightId,
    highlightGlobalIndices,
    clearLastAdded,
    selectedHighlightId,
    scrollTo,
    allHighlights,
    expandedGroupUrl,
    setExpandedGroupUrl,
  ]);

  // Exit settings when a mark is clicked on the page
  useEffect(() => {
    if (pendingScrollHighlightId && settingsMode) setSettingsMode(false);
  }, [pendingScrollHighlightId, settingsMode]);

  // Scroll to highlight when triggered from page mark click. If the drawer was hidden when
  // the mark was clicked, jump there before the first painted frame; if it was already
  // showing, animate the scroll.
  const lastPendingIdRef = useRef<string | null>(null);
  const pendingScrollInstantRef = useRef(false);

  // A mark click on a page inside a collapsed folder reopens that folder first: its rows are not
  // rendered while it is folded. This does not rely on the page's group changing, because the
  // clicked page is usually already the expanded one. The scroll effect below reruns once the
  // section is open (it depends on collapsedSections), when the rows exist to scroll to.
  useLayoutEffect(() => {
    if (!pendingScrollHighlightId) return;
    const url = allHighlights.find((h) => h.id === pendingScrollHighlightId)?.url;
    const group = pageGroups.find((g) => g.url === url);
    if (!group) return;
    const key = sectionKeyOf(group.folderId);
    setCollapsedSections((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, [pendingScrollHighlightId, allHighlights, pageGroups]);

  useLayoutEffect(() => {
    if (pendingScrollHighlightId !== lastPendingIdRef.current) {
      lastPendingIdRef.current = pendingScrollHighlightId;
      pendingScrollInstantRef.current = !isVisible;
    }
    // Not while the list is still put away for a search (a click on a mark is ending it)
    if (!pendingScrollHighlightId || isLoading || searching) return;

    const index = highlightGlobalIndices.map.get(pendingScrollHighlightId);

    // If the group just expanded, highlightGlobalIndices may not have
    // the index yet. Do NOT clear pending — let the next render retry.
    if (index === undefined) return;

    selectHighlight(pendingScrollHighlightId);
    const focusId = pendingScrollHighlightId;

    if (pendingScrollInstantRef.current) {
      // Expand its notes without animation so the jump is measured on the final layout
      setInstantExpandId(pendingScrollHighlightId);
      // Contents can't be measured until the render that makes the drawer visible
      if (!isVisible) return;
      const el = itemRefs.current[index];
      if (!el) return;
      scrollTo(el, 'top', 'instant');
      // Later expands animate again; the notes are already fully open, so nothing moves
      setInstantExpandId(null);
      clearPendingScrollHighlight();
      requestNoteFocus(focusId);
      return;
    }

    // Wait for React to mount refs and CSS to apply after group expansion
    const timeoutId = setTimeout(() => {
      const el = itemRefs.current[index];
      if (el) scrollTo(el);
      clearPendingScrollHighlight();
      requestNoteFocus(focusId);
    }, 50);

    return () => clearTimeout(timeoutId);
  }, [pendingScrollHighlightId, isLoading, highlightGlobalIndices, isVisible, scrollTo, collapsedSections, searching, selectHighlight, requestNoteFocus, clearPendingScrollHighlight]);

  // Put the current page's group at the list's top edge each time the drawer opens, instead of
  // keeping wherever the list was last scrolled. Runs before the first painted frame, and only
  // once that group is the expanded one so the measured offset is the final layout. Marks do
  // their own positioning above.
  const hasScrolledOnOpen = useRef(false);

  useLayoutEffect(() => {
    if (!isOpen) {
      hasScrolledOnOpen.current = false;
      return;
    }
    if (!isVisible || isLoading || hasScrolledOnOpen.current) return;
    if (drawerTrigger === 'mark') return;

    const currentGroup = pageGroups.find((g) => g.isCurrentPage);
    const sectionEl = currentPageSectionRef.current;
    if (!currentGroup || !sectionEl || expandedGroupUrl !== currentGroup.url) return;

    hasScrolledOnOpen.current = true;
    scrollTo(sectionEl, 'top', 'instant');
  }, [isOpen, isVisible, isLoading, pageGroups, expandedGroupUrl, drawerTrigger, scrollTo]);

  // Unregister drawer element and layout on unmount
  useEffect(() => {
    return () => {
      setDrawerElement(null);
      setDrawerLayout(null);
    };
  }, []);

  useEffect(() => {
    // If we just transitioned from having a selected highlight to NOT having one
    if (!selectedHighlightId && isOpen && innerRef.current) {
      innerRef.current.focus();
    }
  }, [selectedHighlightId, isOpen]);

  // Render-phase state update: instantly cancel stagger if a new item is added.
  // React will discard the current render and restart with isStaggering = false.
  if ((lastAddedHighlightId || searching) && isStaggering) {
    setIsStaggering(false);
  }

  // One page: its title and, open, its highlights. `found` makes it a search result
                      let hiddenHighlightsBefore = 0;
                      const renderGroup = (
                        group: PageGroup,
                        prevGroup: PageGroup | undefined,
                        found?: PageMatch
                      ) => {
                        const isCollapsed = found
                          ? search.scope === 'pages' || foldedResults.has(group.url)
                          : expandedGroupUrl !== group.url;
                        // A result shows what matched; its page's menu still acts on the whole page
                        const rows = found
                          ? group.highlights.filter((h) => found.highlights.some((m) => m.id === h.id))
                          : group.highlights;
                        // The page can be opened from here: a web page, not the one you are on, not while exporting
                        const linkable = !exportMode && !group.isCurrentPage && isWebUrl(group.url);
                        const rawGlobalIndex =
                          highlightGlobalIndices.map.get(group.highlights[0]?.id) ?? 0;
                        const effectiveIndex = Math.max(0, rawGlobalIndex - hiddenHighlightsBefore);
                        const correctedDelay = staggerDelayMs(effectiveIndex);
                        if (isCollapsed && !found) {
                          hiddenHighlightsBefore += group.highlights.length;
                        }
                        return (
                          <React.Fragment key={group.url}>
                            {prevGroup && (
                              <div
                                className={`border-t border-etched shadow-etch-lip-lit mx-auto ${isStaggering ? styles.staggerDivider : ''}`}
                                style={{
                                  width: '300px',
                                  ...(isStaggering
                                    ? {
                                        animationDelay: `${correctedDelay}ms`,
                                      }
                                    : {}),
                                }}
                              />
                            )}
                            <div
                              data-copy-group
                              ref={group.isCurrentPage && !found ? currentPageSectionRef : undefined}
                            >
                              {/* Keep every group reachable, including a lone group from another page. */}
                                <div
                                  data-item-expanded={!isCollapsed ? '' : undefined}
                                  data-export-selected={
                                    exportMode &&
                                    rows.some((h) => exportSelectedIds.has(h.id))
                                      ? ''
                                      : undefined
                                  }
                                  className={`pt-4 ${isCollapsed ? 'pb-4' : 'pb-2'} ${isStaggering ? styles.staggerEntry : ''}`}
                                  style={
                                    isStaggering
                                      ? {
                                          animationDelay: `${correctedDelay}ms`,
                                        }
                                      : undefined
                                  }
                                >
                                  <div
                                    data-page-header
                                    ref={(header) => {
                                      if (header && linkable) previewTargets.set(header, group.url);
                                    }}
                                    data-page-url={group.url}
                                    data-linkable={linkable ? '' : undefined}
                                    className={styles.pageHeader}
                                    onPointerDown={found ? undefined : (e) => pressTitle(e, group)}
                                    onClick={(e) => {
                                      // Cmd/Ctrl-click on a title opens that page instead of toggling the group
                                      if (linkable && isLinkModifier(e)) {
                                        void openSavedPage(group.url);
                                        return;
                                      }
                                      if (found) {
                                        toggleResult(group.url);
                                        return;
                                      }
                                      // Always clear selected highlight when switching pages
                                      if (selectedHighlightId) {
                                        clearSelectedHighlight();
                                      }
                                      handleStaggerEnd(); // rows mounted from here on show at once
                                      toggleGroupExpanded(group.url);
                                      if (isCollapsed) {
                                        const headerEl = e.currentTarget as HTMLElement;
                                        requestAnimationFrame(() => scrollTo(headerEl));
                                      }
                                    }}
                                  >
                                    {exportMode &&
                                      (() => {
                                        const allInGroup = rows.every((h) =>
                                          exportSelectedIds.has(h.id)
                                        );
                                        const someInGroup = rows.some((h) =>
                                          exportSelectedIds.has(h.id)
                                        );
                                        return (
                                          <GutterCheckbox
                                            checked={allInGroup}
                                            indeterminate={someInGroup && !allInGroup}
                                            disabled={exportScreen === 'options'}
                                            exiting={exportExiting}
                                            onChange={() => toggleExportPage(rows)}
                                          />
                                        );
                                      })()}
                                    <PageTitle
                                      url={group.url}
                                      title={group.pageTitle || group.url}
                                      highlights={group.highlights}
                                      isCollapsed={isCollapsed}
                                      menuEnabled={!exportMode}
                                      inSearch={!!found}
                                    />
                                  </div>
                                  {/* The way back to the page: switches to its tab if it is open, else opens
                                      it in a new tab. Not for the page you are on. Modified clicks keep the
                                      browser's own behaviour (background tab, new window). */}
                                  {found && (
                                    <ResultMeta
                                      url={group.url}
                                      found={found}
                                      count={group.highlights.length}
                                      folder={folders.find((f) => f.id === group.folderId)?.name}
                                      linkable={linkable}
                                      scope={search.scope}
                                      searching={!!search.query.trim() || search.colors.length > 0}
                                    />
                                  )}
                                  {!found && !isCollapsed && linkable && (
                                    <a
                                      href={group.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Open ${group.pageTitle || group.url}`}
                                      onClick={(e) => {
                                        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                                        e.preventDefault();
                                        void openSavedPage(group.url);
                                      }}
                                      className="mt-3 block w-fit text-caption text-muted underline underline-offset-2 transition-colors hover:text-primary"
                                    >
                                      Page
                                    </a>
                                  )}
                                </div>

                              {/* Highlights within this group */}
                              {!isCollapsed &&
                                rows.map((highlight, i) => {
                                  const globalIdx = highlightGlobalIndices.map.get(highlight.id)!;
                                  const isLastInGroup = i === rows.length - 1;
                                  return (
                                    <React.Fragment key={highlight.id}>
                                      <div
                                        ref={found ? undefined : (el) => (itemRefs.current[globalIdx] = el)}
                                        data-item-expanded={
                                          selectedHighlightId === highlight.id ? '' : undefined
                                        }
                                        data-export-selected={
                                          exportMode && exportSelectedIds.has(highlight.id)
                                            ? ''
                                            : undefined
                                        }
                                        className={
                                          selectedHighlightId === highlight.id ? 'pt-4' : 'py-4'
                                        }
                                      >
                                        <HighlightItemExpandable
                                          checkboxSlot={
                                            exportMode ? (
                                              <GutterCheckbox
                                                checked={exportSelectedIds.has(highlight.id)}
                                                disabled={exportScreen === 'options'}
                                                exiting={exportExiting}
                                                onChange={() => toggleExportHighlight(highlight.id)}
                                              />
                                            ) : undefined
                                          }
                                          highlight={highlight}
                                          index={globalIdx}
                                          onScrollToItem={found ? stayPut : handleScrollToItem}
                                          inSearch={!!found}
                                          openNotes={!!found && notesMatched(highlight)}
                                          isStaggering={isStaggering}
                                          expandInstantly={instantExpandId === highlight.id}
                                          disableHold={exportMode}
                                        />
                                      </div>
                                      {!isLastInGroup && selectedHighlightId !== highlight.id && (
                                        <div
                                          className={`border-t border-etched shadow-etch-lip-lit mx-auto ${isStaggering ? styles.staggerDivider : ''}`}
                                          style={{
                                            width: '300px',
                                            ...(isStaggering
                                              ? {
                                                  animationDelay: `${staggerDelayMs(globalIdx) + 17}ms`,
                                                }
                                              : {}),
                                          }}
                                        />
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                            </div>
                          </React.Fragment>
                        );
                      };

  return (
    <div
      className="selection:bg-selection selection:text-inverse"
      style={{ contentVisibility: isVisible ? 'visible' : 'hidden' }}
    >
      {/* Toolbar — fixed above draggable logo; stays mounted through the exit animation */}
      {logoPosition && isVisible && (
        <DrawerToolbar
          logoPosition={logoPosition}
          closing={isClosing}
          isExportActive={exportMode}
          isSettingsActive={settingsMode}
          onExportToggle={() => {
            if (exportMode) {
              exitExportMode();
            } else if (allHighlights.length === 0) {
              setSettingsMode(false);
              setExportEmptyMessage(true);
              setTimeout(() => setExportEmptyMessage(false), 3000);
            } else {
              setSettingsMode(false);
              setExportMode(true);
              if (currentPageHighlights.length > 0) {
                setExportScope('current');
                setExportSelectedIds(new Set(currentPageHighlights.map((h) => h.id)));
              } else {
                setExportScope('selected');
                setExportSelectedIds(new Set());
              }
            }
          }}
          onSettingsClick={() => {
            if (!settingsMode && exportMode) {
              resetExportState();
            }
            setSettingsMode((prev) => !prev);
          }}
        />
      )}
      {/* Outer div — positioning only, translate updated by FAB rAF */}
      <div
        ref={(el) => {
          drawerRef.current = el;
          setDrawerElement(el);
        }}
        data-drawer
        data-drawer-visible={isVisible ? '' : undefined}
        className="fixed top-0 left-0"
        style={{
          width: `${DRAWER_CONFIG.WIDTH}px`,
          height: `${DRAWER_CONFIG.HEIGHT}px`,
          zIndex: 1000,
          ...drawerStyle,
        }}
      >
        {/* Inner div — visuals + animation */}
        <Panel
          ref={innerRef}
          tabIndex={0}
          kind="drawer"
          closing={isClosing}
          style={{
            contain: 'paint',
            outline: 'none',
            ...innerStyle,
          }}
          onAnimationEnd={handleDrawerAnimationEnd}
          onKeyDown={handleKeyDown}
        >
          {settingsMode && <DrawerSettings />}
            <div
              style={{ display: settingsMode ? 'none' : undefined }}
              className="h-full"
            >
              {/* The search box, then the list or the results. The box is not pinned: it scrolls away */}
              <div
                ref={scrollContainerRef}
                onScroll={handleScroll}
                className={`${styles.scrollContainer} h-full`}
              >
              <div ref={contentRef} className={allHighlights.length === 0 ? 'h-full' : undefined}>
                  {allHighlights.length > 0 && (
                    // Keys typed here are the field's: the drawer moves its selection with the arrows,
                    // and the page has shortcuts of its own. Escape closes the drawer once there is
                    // nothing left in the search to clear
                    <div
                      // Within the list's margins, like the titles and their dividers.
                      // kept off-scale: the 2px below keeps the list where it was under a higher hairline
                      className="px-drawer-inset pt-4 pb-[2px]"
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' && !search.typed && !search.scope && !search.colors.length) {
                          return;
                        }
                        e.stopPropagation();
                      }}
                    >
                      <SearchRow
                        drawer={{ searching }}
                        query={search.typed}
                        onQueryChange={search.setTyped}
                        scope={search.scope}
                        onScopeChange={search.setScope}
                        colors={search.colors}
                        onColorsChange={search.setColors}
                        counts={search.outcome?.counts ?? NO_COUNTS}
                      />
                    </div>
                  )}
                <div
                  ref={listRef}
                  // kept off-scale: pb-[64px] is the room the floating export bar covers
                  className={`px-drawer-inset pb-2 ${exportMode ? 'pb-[64px]' : ''} ${allHighlights.length === 0 && !isLoading ? 'h-full' : ''} ${styles.highlightList}`}
                  data-has-expanded={selectedShown ? '' : undefined}
                  data-group-expanded={openShown ? '' : undefined}
                  data-export-mode={exportMode && !exportExiting ? '' : undefined}
                  // Put away, not gone, while searching: it keeps its folds
                  style={searching ? { display: 'none' } : undefined}
                >
                  {isLoading ? (
                    <>
                      <div
                        className="bg-control rounded-control animate-pulse"
                        style={{ height: '64px' }}
                      />
                      <div className="border-t border-etched shadow-etch-lip-lit mx-auto" style={{ width: '300px' }} />
                      <div
                        className="bg-control rounded-control animate-pulse"
                        style={{ height: '48px' }}
                      />
                      <div className="border-t border-etched shadow-etch-lip-lit mx-auto" style={{ width: '300px' }} />
                      <div
                        className="bg-control rounded-control animate-pulse"
                        style={{ height: '56px' }}
                      />
                    </>
                  ) : allHighlights.length === 0 ? (
                    <div className="flex flex-col gap-2 items-center justify-center h-full">
                      <p className={`text-center transition-all duration-slow ${exportEmptyMessage ? 'font-active text-danger' : 'font-default text-primary'}`}>
                        No highlights saved.
                        <br />
                        Select text on the page to start highlighting.
                      </p>
                    </div>
                  ) : (
                    (() => {
                      // Pages in no folder get a label of their own once any folder section exists,
                      // so where one section ends and the next begins reads at a glance
                      const hasFolderSection = sections.some((s) => s.folderId);
                      const list = sections.map((section) => {
                        const label = section.name ?? (hasFolderSection || folded ? UNFILED_LABEL : null);
                        const sectionKey = sectionKeyOf(section.folderId);
                        // Only labelled sections can collapse; without a label there is nothing to reopen it
                        const isSectionCollapsed =
                          label !== null && (folded || collapsedSections.has(sectionKey));
                        return (
                          <div
                            key={sectionKey}
                            data-section={sectionKey}
                            data-folder-section={label !== null ? '' : undefined}
                            className={openingSection === sectionKey ? styles.sectionOpening : undefined}
                            onAnimationEnd={(e) => {
                              // The last row lands last. Dropping the class stops a replay when the list is shown again
                              if (e.target === e.currentTarget.lastElementChild) setOpeningSection(null);
                            }}
                          >
                            {label !== null && (
                              <FolderSectionLabel
                                folderId={section.folderId}
                                name={label}
                                collapsed={isSectionCollapsed}
                                count={section.groups.length}
                                onToggle={() =>
                                  toggleSectionCollapsed(sectionKey, isSectionCollapsed && section.groups.length > 0)
                                }
                              />
                            )}
                            {!isSectionCollapsed &&
                              section.groups.map((group, i) => renderGroup(group, section.groups[i - 1]))}
                          </div>
                        );
                      });
                      return (
                        <>
                          {list}
                          <NewFolderRow filing={filing} onFiled={() => setFiling(null)} />
                          {!folded && <div aria-hidden style={{ height: bottomRoom }} />}
                        </>
                      );
                    })()
                  )}
                </div>
              {searching && (
                  <div
                    ref={resultListRef}
                    // kept off-scale: pb-[64px] is the room the floating export bar covers
                    className={`px-drawer-inset pb-2 ${exportMode ? 'pb-[64px]' : ''} ${styles.highlightList} ${styles.results}`}
                    data-has-expanded={
                      results.some((r) => r.highlights.some((h) => h.id === selectedHighlightId))
                        ? ''
                        : undefined
                    }
                    data-export-mode={exportMode && !exportExiting ? '' : undefined}
                  >
                    <SearchNotices
                      tier={search.outcome!.tier}
                      partial={search.outcome!.partial}
                      cues={search.outcome!.cues}
                      onToggleCue={search.toggleCue}
                    />
                    <div>
                      {results.slice(0, drawn).map((found, i) => {
                        const group = groupByUrl.get(found.page.url);
                        const before = i ? groupByUrl.get(results[i - 1].page.url) : undefined;
                        return group && renderGroup(group, before, found);
                      })}
                    </div>
                    {results.length === 0 && (
                      <SearchEmpty
                        query={search.query}
                        scope={search.scope}
                        colors={search.colors}
                        total={search.outcome!.total}
                        suggestions={search.suggestions}
                        onScopeChange={search.setScope}
                        onColorsChange={search.setColors}
                        onQueryChange={search.setTyped}
                      />
                    )}
                  </div>
              )}
              </div>
              </div>
              {/* Floating export bar */}
              {exportMode &&
                !isLoading &&
                allHighlights.length > 0 &&
                !(exportExiting && !exportSuccess) && (
                  <div
                    // kept off-scale: the bar's uneven padding (6 / 14 / 10px) aligns its contents,
                    // and its 236px width fits the row of buttons
                    className={`absolute bottom-3 left-1/2 bg-surface rounded-panel pl-[6px] pr-[14px] py-[10px] shadow-panel-footer ring-1 ring-edge ${exportExiting && exportSuccess ? styles.exportBarExiting : styles.exportBarEntering}`}
                    style={{
                      zIndex: 30, // above the sticky folder labels (z-index 20 in .folderLabel)
                      width: '236px',
                    }}
                  >
                    <div
                      className={styles.exportScreenContainer}
                      style={exportBarHeight ? { height: exportBarHeight } : undefined}
                    >
                      {/* Select screen */}
                      <div
                        ref={exportSelectRef}
                        className={`${styles.exportScreen} ${exportScreen === 'select' ? styles.exportScreenActive : styles.exportScreenInactive}`}
                      >
                        <div className="flex items-center justify-between">
                          {/* Scope cycle button: vertical dots + active label */}
                          {/* kept raw: one-off, the export scope cycler with its three dots */}
                          <button
                            onClick={cycleExportScope}
                            // kept off-scale: py-[6px] keeps this as tall as the 32px Next button
                            className="flex items-center gap-[6px] cursor-pointer px-2 py-[6px]"
                            aria-label={`Export scope: ${exportScope === 'current' ? 'Current page' : exportScope === 'all' ? 'All highlights' : 'Selected'}. Click to change.`}
                          >
                            <span className="flex flex-col items-center gap-1" aria-hidden="true">
                              {(['current', 'all', 'selected'] as const).map((scope) => (
                                <span
                                  key={scope}
                                  className={`block rounded-full transition-opacity ${
                                    exportScope === scope
                                      ? // kept off-scale: the active dot is 6px beside 4px ones
                                        'w-[6px] h-[6px] bg-current text-primary'
                                      : 'w-1 h-1 bg-current text-muted opacity-40'
                                  }`}
                                />
                              ))}
                            </span>
                            <span
                              // kept off-scale: ml-[6px] on top of the 6px gap, 12px from the dots
                              className="ml-[6px] text-compact font-default text-primary"
                            >
                              {exportScope === 'current'
                                ? `Current page (${currentPageHighlights.length})`
                                : exportScope === 'all'
                                  ? `All highlights (${allHighlights.length})`
                                  : `Selected (${exportSelectedIds.size})`}
                            </span>
                          </button>
                          {/* Next button */}
                          <Button
                            size="sm"
                            nudge
                            onClick={() => setExportScreen('options')}
                            disabled={exportSelectedIds.size === 0}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                      {/* Options screen */}
                      <div
                        ref={exportOptionsRef}
                        className={`${styles.exportScreen} ${exportScreen === 'options' ? styles.exportScreenActive : styles.exportScreenInactive}`}
                      >
                        {/* kept off-scale: 7 / 10 / 2px line the options up with the select screen;
                            pt-2 (the nearest step) would move every row down 1px */}
                        <div className="mb-px flex flex-col gap-2 pt-[7px] pl-[10px] pr-[2px]">
                          {/* Options */}
                          <ToggleRow
                            label="Include notes"
                            checked={exportIncludeNotes}
                            onChange={setExportIncludeNotes}
                          />
                          <ToggleRow
                            label="Include timestamps"
                            checked={exportIncludeTimestamps}
                            onChange={setExportIncludeTimestamps}
                          />
                          <ToggleRow
                            label="Include page titles"
                            checked={exportIncludePageTitles}
                            onChange={setExportIncludePageTitles}
                          />
                          {/* Back + Export action buttons */}
                          <div className="flex gap-2">
                            {/* Back arrow button */}
                            <Button
                              size="square"
                              quiet
                              onClick={() => setExportScreen('select')}
                              disabled={exportSuccess !== null}
                            >
                              &larr;
                            </Button>
                            <div style={{ flex: '2 1 0', minWidth: 0 }}>
                              {exportSuccess === 'copy' ? (
                                <ButtonDone />
                              ) : (
                                <Button
                                  size="full"
                                  onClick={handleExportCopy}
                                  disabled={exportSuccess !== null}
                                >
                                  Copy
                                </Button>
                              )}
                            </div>
                            <div style={{ flex: '3 1 0', minWidth: 0 }}>
                              {exportSuccess === 'download' ? (
                                <ButtonDone />
                              ) : (
                                <Button
                                  size="full"
                                  onClick={handleExportDownload}
                                  disabled={exportSuccess !== null}
                                >
                                  Download
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
            </div>
        </Panel>
      </div>
    </div>
  );
});
