import { GUESS_LIMIT, addDays, dayIndex, type IsoDate } from "@trendsetter/core";
import type { KeyValueStore } from "./storage";

/**
 * The player's finished games: date → guesses to solve (1–6), or 0 for not solved.
 * Kept small and updated once per game, so stats never re-read every day's full progress.
 */
export type History = Record<IsoDate, number>;

export const HISTORY_KEY = "trendsetter:v1:history";

export interface Summary {
  played: number;
  won: number;
  /** Consecutive solved days ending today, or yesterday if today isn't finished. */
  streak: number;
  maxStreak: number;
  /** Index 0–5: solved in 1–6. */
  distribution: number[];
}

/** Valid entries only; anything else is dropped. */
export function parseHistory(raw: string | null): History {
  if (raw === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const out: History = {};
  for (const [date, n] of Object.entries(value)) {
    if (dayIndex(date) !== null && Number.isInteger(n) && n >= 0 && n <= GUESS_LIMIT) out[date] = n;
  }
  return out;
}

/** Records a finished game in stored history and returns it. Idempotent. */
export function recordGame(store: KeyValueStore | null, date: IsoDate, solvedIn: number | null): History {
  let history: History = {};
  try {
    history = parseHistory(store?.getItem(HISTORY_KEY) ?? null);
  } catch {
    // blocked storage: stats from this game alone
  }
  const value = solvedIn ?? 0;
  if (history[date] !== value) {
    history = { ...history, [date]: value };
    try {
      store?.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      // full or blocked: still shown for this session
    }
  }
  return history;
}

export function summarize(history: History, today: IsoDate): Summary {
  const distribution: number[] = Array.from({ length: GUESS_LIMIT }, () => 0);
  let played = 0;
  let won = 0;
  for (const n of Object.values(history)) {
    played++;
    if (n > 0) {
      won++;
      distribution[n - 1] = (distribution[n - 1] ?? 0) + 1;
    }
  }

  const solved = (d: IsoDate | null) => d !== null && (history[d] ?? 0) > 0;
  let day: IsoDate | null = today in history ? today : addDays(today, -1);
  let streak = 0;
  while (solved(day)) {
    streak++;
    day = day === null ? null : addDays(day, -1);
  }

  let maxStreak = 0;
  let run = 0;
  let prev: number | null = null;
  for (const date of Object.keys(history).sort()) {
    const d = dayIndex(date);
    if (d === null) continue;
    // A failed day sets run to 0, so the day after it starts again at 1.
    run = (history[date] ?? 0) > 0 ? (prev !== null && d === prev + 1 ? run + 1 : 1) : 0;
    maxStreak = Math.max(maxStreak, run);
    prev = d;
  }
  return { played, won, streak, maxStreak, distribution };
}
