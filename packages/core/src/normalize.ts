/**
 * Unicode White_Space:
 * U+0009–000D, U+0020, U+0085, U+00A0, U+1680, U+2000–200A, U+2028, U+2029, U+202F, U+205F, U+3000.
 */
const WHITESPACE = /\p{White_Space}+/gu;
const EDGES = /^\p{White_Space}+|\p{White_Space}+$/gu;

/** Key for guesses and aliases: NFKC, underscores to spaces, trim, collapse whitespace, lowercase. */
export function normalize(input: string): string {
  return input
    .normalize("NFKC")
    .replaceAll("_", " ")
    .replace(EDGES, "")
    .replace(WHITESPACE, " ")
    .toLowerCase();
}

/** A letter slot: a letter with any combining marks after it, or a hidden letter "_" (in a pattern). */
const SLOT = /_|\p{L}\p{M}*/gu;

/** Hint steps after misses: the category, then the pattern at levels 0 (shape) to MAX_PATTERN_LEVEL. */
export const MAX_PATTERN_LEVEL = 3;

/**
 * Letter hint at a level: lowercased; in each space-separated word the first `level` letters stay, but never
 * more than half the word's letters (rounded down, at least one), and every other letter becomes "_".
 * Spaces, digits and punctuation stay. Level 0 is the shape alone.
 * "Oppenheimer (film)": 0 "___________ (____)", 1 "o__________ (f___)", 3 "opp________ (fi__)".
 * Works on a pattern too ("_" counts as a letter), giving any lower level of it.
 */
export function letterPattern(title: string, level = 1): string {
  return title
    .toLowerCase()
    .split(" ")
    .map((word) => {
      const letters = word.match(SLOT)?.length ?? 0;
      const keep = level === 0 ? 0 : Math.min(level, Math.max(1, Math.floor(letters / 2)));
      let n = 0;
      return word.replace(SLOT, (m) => (n++ < keep ? m : "_"));
    })
    .join(" ");
}

/** The pattern level shown after `misses` misses, or null before the first pattern (after 2 misses). */
export function patternLevel(misses: number): number | null {
  return misses < 2 ? null : Math.min(misses - 2, MAX_PATTERN_LEVEL);
}

/** One character of a pattern: a letter slot, or anything else. */
const TOKEN = /_|\p{L}\p{M}*|[^_\p{L}]/gu;

/** A pattern split into runs, marking the letters that a lower level of it hides (to show what's new). */
export function patternRuns(pattern: string, from: string): { text: string; fresh: boolean }[] {
  const a = Array.from(pattern.matchAll(TOKEN), (m) => m[0]);
  const b = Array.from(from.matchAll(TOKEN), (m) => m[0]);
  const runs: { text: string; fresh: boolean }[] = [];
  a.forEach((t, i) => {
    const fresh = t !== "_" && b[i] === "_";
    const last = runs[runs.length - 1];
    if (last && last.fresh === fresh) last.text += t;
    else runs.push({ text: t, fresh });
  });
  return runs;
}

/** Autocomplete shard key: the first two code points of the normalized input, or null if it is shorter. */
export function suggestPrefix(input: string): string | null {
  const key = normalize(input);
  const first = key.codePointAt(0);
  if (first === undefined) return null;
  const i = first > 0xffff ? 2 : 1;
  const second = key.codePointAt(i);
  if (second === undefined) return null;
  return key.slice(0, i + (second > 0xffff ? 2 : 1));
}

/** Orders strings by Unicode code point (not UTF-16 unit), as Python and SQLite do. */
export function compareCodePoints(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) ?? 0;
    const y = b.codePointAt(j) ?? 0;
    if (x !== y) return x - y;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  return (a.length - i) - (b.length - j);
}

/** Autocomplete file order: normalized title by code point, then title. */
export function compareSuggestions(a: { key: string; title: string }, b: { key: string; title: string }): number {
  return compareCodePoints(a.key, b.key) || compareCodePoints(a.title, b.title);
}
