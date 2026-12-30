import { normalize } from "@trendsetter/core";
import { api } from "./api";
import type { Suggestion } from "./suggest";

// One request per file per page load; normalized keys computed once per file, not per keystroke.
const files = new Map<string, Promise<Suggestion[]>>();

function cached(id: string, load: () => Promise<string[]>): Promise<Suggestion[]> {
  let file = files.get(id);
  if (!file) {
    file = load().then(
      (titles) => titles.map((title) => ({ title, key: normalize(title) })),
      () => {
        files.delete(id); // let a later keystroke retry
        return [];
      },
    );
    files.set(id, file);
  }
  return file;
}

/** The popular file for the first two characters (the 200 most viewed). */
export const loadShard = (prefix: string): Promise<Suggestion[]> => cached(`s:${prefix}`, () => api.suggest(prefix));

/** The complete list for a prefix from the index. */
export const loadList = (prefix: string): Promise<Suggestion[]> => cached(`a:${prefix}`, () => api.suggestList(prefix));

let index: Promise<ReadonlySet<string>> | undefined;

/** The prefixes that have a complete list, fetched once. */
export function loadIndex(): Promise<ReadonlySet<string>> {
  index ??= api.suggestIndex().then(
    (prefixes) => new Set(prefixes),
    () => {
      index = undefined;
      return new Set<string>();
    },
  );
  return index;
}
