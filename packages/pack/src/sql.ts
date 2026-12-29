import type { CurveRow } from "./rows.ts";

/** D1's limit on one SQL statement. */
export const MAX_STATEMENT = 100_000;

export interface PuzzleRow {
  date: string;
  answerSlot: number;
  category: string;
  letterHint: string;
  lookalikes: readonly { slot: number; score: number }[];
}

function text(s: string): string {
  return `'${s.replaceAll("'", "''")}'`;
}

function blob(buffer: ArrayBuffer): string {
  return `X'${Buffer.from(buffer).toString("hex")}'`;
}

function checked(statement: string): string {
  const bytes = Buffer.byteLength(statement);
  if (bytes > MAX_STATEMENT) throw new Error(`statement of ${bytes} bytes exceeds D1's ${MAX_STATEMENT}`);
  return statement;
}

/** One statement per row, replacing what's there, so an import can be rerun safely. */
export function curveSql(row: CurveRow): string {
  return checked(
    `INSERT OR REPLACE INTO curve_buckets (bucket, views, meta) VALUES (${row.bucket}, ${blob(row.views)}, ${text(JSON.stringify(row.meta))});`,
  );
}

export function aliasSql(bucket: number, map: Record<string, number>): string {
  return checked(`INSERT OR REPLACE INTO alias_buckets (bucket, map) VALUES (${bucket}, ${text(JSON.stringify(map))});`);
}

export function puzzleSql(p: PuzzleRow): string {
  return checked(
    `INSERT OR REPLACE INTO puzzles (date, answer_slot, category, letter_hint, lookalikes) VALUES (${text(p.date)}, ${p.answerSlot}, ${text(p.category)}, ${text(p.letterHint)}, ${text(JSON.stringify(p.lookalikes))});`,
  );
}
