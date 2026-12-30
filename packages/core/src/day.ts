import type { IsoDate } from "./api.ts";

/** Day of puzzle #1. Set before launch. */
export const EPOCH: IsoDate = "2026-12-30";

/** Sent in place of a date for the demo: one fixed puzzle, any day, never in results or stats. */
export const DEMO = "demo";
/** Puzzle number of the demo. */
export const DEMO_NUMBER = 0;
/** The demo's answer (display title) and category. Neither it nor its lookalikes is ever a daily answer. */
export const DEMO_TITLE = "Halloween";
export const DEMO_CATEGORY = "Holiday";

const DAY_MS = 86_400_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Days since 1970-01-01 for a real calendar date, otherwise null. */
export function dayIndex(date: string): number | null {
  if (!ISO_DATE.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  // Rejects dates like 2026-02-31 instead of rolling them into March.
  if (new Date(ms).toISOString().slice(0, 10) !== date) return null;
  return ms / DAY_MS;
}

/** Puzzle number for a date, or null if invalid or before the epoch. */
export function puzzleNumber(date: string): number | null {
  const d = dayIndex(date);
  const e = dayIndex(EPOCH);
  if (d === null || e === null || d < e) return null;
  return d - e + 1;
}

/** The player's local calendar date. */
export function localDate(now: Date = new Date()): IsoDate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Server rule: accept dates within one day of the server's UTC date. */
export function isServableDate(date: string, nowMs: number = Date.now()): boolean {
  const d = dayIndex(date);
  if (d === null) return false;
  return Math.abs(d - Math.floor(nowMs / DAY_MS)) <= 1;
}
/** Archive rule: any puzzle from EPOCH up to one day after the server's UTC date can be played. */
export function isArchiveDate(date: string, nowMs: number = Date.now()): boolean {
  const d = dayIndex(date);
  const e = dayIndex(EPOCH);
  if (d === null || e === null) return false;
  return d >= e && d <= Math.floor(nowMs / DAY_MS) + 1;
}

/**
 * The archive dates in a month ("YYYY-MM"): first and last, clipped to EPOCH and to one day after the
 * server's UTC date. Null for a malformed month or one with no archive dates.
 */
export function archiveRange(month: string, nowMs: number = Date.now()): [IsoDate, IsoDate] | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null;
  const first = dayIndex(`${month}-01`);
  const e = dayIndex(EPOCH);
  if (first === null || e === null) return null;
  const d = new Date(first * DAY_MS);
  const last = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0) / DAY_MS;
  const from = Math.max(first, e);
  const to = Math.min(last, Math.floor(nowMs / DAY_MS) + 1);
  if (from > to) return null;
  const iso = (i: number) => new Date(i * DAY_MS).toISOString().slice(0, 10);
  return [iso(from), iso(to)];
}

/** The calendar date `days` after `date` (negative for before), or null if `date` is invalid. */
export function addDays(date: string, days: number): IsoDate | null {
  const d = dayIndex(date);
  return d === null ? null : new Date((d + days) * DAY_MS).toISOString().slice(0, 10);
}
