import type { SavedPage } from '@/components/ui/PageRow';
import { HIGHLIGHT_COLORS } from '@/shared/constants';
import type { Highlight } from '@/shared/types';
import { readCue, type Cue } from './searchCues';
import type { Hits } from './searchMarks';
import { UNSPACED, matchQuality, stem, words } from './searchText';

/** The ways to narrow a search. None chosen (null) searches all of them. */
export const SCOPES = ['highlights', 'notes', 'pages'] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_LABELS: Record<Scope, string> = {
  highlights: 'Highlights',
  notes: 'Notes',
  pages: 'Pages',
};

export interface PageMatch {
  page: SavedPage;
  /** The page's highlights to show: the matching ones, or all of them when the page itself matched */
  highlights: Highlight[];
  /** How many things on this page matched */
  matches: number;
  /** How many of those matched only in the text around a highlight, which is not on screen */
  nearby: number;
}

export interface SearchOutcome {
  /**
   * How far the search had to reach. exact: every word, whole, begun or stemmed. close: with
   * typos allowed. partial: not every word. none: nothing at all.
   */
  tier: 'exact' | 'close' | 'partial' | 'none';
  results: PageMatch[];
  /** What each scope would show, and their sum */
  counts: Record<Scope, number>;
  total: number;
  /** partial: how many of the words matched, of how many, and those found nowhere */
  partial?: { matched: number; of: number; missing: string[] };
  /** The times and colors named in the query that some highlight has */
  cues: { key: string; label: string; on: boolean }[];
  /** What to mark in the results: the words that were matched, as forgivingly as they were */
  hits: Hits;
}

/** A leading "notes:" (any case, singular too): the scope it names, and what is left to search */
export function readOperator(text: string): { scope: Scope; rest: string } | null {
  const match = /^\s*(highlight|note|page)s?:\s*/i.exec(text);
  if (!match) return null;
  return { scope: `${match[1].toLowerCase()}s` as Scope, rest: text.slice(match[0].length) };
}

/**
 * An operator half typed, from its third letter on so that "no" or "hi" stay plain words:
 * "Pag" is Pages, still to come "es:".
 */
export function completeOperator(text: string): { scope: Scope; suffix: string } | null {
  if (text.length < 3) return null;
  const typed = text.toLowerCase();
  const scope = SCOPES.find((s) => `${s}:`.startsWith(typed));
  return scope ? { scope, suffix: `${scope}:`.slice(typed.length) } : null;
}

// Where a word was found, and how much that says about what was meant
const WEIGHTS = {
  title: 3,
  note: 2.5,
  domain: 2.5,
  folder: 2,
  quote: 1.5,
  url: 1.5,
  context: 0.5, // the text around a highlight
};
type Kind = keyof typeof WEIGHTS;

// The text around a highlight is unseen, so a hit there has to be asked for: "da" finding a
// "David" nobody can see reads as a wrong result
const CONTEXT_MIN_LETTERS = 3;

interface Field {
  kind: Kind;
  /** Which page it belongs to */
  page: number;
  /** Which of the page's highlights it belongs to; -1 for the page's own fields */
  highlight: number;
  /** Which of that highlight's notes; -1 for the rest */
  note: number;
}

export interface SearchIndex {
  /** Each page's fields are `fields[start]` up to `fields[end]` */
  pages: { page: SavedPage; start: number; end: number }[];
  fields: Field[];
  /** Every distinct word saved, with the fields it is in */
  vocabulary: { word: string; stem: string; fields: number[] }[];
}

const pathOf = (url: string) => {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
};

/** Splits every saved text into words once, so a keystroke only compares words */
export function buildIndex(
  pages: SavedPage[],
  folderName: (url: string) => string | undefined
): SearchIndex {
  const index: SearchIndex = { pages: [], fields: [], vocabulary: [] };
  const entries = new Map<string, number>();
  const add = (text: string, kind: Kind, highlight = -1, note = -1) => {
    const found = words(text);
    if (!found.length) return;
    const field = index.fields.push({ kind, page: index.pages.length, highlight, note }) - 1;
    for (const word of new Set(found)) {
      let at = entries.get(word);
      if (at === undefined) {
        at = index.vocabulary.push({ word, stem: stem(word), fields: [] }) - 1;
        entries.set(word, at);
      }
      index.vocabulary[at].fields.push(field);
    }
  };

  for (const page of pages) {
    const start = index.fields.length;
    add(page.title, 'title');
    add(page.domain, 'domain');
    add(pathOf(page.url), 'url');
    add(folderName(page.url) ?? '', 'folder');
    page.highlights.forEach((highlight, h) => {
      add(highlight.text, 'quote', h);
      const around = highlight.position.textContext;
      add(`${around.before} ${around.after}`, 'context', h);
      highlight.notes.forEach((note, n) => add(note.text, 'note', h, n));
    });
    index.pages.push({ page, start, end: index.fields.length });
  }
  return index;
}

/** What has to be matched: a word, or the words of a cue ("last week") with the cue itself */
interface Term {
  words: string[];
  cue?: Cue;
  text: string;
}

function readQuery(query: string, now: Date, off: ReadonlySet<string>) {
  const typed = words(query);
  const terms: Term[] = [];
  const cues: Cue[] = [];
  for (let at = 0; at < typed.length; ) {
    const found = readCue(typed, at, now);
    const length = found?.length ?? 1;
    const run = typed.slice(at, at + length);
    if (found) cues.push(found.cue);
    if (found && !off.has(found.cue.key)) {
      terms.push({ words: run, cue: found.cue, text: run.join(' ') });
    } else {
      for (const word of run) terms.push({ words: [word], text: word });
    }
    at += length;
  }
  return { terms, cues };
}

/** How well every field matches each word of each term, and which pages could match at all */
interface Comparison {
  quality: Float32Array[][];
  pages: number[];
}

function compare(index: SearchIndex, terms: Term[], typos: boolean): Comparison {
  const pages = new Set<number>();
  const quality = terms.map((term) =>
    term.words.map((typed) => {
      const typedStem = stem(typed);
      const fields = new Float32Array(index.fields.length);
      for (const entry of index.vocabulary) {
        const q = matchQuality(typed, typedStem, entry.word, entry.stem, typos);
        if (!q) continue;
        for (const field of entry.fields) {
          if (q > fields[field]) fields[field] = q;
          pages.add(index.fields[field].page);
        }
      }
      return fields;
    })
  );
  // A color or a date needs no word on the page
  for (const { cue } of terms) {
    if (!cue) continue;
    index.pages.forEach(({ page }, i) => {
      if (page.highlights.some(cue.matches)) pages.add(i);
    });
  }
  return { quality, pages: [...pages] };
}

/** Whether a field counts in a scope, beside the page's own fields which always do */
const inScope = (kind: Kind, scope: Scope | null) =>
  scope === null
    ? true
    : scope === 'notes'
      ? kind === 'note'
      : scope === 'highlights' && kind !== 'note';

/**
 * One page under one scope: null unless at least `need` terms are on it. Words may be spread over
 * the page ("kubernetes" in one highlight, "caching" in another); a color and a time must both be
 * true of one highlight.
 */
function matchPage(
  index: SearchIndex,
  { page, start, end }: SearchIndex['pages'][number],
  terms: Term[],
  { quality }: Comparison,
  scope: Scope | null,
  need: number
) {
  // The best weighted quality of each term's words: in the page's fields, and in each highlight's
  const onPage = terms.map((term) => term.words.map(() => 0));
  const onHighlight = page.highlights.map(() => terms.map((term) => term.words.map(() => 0)));
  const noteHits = page.highlights.map(() => new Set<number>());
  const textHit = page.highlights.map(() => false); // quote or surrounding text
  const quoteHit = page.highlights.map(() => false);

  for (let f = start; f < end; f++) {
    const { kind, highlight, note } = index.fields[f];
    if (highlight >= 0 && !inScope(kind, scope)) continue;
    for (let t = 0; t < terms.length; t++) {
      for (let w = 0; w < terms[t].words.length; w++) {
        const q = quality[t][w][f] * WEIGHTS[kind];
        if (!q) continue;
        const typed = terms[t].words[w];
        if (kind === 'context' && typed.length < CONTEXT_MIN_LETTERS && !UNSPACED.test(typed)) {
          continue;
        }
        if (kind === 'quote') quoteHit[highlight] = true;
        const best = highlight < 0 ? onPage : onHighlight[highlight];
        best[t][w] = Math.max(best[t][w], q);
        if (note >= 0) noteHits[highlight].add(note);
        else if (highlight >= 0) textHit[highlight] = true;
      }
    }
  }

  const typedOn = (t: number, h: number) =>
    terms[t].words.every((_, w) => onPage[t][w] > 0 || onHighlight[h][t][w] > 0);
  const hasCues = terms.some((term) => term.cue);
  const all = page.highlights.map((_, h) => h);
  const eligible = all.filter((h) =>
    terms.every((term, t) => !term.cue || term.cue.matches(page.highlights[h]) || typedOn(t, h))
  );
  const cuesHold = eligible.length > 0;
  const from = cuesHold ? eligible : all;

  let score = 0;
  const covered = terms.map((term, t) => {
    const typed = Math.min(
      ...term.words.map((_, w) => Math.max(onPage[t][w], ...from.map((h) => onHighlight[h][t][w])))
    );
    const byCue = term.cue !== undefined && cuesHold;
    score += typed || (byCue ? 0.5 : 0);
    return term.cue ? byCue : typed > 0;
  });
  if (covered.filter(Boolean).length < need) return null;

  const hasItemHit = (h: number) => textHit[h] || noteHits[h].size > 0;
  const hitting = from.filter((h) => {
    if (hasItemHit(h)) return true;
    // Matched by its color or date alone
    if (!hasCues || scope === 'pages') return false;
    const highlight = page.highlights[h];
    return (
      terms.some((term) => term.cue?.matches(highlight)) &&
      (scope !== 'notes' || highlight.notes.length > 0)
    );
  });
  // A narrowed search needs something of that kind to show
  if ((scope === 'highlights' || scope === 'notes') && !hitting.length) return null;

  let highlightCount = 0;
  let noteCount = 0;
  let nearby = 0;
  for (const h of hitting) {
    if (textHit[h] || !hasItemHit(h)) highlightCount++;
    if (textHit[h] && !quoteHit[h] && !noteHits[h].size) nearby++;
    noteCount += noteHits[h].size;
    if (scope === 'notes' && !hasItemHit(h)) noteCount += page.highlights[h].notes.length;
  }
  const pageHit = onPage.some((term) => term.some(Boolean));
  const matches =
    scope === 'highlights'
      ? highlightCount
      : scope === 'notes'
        ? noteCount
        : scope === 'pages'
          ? 1
          : Math.max(1, highlightCount + noteCount + (pageHit ? 1 : 0));
  const shown = scope === 'pages' || !hitting.length ? from : hitting;

  // Recency only separates pages that match about as well
  const days = (Date.now() - page.lastSaved) / 86_400_000;
  return {
    match: { page, matches, nearby, highlights: shown.map((h) => page.highlights[h]) },
    score: score + 0.2 / (1 + days / 30),
    covered,
  };
}

const run = (
  index: SearchIndex,
  terms: Term[],
  found: Comparison,
  scope: Scope | null,
  need: number
) =>
  found.pages
    .map((i) => matchPage(index, index.pages[i], terms, found, scope, need))
    .filter((page) => page !== null)
    .sort((a, b) => b.score - a.score || b.match.page.lastSaved - a.match.page.lastSaved);

const anyPage = (index: SearchIndex, terms: Term[], found: Comparison, need: number) =>
  found.pages.some((i) => matchPage(index, index.pages[i], terms, found, null, need) !== null);

// Too common to count once not every word can be had
const FILLER = new Set(
  'a an and are as at be by for from i in is it my of on or that the this to was we with you'.split(
    ' '
  )
);

/** Which terms to require, how many of them, and how forgivingly: the first level that finds any */
function reach(index: SearchIndex, terms: Term[]) {
  const exact = compare(index, terms, false);
  if (anyPage(index, terms, exact, terms.length)) {
    return { tier: 'exact' as const, terms, comparison: exact, need: terms.length };
  }
  const close = compare(index, terms, true);
  if (anyPage(index, terms, close, terms.length)) {
    return { tier: 'close' as const, terms, comparison: close, need: terms.length };
  }
  const content = terms.filter((term) => term.cue || !FILLER.has(term.text));
  if (terms.length > 1 && content.length) {
    // The same comparison, minus the filler's rows
    const comparison = {
      quality: content.map((term) => close.quality[terms.indexOf(term)]),
      pages: close.pages,
    };
    // With filler dropped, "all of what is left" is still a step down worth trying
    const most = content.length < terms.length ? content.length : content.length - 1;
    for (let need = most; need > 0; need--) {
      if (anyPage(index, content, comparison, need)) {
        return { tier: 'partial' as const, terms: content, comparison, need };
      }
    }
  }
  return null;
}

/**
 * What a query finds. An empty one matches everything, newest first, whatever the scope. `off`
 * holds the cues the reader has turned off.
 */
export function searchPages(
  index: SearchIndex,
  query: string,
  scope: Scope | null,
  off: ReadonlySet<string> = new Set(),
  now = new Date()
): SearchOutcome {
  const { terms, cues } = readQuery(query, now, off);
  const counts: Record<Scope, number> = { highlights: 0, notes: 0, pages: 0 };
  const outcome: SearchOutcome = {
    tier: 'exact',
    results: [],
    counts,
    total: 0,
    hits: { words: [], typos: false },
    cues: cues
      .filter((cue) => index.pages.some(({ page }) => page.highlights.some(cue.matches)))
      .map(({ key, label }) => ({ key, label, on: !off.has(key) })),
  };

  if (!terms.length) {
    for (const { page } of index.pages) {
      outcome.results.push({ page, highlights: page.highlights, matches: 0, nearby: 0 });
      counts.highlights += page.highlights.length;
      for (const highlight of page.highlights) counts.notes += highlight.notes.length;
      counts.pages++;
    }
  } else {
    const found = reach(index, terms);
    if (!found) return { ...outcome, tier: 'none' };
    const under = (s: Scope | null) => run(index, found.terms, found.comparison, s, found.need);
    const narrowed = {
      highlights: under('highlights'),
      notes: under('notes'),
      pages: under('pages'),
    };
    for (const s of SCOPES) {
      for (const { match } of narrowed[s]) counts[s] += match.matches;
    }
    const anywhere = under(null);
    outcome.tier = found.tier;
    outcome.results = (scope ? narrowed[scope] : anywhere).map(({ match }) => match);
    outcome.hits = {
      words: found.terms.flatMap((term) => term.words),
      typos: found.tier !== 'exact',
    };
    if (found.tier === 'partial') {
      outcome.partial = {
        matched: found.need,
        of: found.terms.length,
        missing: found.terms
          .filter((_, t) => anywhere.every((page) => !page.covered[t]))
          .map((term) => term.text),
      };
    }
  }
  outcome.total = counts.highlights + counts.notes + counts.pages;
  return outcome;
}

/** Ways into the library when a search finds nothing, each a query that is known to find some */
export function browseSuggestions(index: SearchIndex, now = new Date()) {
  const highlights = index.pages.flatMap(({ page }) => page.highlights);
  const suggestions: { label: string; query: string; count: number }[] = [];
  const offer = (label: string, query: string, count: number) => {
    if (count) suggestions.push({ label, query, count });
  };
  for (const [label, query] of [
    ['Last 7 days', 'last 7 days'],
    ['This month', 'this month'],
  ]) {
    const cue = readCue(words(query), 0, now)!.cue;
    offer(label, query, highlights.filter(cue.matches).length);
  }
  const top = (tally: Map<string, number>) => [...tally].sort((a, b) => b[1] - a[1]).slice(0, 2);
  const sites = new Map<string, number>();
  for (const { page } of index.pages) {
    sites.set(page.domain, (sites.get(page.domain) ?? 0) + page.highlights.length);
  }
  for (const [domain, count] of top(sites)) offer(domain, domain, count);
  const colors = new Map<string, number>();
  for (const [name, hex] of Object.entries(HIGHLIGHT_COLORS)) {
    const count = highlights.filter((h) => h.color.toLowerCase() === hex.toLowerCase()).length;
    if (count) colors.set(name, count);
  }
  for (const [name, count] of top(colors)) {
    offer(`${name[0].toUpperCase()}${name.slice(1)} highlights`, name, count);
  }
  return suggestions;
}
