import type { SavedPage } from '@/components/ui/PageRow';
import type { Highlight } from '@/shared/types';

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
}

/**
 * Text as it is compared: a word typed from memory should find it whatever the page used for
 * quotes, accents, case or line breaks ("we'd" finds "We’d").
 */
const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** The chosen scope, and whether it was typed as an operator ("Notes:") or picked below the box */
export interface Filter {
  scope: Scope;
  typed: boolean;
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

/** A page with every text in it folded for comparing */
export interface IndexedPage {
  page: SavedPage;
  title: string;
  domain: string;
  highlights: { highlight: Highlight; text: string; notes: string[] }[];
}

/** Folds every saved text once, so typing only compares */
export const indexPages = (pages: SavedPage[]): IndexedPage[] =>
  pages.map((page) => ({
    page,
    title: fold(page.title),
    domain: fold(page.domain),
    highlights: page.highlights.map((highlight) => ({
      highlight,
      text: fold(highlight.text),
      notes: highlight.notes.map((note) => fold(note.text)),
    })),
  }));

/**
 * What a query finds: how many highlights, notes and pages match (for every scope at once, and in
 * total), and the pages to list under the chosen scope. An empty query matches everything,
 * whatever the scope.
 */
export function searchPages(index: IndexedPage[], query: string, scope: Scope | null) {
  const needle = fold(query.trim());
  const counts: Record<Scope, number> = { highlights: 0, notes: 0, pages: 0 };
  const results: PageMatch[] = [];

  for (const { page, title, domain, highlights } of index) {
    const pageHit = title.includes(needle) || domain.includes(needle);
    const quoteHits: Highlight[] = [];
    const noteHits: Highlight[] = [];
    const eitherHits: Highlight[] = [];
    let notes = 0;
    for (const { highlight, text, notes: noteTexts } of highlights) {
      const inQuote = text.includes(needle);
      const inNotes = noteTexts.filter((note) => note.includes(needle)).length;
      if (inQuote) quoteHits.push(highlight);
      if (inNotes) noteHits.push(highlight);
      if (inQuote || inNotes) eitherHits.push(highlight);
      notes += inNotes;
    }
    counts.highlights += quoteHits.length;
    counts.notes += notes;
    counts.pages += pageHit ? 1 : 0;

    if (!needle) {
      results.push({ page, highlights: page.highlights, matches: 0 });
      continue;
    }
    const found =
      scope === 'highlights'
        ? { matches: quoteHits.length, highlights: quoteHits }
        : scope === 'notes'
          ? { matches: notes, highlights: noteHits }
          : scope === 'pages'
            ? { matches: pageHit ? 1 : 0, highlights: page.highlights }
            : {
                matches: quoteHits.length + notes + (pageHit ? 1 : 0),
                highlights: eitherHits.length ? eitherHits : page.highlights,
              };
    if (found.matches) results.push({ page, ...found });
  }

  const total = counts.highlights + counts.notes + counts.pages;
  return { results, counts, total };
}
