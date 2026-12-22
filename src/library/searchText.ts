/**
 * Text as it is compared: a word typed from memory should find it whatever the page used for
 * quotes, accents or case ("we'd" finds "We’d").
 */
export const fold = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[‘’‛′]/g, "'")
    .toLowerCase();

/** The words of a text. Apostrophes vanish first, so "didn't" and "didnt" are one word. */
export const words = (text: string): string[] =>
  fold(text)
    .replace(/'/g, '')
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * A light English stemmer: enough that "migrating", "migrated" and "migration" meet, as do
 * "setting" and "settings". Not a linguistic root.
 */
export function stem(word: string): string {
  if (word.length < 4 || !/^[a-z]+$/.test(word)) return word;
  let s = word;
  if (s.endsWith('ies')) s = `${s.slice(0, -3)}y`;
  else if (/(ss|x|z|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !/(ss|us)$/.test(s)) s = s.slice(0, -1);
  const suffix = ['ations', 'ation', 'ating', 'ated', 'ate', 'ings', 'ing', 'ed'].find(
    (end) => s.endsWith(end) && s.length - end.length >= 3
  );
  // "runn" -> "run", "sett" -> "set"
  if (suffix) s = s.slice(0, -suffix.length).replace(/([^aeioulsz])\1$/, '$1');
  // "cache" meets "caching"; short words keep their e, or "note" would meet "not"
  return s.length > 4 && s.endsWith('e') ? s.slice(0, -1) : s;
}

/**
 * Damerau-Levenshtein distance (a swap of two neighbours is one edit), or `max + 1` as soon as it
 * is known to be more than `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, before[j - 2] + 1);
      }
      row[j] = d;
      if (d < best) best = d;
    }
    if (best > max) return max + 1;
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

/** Scripts written without spaces: a "word" is a whole run, so a match may start inside it */
export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/**
 * How well a typed word matches a saved one: whole 1, its beginning 0.9, same stem 0.7, and with
 * `typos` one slip 0.5 or two 0.35. 0 is no match.
 */
export function matchQuality(
  typed: string,
  typedStem: string,
  word: string,
  wordStem: string,
  typos: boolean
): number {
  if (word === typed) return 1;
  if (word.startsWith(typed)) return 0.9;
  if (UNSPACED.test(typed)) return word.includes(typed) ? 0.8 : 0;
  if (wordStem === typedStem) return 0.7;
  // Short words and numbers one edit apart are simply different
  if (!typos || typed.length < 4 || /\d/.test(typed)) return 0;
  const max = typed.length >= 8 ? 2 : 1;
  let distance = editDistance(typed, word, max);
  // A slip in a word still being typed: compare with the saved word's beginning
  if (distance > max && typed.length >= 5 && word[0] === typed[0] && word.length > typed.length) {
    for (const length of [typed.length - 1, typed.length, typed.length + 1]) {
      distance = Math.min(distance, editDistance(typed, word.slice(0, length), max));
    }
  }
  return distance > max ? 0 : distance <= 1 ? 0.5 : 0.35;
}
