import type { Curve, IsoDate } from "./api.ts";
import { dayIndex, isArchiveDate } from "./day.ts";

/** Answers need at least this many months of data. */
export const MIN_ANSWER_MONTHS = 24;
/** Lookalikes per puzzle. */
export const LOOKALIKE_COUNT = 5;
/** Difficulty, when set: 1 (easy) to 5 (hard). */
export const MAX_DIFFICULTY = 5;
/** Longest range GET /api/admin/puzzles returns. */
export const MAX_ADMIN_RANGE_DAYS = 120;

const DAY_MS = 86_400_000;

/**
 * A date's puzzle can be changed only before anyone can play it: a date counts as started one day before
 * its UTC date (the earliest time zones), so today's, tomorrow's and past puzzles are read-only.
 */
export function isEditableDate(date: string, nowMs: number = Date.now()): boolean {
  const d = dayIndex(date);
  return d !== null && d > Math.floor(nowMs / DAY_MS) + 1;
}

/**
 * A started day (from EPOCH up to tomorrow) that has no puzzle yet can still be filled: players there
 * only see "no puzzle", so nobody's game changes. A puzzle that exists stays as it is.
 */
export function isFillableDate(date: string, nowMs: number = Date.now()): boolean {
  return !isEditableDate(date, nowMs) && isArchiveDate(date, nowMs);
}

/** Months with data in a raw curve. */
export function monthsOfData(curve: Readonly<Curve>): number {
  let n = 0;
  for (const v of curve) if (v !== null) n++;
  return n;
}

/** GET /api/admin/page?q= */
export interface AdminPage {
  slot: number;
  title: string;
  /** Raw monthly views from t0. */
  curve: Curve;
  t0: number;
  months: number;
  /** Months whose views were bot-corrected. */
  botMonths: number;
  /** The date this page is already the answer for, or null. */
  usedOn: IsoDate | null;
}

/** One scheduled puzzle, as the admin sees it. */
export interface AdminPuzzle {
  date: IsoDate;
  answerSlot: number;
  answer: string;
  category: string;
  difficulty: number | null;
  letterHint: string;
  lookalikes: { slot: number; title: string; score: number }[];
  editable: boolean;
}

/** PUT /api/admin/puzzles/:date body. Lookalike scores are recomputed by the Worker from exact curves. */
export interface AdminPuzzleRequest {
  answerSlot: number;
  category: string;
  difficulty: number | null;
  letterHint: string;
  lookalikeSlots: number[];
}

function isSlot(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 2 ** 31;
}

function shortText(v: unknown, max: number): v is string {
  return typeof v === "string" && v.trim().length > 0 && v.length <= max;
}

/** A well-formed puzzle save, or null. Rules that need the data (months, reuse) are the Worker's. */
export function parseAdminPuzzleRequest(body: unknown): AdminPuzzleRequest | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { answerSlot, category, difficulty, letterHint, lookalikeSlots } = body as Record<string, unknown>;
  if (!isSlot(answerSlot) || !shortText(category, 60) || !shortText(letterHint, 300)) return null;
  if (
    difficulty !== null &&
    !(typeof difficulty === "number" && Number.isInteger(difficulty) && difficulty >= 1 && difficulty <= MAX_DIFFICULTY)
  ) {
    return null;
  }
  if (!Array.isArray(lookalikeSlots) || lookalikeSlots.length !== LOOKALIKE_COUNT || !lookalikeSlots.every(isSlot)) return null;
  const slots = lookalikeSlots as number[];
  if (new Set(slots).size !== slots.length || slots.includes(answerSlot)) return null;
  return { answerSlot, category: category.trim(), difficulty, letterHint, lookalikeSlots: slots };
}
