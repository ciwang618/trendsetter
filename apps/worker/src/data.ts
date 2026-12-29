import { CURVES_PER_ROW, curveRow, decodeCurve, type Curve, type SlotMeta } from "@trendsetter/core";

export interface PuzzleRow {
  answer_slot: number;
  category: string;
  letter_hint: string;
  lookalikes: string;
}

/** Everything a guess needs about a day's puzzle, built from two primary-key reads. */
export interface Puzzle {
  answerSlot: number;
  answerTitle: string;
  answerViews: Curve;
  category: string;
  letterHint: string;
  lookalikes: { slot: number; score: number }[];
}

interface CurveRow {
  /** D1 returns blobs as byte arrays. */
  views: number[] | ArrayBuffer;
  meta: string;
}

function bytes(v: number[] | ArrayBuffer): Uint8Array {
  return v instanceof ArrayBuffer ? new Uint8Array(v) : Uint8Array.from(v);
}

// Per-isolate cache: a guess reads its puzzle from memory after the first request for that date.
// Entries expire so an import or an admin edit shows up within minutes.
const TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 16;
const puzzles = new Map<string, { at: number; puzzle: Promise<Puzzle | null> }>();

export function getPuzzle(db: D1Database, date: string, nowMs: number): Promise<Puzzle | null> {
  const hit = puzzles.get(date);
  if (hit && nowMs - hit.at < TTL_MS) return hit.puzzle;
  const puzzle = loadPuzzle(db, date).catch((e: unknown) => {
    puzzles.delete(date);
    throw e;
  });
  if (puzzles.size >= MAX_ENTRIES) puzzles.clear();
  puzzles.set(date, { at: nowMs, puzzle });
  return puzzle;
}

/** For tests: forget cached puzzles. */
export function clearPuzzleCache(): void {
  puzzles.clear();
}

async function loadPuzzle(db: D1Database, date: string): Promise<Puzzle | null> {
  const row = await db
    .prepare("SELECT answer_slot, category, letter_hint, lookalikes FROM puzzles WHERE date = ?")
    .bind(date)
    .first<PuzzleRow>();
  if (!row) return null;
  const page = await readSlot(db, row.answer_slot);
  if (!page) return null;
  return {
    answerSlot: row.answer_slot,
    answerTitle: page.title,
    answerViews: page.views,
    category: row.category,
    letterHint: row.letter_hint,
    lookalikes: parseLookalikes(row.lookalikes),
  };
}

function parseLookalikes(text: string): { slot: number; score: number }[] {
  const raw: unknown = JSON.parse(text);
  if (!Array.isArray(raw)) return [];
  const out: { slot: number; score: number }[] = [];
  for (const v of raw) {
    if (typeof v === "object" && v !== null && "slot" in v && "score" in v) {
      const { slot, score } = v as { slot: unknown; score: unknown };
      if (typeof slot === "number" && typeof score === "number") out.push({ slot, score });
    }
  }
  return out;
}

/**
 * One curve row by primary key: the slot's raw views and title, or null if the slot holds no page.
 * SQLite slices the slot's own bytes out of the blob (M from the blob's length, as the layout requires),
 * so about 0.5 KB crosses the wire instead of the whole 34 KB row.
 */
export async function readSlot(db: D1Database, slot: number): Promise<{ title: string; views: Curve } | null> {
  const stride = `(length(views) / ${CURVES_PER_ROW})`;
  const row = await db
    .prepare(`SELECT substr(views, ? * ${stride} + 1, ${stride}) AS views, meta FROM curve_buckets WHERE bucket = ?`)
    .bind(slot % CURVES_PER_ROW, curveRow(slot))
    .first<CurveRow>();
  if (!row) return null;
  const meta = (JSON.parse(row.meta) as SlotMeta[])[slot % CURVES_PER_ROW];
  if (!meta) return null;
  return { title: meta.title, views: decodeCurve(bytes(row.views)) };
}

/** Titles for several slots, reading only the meta column of their rows, in one query. */
export async function readTitles(db: D1Database, slots: readonly number[]): Promise<Map<number, string>> {
  const rows = [...new Set(slots.map(curveRow))];
  const titles = new Map<number, string>();
  if (rows.length === 0) return titles;
  const { results } = await db
    .prepare(`SELECT bucket, meta FROM curve_buckets WHERE bucket IN (${rows.map(() => "?").join(",")})`)
    .bind(...rows)
    .all<{ bucket: number; meta: string }>();
  const byRow = new Map(results.map((r) => [r.bucket, JSON.parse(r.meta) as SlotMeta[]]));
  for (const slot of slots) {
    const title = byRow.get(curveRow(slot))?.[slot % CURVES_PER_ROW]?.title;
    if (title) titles.set(slot, title);
  }
  return titles;
}

/** The slot a normalized key resolves to, from its alias row, or null. */
export async function resolve(db: D1Database, bucket: number, key: string): Promise<number | null> {
  const row = await db.prepare("SELECT map FROM alias_buckets WHERE bucket = ?").bind(bucket).first<{ map: string }>();
  if (!row) return null;
  const slot = (JSON.parse(row.map) as Record<string, number>)[key];
  return typeof slot === "number" ? slot : null;
}
