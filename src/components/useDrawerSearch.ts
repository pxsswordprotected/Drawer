import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  browseSuggestions,
  buildIndex,
  savedPages,
  searchPages,
  type ColorName,
  type Scope,
} from '@/library/search';
import { hitTester } from '@/library/searchMarks';
import type { Folder, Highlight, PageTitles } from '@/shared/types';

const NO_CUES: ReadonlySet<string> = new Set();

/**
 * The drawer's search: the library page's engine over everything saved, in every folder, best
 * matches first. With nothing typed or chosen there is no search (`outcome` is null).
 */
export function useDrawerSearch(
  highlights: Highlight[],
  pageTitles: PageTitles,
  folders: Folder[],
  siteFolders: Record<string, string>
) {
  const [typed, setTyped] = useState('');
  // The box shows each keystroke at once; the results follow in a render typing can interrupt.
  // Emptying it is not put off: the list is back in the same render
  const deferred = useDeferredValue(typed);
  const query = typed === '' ? '' : deferred;
  const [scope, setScope] = useState<Scope | null>(null);
  const [colors, setColors] = useState<ColorName[]>([]);
  const [cuesOff, setCuesOff] = useState<ReadonlySet<string>>(NO_CUES);
  const searching = query.trim() !== '' || colors.length > 0 || scope !== null;
  if (!searching && cuesOff.size) setCuesOff(NO_CUES);

  // Built when a search starts, not while the list is only being read
  const index = useMemo(() => {
    if (!searching) return null;
    const names = new Map(folders.map((f) => [f.id, f.name]));
    const oldestFirst = [...highlights].sort((a, b) => a.timestamp - b.timestamp);
    return buildIndex(savedPages(oldestFirst, pageTitles), (url) => names.get(siteFolders[url]));
  }, [searching, highlights, pageTitles, folders, siteFolders]);
  const outcome = useMemo(
    () => (index ? searchPages(index, query, scope, cuesOff, colors) : null),
    [index, query, scope, cuesOff, colors]
  );
  const suggestions = useMemo(
    () => (index && outcome?.results.length === 0 ? browseSuggestions(index) : []),
    [index, outcome]
  );
  const isHit = useMemo(() => hitTester(outcome?.hits ?? { words: [], typos: false }), [outcome]);

  const toggleCue = (key: string) => {
    const next = new Set(cuesOff);
    if (!next.delete(key)) next.add(key);
    setCuesOff(next);
  };
  const reset = useCallback(() => {
    setTyped('');
    setScope(null);
    setColors([]);
  }, []);

  return {
    typed,
    setTyped,
    query,
    scope,
    setScope,
    colors,
    setColors,
    cuesOff,
    toggleCue,
    searching,
    outcome,
    suggestions,
    isHit,
    reset,
  };
}
