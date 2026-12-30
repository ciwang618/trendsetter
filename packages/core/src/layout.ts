/** Storage layout shared by the pack step (writes) and the Worker (reads). See the spec's Storage layout. */

/** Month index of every curve's first month: January 2016 (year * 12 + month - 1). */
export const T0 = 2016 * 12;

/** Per-slot metadata in a curve row's `meta` column, 64 entries; null for a slot with no page yet. */
export type SlotMeta = { page_id: number; title: string; bot: number } | null;

/** Alias rows: bucket = fnv1a32(normalized key) % ALIAS_BUCKETS. */
export const ALIAS_BUCKETS = 4096;
/** Curves per curve row, by slot. */
export const CURVES_PER_ROW = 64;
/** A month before a page's first appearance (Uint32). */
export const MISSING = 0xffffffff;

const encoder = new TextEncoder();

/** FNV-1a, 32-bit, over the UTF-8 bytes of `key`. */
export function fnv1a32(key: string): number {
  let h = 0x811c9dc5;
  for (const b of encoder.encode(key)) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Alias row for a normalized key. */
export function aliasBucket(key: string): number {
  return fnv1a32(key) % ALIAS_BUCKETS;
}

/** Curve row holding `slot`. */
export function curveRow(slot: number): number {
  return Math.floor(slot / CURVES_PER_ROW);
}

/** Months per curve in a row blob. Read from the blob, never a constant, so reads during an import stay right. */
export function monthsInRow(byteLength: number): number {
  return byteLength / (CURVES_PER_ROW * 4);
}

/** Raw monthly views of `slot` from its row blob (little-endian Uint32); MISSING → null. */
export function readCurve(blob: ArrayBuffer, slot: number): (number | null)[] {
  const m = monthsInRow(blob.byteLength);
  const view = new DataView(blob, (slot % CURVES_PER_ROW) * m * 4, m * 4);
  const out = new Array<number | null>(m);
  for (let i = 0; i < m; i++) {
    const v = view.getUint32(i * 4, true);
    out[i] = v === MISSING ? null : v;
  }
  return out;
}

/** One curve's own bytes (M little-endian Uint32), as sliced out of its row; MISSING → null. */
export function decodeCurve(bytes: Uint8Array): (number | null)[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Array<number | null>(bytes.byteLength >> 2);
  for (let i = 0; i < out.length; i++) {
    const v = view.getUint32(i * 4, true);
    out[i] = v === MISSING ? null : v;
  }
  return out;
}

/** Writes `views` (length M) for `slot` into its row blob. A slot with no page stays all MISSING. */
export function writeCurve(blob: ArrayBuffer, slot: number, views: readonly (number | null)[]): void {
  const m = monthsInRow(blob.byteLength);
  if (views.length !== m) throw new RangeError(`curve has ${views.length} months, row has ${m}`);
  const view = new DataView(blob, (slot % CURVES_PER_ROW) * m * 4, m * 4);
  for (let i = 0; i < m; i++) {
    const v = views[i];
    if (v != null && !(Number.isInteger(v) && v >= 0 && v < MISSING)) throw new RangeError(`bad views ${v}`);
    view.setUint32(i * 4, v ?? MISSING, true);
  }
}

/** An empty row of `months` months: every slot MISSING. */
export function emptyRow(months: number): ArrayBuffer {
  const blob = new ArrayBuffer(CURVES_PER_ROW * months * 4);
  new Uint32Array(blob).fill(MISSING);
  return blob;
}

/** Static autocomplete file for a two-character prefix: its code points in hex ("sq" → "suggest/73-71.json"). */
export function suggestFile(prefix: string): string {
  const hex: string[] = [];
  for (const ch of prefix) hex.push((ch.codePointAt(0) ?? 0).toString(16));
  return `suggest/${hex.join("-")}.json`;
}

/** Complete autocomplete lists: titles split by normalized prefix into files of at most this many. */
export const SUGGEST_LEAF_MAX = 1000;
/** The sorted list of prefixes that have a complete file. */
export const SUGGEST_INDEX = "suggest/all/index.json";

/** The complete list for a prefix: `suggest/all/<hex code points>.json` (`suggest/all/.json` for the empty prefix). */
export function suggestLeafFile(prefix: string): string {
  return suggestFile(prefix).replace("suggest/", "suggest/all/");
}

/**
 * Splits normalized keys into prefixes whose complete lists hold at most `max` keys each: a prefix with more
 * is split by its next code point. Keys equal to a split prefix get a file of their own under that prefix.
 * Returns prefix → the indexes of its keys. Every key lands in exactly one prefix.
 */
export function suggestLeaves(keys: readonly string[], max: number = SUGGEST_LEAF_MAX): Map<string, number[]> {
  const points = keys.map((k) => Array.from(k));
  const leaves = new Map<string, number[]>();
  const split = (members: number[], depth: number, prefix: string) => {
    if (members.length <= max) {
      leaves.set(prefix, members);
      return;
    }
    const groups = new Map<string, number[]>();
    const ends: number[] = [];
    for (const i of members) {
      const ch = points[i]?.[depth];
      if (ch === undefined) {
        ends.push(i);
        continue;
      }
      let g = groups.get(ch);
      if (!g) groups.set(ch, (g = []));
      g.push(i);
    }
    if (ends.length > 0) leaves.set(prefix, ends);
    for (const [ch, g] of groups) split(g, depth + 1, prefix + ch);
  };
  split(
    keys.map((_, i) => i),
    0,
    "",
  );
  return leaves;
}

/** The longest prefix of `key` that has a complete list, or null (then the popular two-character file applies). */
export function suggestLeaf(key: string, leaves: ReadonlySet<string>): string | null {
  const points = Array.from(key);
  for (let n = points.length; n >= 0; n--) {
    const p = points.slice(0, n).join("");
    if (leaves.has(p)) return p;
  }
  return null;
}

/** Lookalike pool: each month as round(log1p(views) * POOL_SCALE) in a little-endian Uint16; POOL_MISSING = no data. */
export const POOL_SCALE = 3200;
export const POOL_MISSING = 0xffff;

/** One month for the pool. Views up to about 8e8 fit; more is clamped (no article comes close). */
export function poolEncode(views: number | null): number {
  if (views === null) return POOL_MISSING;
  return Math.min(POOL_MISSING - 1, Math.round(Math.log1p(views) * POOL_SCALE));
}

/** Approximate raw views back from a pool value, for score(); within a point of the exact score. */
export function poolDecode(value: number): number | null {
  return value === POOL_MISSING ? null : Math.expm1(value / POOL_SCALE);
}
