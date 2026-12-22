import { HIGHLIGHT_COLORS } from '@/shared/constants';
import type { Highlight } from '@/shared/types';

/** A time or a color named in a query. It adds to what the words match; it never replaces them. */
export interface Cue {
  key: string;
  /** Reads after "Also matching" */
  label: string;
  matches: (highlight: Highlight) => boolean;
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

/** Saved on or after `from` and before `to`, in local time */
const saved = (key: string, label: string, from: Date, to?: Date): Cue => ({
  key,
  label,
  matches: ({ timestamp }) =>
    timestamp >= from.getTime() && (to === undefined || timestamp < to.getTime()),
});

/**
 * The cue starting at `words[at]`, and how many words it takes: today, yesterday, this or last
 * week or month, last 7 days, a month's name (its latest occurrence) or a highlight color.
 */
export function readCue(
  words: string[],
  at: number,
  now: Date
): { cue: Cue; length: number } | null {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  const date = (d: number, m = month, y = year) => new Date(y, m, d);
  const monday = day - ((now.getDay() + 6) % 7);
  const [word, second, third] = words.slice(at, at + 3);
  const one = (cue: Cue) => ({ cue, length: 1 });
  const two = (cue: Cue) => ({ cue, length: 2 });

  if (word === 'today') return one(saved(word, 'saved today', date(day)));
  if (word === 'yesterday') return one(saved(word, 'saved yesterday', date(day - 1), date(day)));
  if (word === 'this' && second === 'week') {
    return two(saved('this week', 'saved this week', date(monday)));
  }
  if (word === 'last' && second === 'week') {
    return two(saved('last week', 'saved last week', date(monday - 7), date(monday)));
  }
  if (word === 'this' && second === 'month') {
    return two(saved('this month', 'saved this month', date(1)));
  }
  if (word === 'last' && second === 'month') {
    return two(saved('last month', 'saved last month', date(1, month - 1), date(1)));
  }
  if (word === 'last' && second === '7' && third === 'days') {
    return { cue: saved('last 7 days', 'saved in the last 7 days', date(day - 6)), length: 3 };
  }
  const named = MONTHS.indexOf(word);
  if (named >= 0) {
    const of = named > month ? year - 1 : year;
    const name = word[0].toUpperCase() + word.slice(1);
    const label = of === year ? `saved in ${name}` : `saved in ${name} ${of}`;
    return one(saved(word, label, date(1, named, of), date(1, named + 1, of)));
  }
  // Own keys only: "constructor" is a word, not a color
  if (Object.prototype.hasOwnProperty.call(HIGHLIGHT_COLORS, word)) {
    const color = HIGHLIGHT_COLORS[word as keyof typeof HIGHLIGHT_COLORS].toLowerCase();
    return one({
      key: word,
      label: `${word} highlights`,
      matches: (highlight) => highlight.color.toLowerCase() === color,
    });
  }
  return null;
}
