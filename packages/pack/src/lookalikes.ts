import { score } from "@trendsetter/core";
import { total, type Page } from "./rows.ts";

/** The n pages scoring highest against `answer` (ties: more views first). Exact scores, for small sets. */
export function topLookalikes(answer: Page, pages: readonly Page[], n = 5): { slot: number; score: number }[] {
  return pages
    .filter((p) => p.slot !== answer.slot)
    .map((p) => ({ slot: p.slot, score: score(answer.views, p.views), total: total(p.views) }))
    .sort((a, b) => b.score - a.score || b.total - a.total || a.slot - b.slot)
    .slice(0, n)
    .map(({ slot, score: s }) => ({ slot, score: s }));
}
