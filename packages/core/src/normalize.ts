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

/** A letter with any combining marks after it. */
const LETTER = /\p{L}\p{M}*/gu;
/** Everything up to and including a word's first letter, with that letter's combining marks. */
const FIRST = /^\P{L}*\p{L}\p{M}*/u;

/**
 * Letter hint: lowercased; each space-separated word keeps its first letter (and anything before
 * it) and every later letter becomes "_". Spaces, digits and punctuation stay.
 * "Squid Game" → "s____ g___", "Oppenheimer (film)" → "o__________ (f___)".
 */
export function letterPattern(title: string): string {
  return title
    .toLowerCase()
    .split(" ")
    .map((word) => {
      const head = FIRST.exec(word)?.[0] ?? "";
      return head + word.slice(head.length).replace(LETTER, "_");
    })
    .join(" ");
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
