import { normalize } from "@trendsetter/core";
import { api } from "./api";
import type { Suggestion } from "./suggest";

// One request per shard per page load; normalized keys computed once per shard, not per keystroke.
const shards = new Map<string, Promise<Suggestion[]>>();

export function loadShard(prefix: string): Promise<Suggestion[]> {
  let shard = shards.get(prefix);
  if (!shard) {
    shard = api.suggest(prefix).then(
      (titles) => titles.map((title) => ({ title, key: normalize(title) })),
      () => {
        shards.delete(prefix); // let a later keystroke retry
        return [];
      },
    );
    shards.set(prefix, shard);
  }
  return shard;
}
