import {
  CURVES_PER_ROW,
  aliasBucket,
  compareCodePoints,
  compareSuggestions,
  curveRow,
  emptyRow,
  normalize,
  SUGGEST_INDEX,
  suggestFile,
  suggestLeafFile,
  suggestLeaves,
  suggestPrefix,
  writeCurve,
  type SlotMeta,
} from "@trendsetter/core";

/** A kept page, as the pack step reads it from the pipeline's output. */
export interface Page {
  slot: number;
  pageId: number;
  title: string;
  /** Redirects and old titles; normalized here, never by the pipeline. */
  aliases: readonly string[];
  /** Raw monthly views from T0, all the same length; null = before the page existed. */
  views: readonly (number | null)[];
  /** Months whose views were bot-corrected. */
  bot: number;
}

export interface CurveRow {
  bucket: number;
  views: ArrayBuffer;
  meta: SlotMeta[];
}

/** Titles per autocomplete file. */
export const SUGGEST_SIZE = 200;

export function total(views: readonly (number | null)[]): number {
  let t = 0;
  for (const v of views) t += v ?? 0;
  return t;
}

/** Curve rows: 64 slots per row, every slot of a row present (unused slots MISSING, meta null). */
export function curveRows(pages: readonly Page[], months: number): CurveRow[] {
  const rows = new Map<number, CurveRow>();
  for (const p of pages) {
    const bucket = curveRow(p.slot);
    let row = rows.get(bucket);
    if (!row) {
      row = { bucket, views: emptyRow(months), meta: new Array<SlotMeta>(CURVES_PER_ROW).fill(null) };
      rows.set(bucket, row);
    }
    if (row.meta[p.slot % CURVES_PER_ROW]) throw new Error(`slot ${p.slot} appears twice`);
    writeCurve(row.views, p.slot, p.views);
    row.meta[p.slot % CURVES_PER_ROW] = { page_id: p.pageId, title: p.title, bot: p.bot };
  }
  return [...rows.values()].sort((a, b) => a.bucket - b.bucket);
}

/**
 * Alias rows: normalized title and aliases → slot, bucketed by hash. When two pages share a key the one
 * with more total views wins (ties: lower slot, so the result never depends on input order).
 */
export function aliasRows(pages: readonly Page[]): Map<number, Record<string, number>> {
  const best = new Map<string, { slot: number; total: number }>();
  for (const p of pages) {
    const t = total(p.views);
    for (const name of [p.title, ...p.aliases]) {
      const key = normalize(name);
      if (!key) continue;
      const held = best.get(key);
      if (!held || t > held.total || (t === held.total && p.slot < held.slot)) best.set(key, { slot: p.slot, total: t });
    }
  }
  const rows = new Map<number, Record<string, number>>();
  for (const [key, { slot }] of best) {
    const bucket = aliasBucket(key);
    let row = rows.get(bucket);
    if (!row) rows.set(bucket, (row = Object.create(null) as Record<string, number>));
    row[key] = slot;
  }
  return rows;
}

/** Autocomplete files: per two-character prefix, the most viewed titles, listed alphabetically. */
/**
 * Complete autocomplete lists: every kept title, once, split by normalized prefix into files of at most
 * SUGGEST_LEAF_MAX (code-point order), plus the index of prefixes that have a file.
 */
export function suggestLeafFiles(pages: readonly Page[]): Map<string, string[]> {
  const seen = new Set<string>();
  const entries: { title: string; key: string }[] = [];
  for (const p of pages) {
    const key = normalize(p.title);
    if (!key || seen.has(p.title)) continue;
    seen.add(p.title);
    entries.push({ title: p.title, key });
  }
  entries.sort(compareSuggestions);
  const files = new Map<string, string[]>();
  const leaves = suggestLeaves(entries.map((e) => e.key));
  for (const [prefix, members] of leaves) {
    // Members keep the sorted order, since the split walks the keys in order.
    files.set(suggestLeafFile(prefix), members.map((i) => entries[i]?.title ?? ""));
  }
  files.set(SUGGEST_INDEX, [...leaves.keys()].sort(compareCodePoints));
  return files;
}

export function suggestFiles(pages: readonly Page[]): Map<string, string[]> {
  const byPrefix = new Map<string, { title: string; key: string; total: number }[]>();
  for (const p of pages) {
    const key = normalize(p.title);
    const prefix = suggestPrefix(key);
    if (!prefix) continue;
    let list = byPrefix.get(prefix);
    if (!list) byPrefix.set(prefix, (list = []));
    list.push({ title: p.title, key, total: total(p.views) });
  }
  const files = new Map<string, string[]>();
  for (const [prefix, list] of byPrefix) {
    list.sort((a, b) => b.total - a.total || compareSuggestions(a, b));
    const top = list.slice(0, SUGGEST_SIZE).sort(compareSuggestions);
    files.set(suggestFile(prefix), top.map((s) => s.title));
  }
  return files;
}
