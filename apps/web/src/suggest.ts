import { normalize } from "@trendsetter/core";

export interface Suggestion {
  title: string;
  key: string;
}

/** At most this many suggestions are shown. */
export const MAX_SHOWN = 6;

/** Shard entries starting with the input, minus titles already guessed, in shard order (most viewed first). */
export function filterShard(
  shard: readonly Suggestion[],
  input: string,
  exclude: ReadonlySet<string>,
): Suggestion[] {
  const key = normalize(input);
  const out: Suggestion[] = [];
  for (const s of shard) {
    if (s.key.startsWith(key) && !exclude.has(s.title)) out.push(s);
    if (out.length === MAX_SHOWN) break;
  }
  return out;
}
