import { GUESS_LIMIT, addDays, dayIndex, type IsoDate } from "@trendsetter/core";
import type { KeyValueStore } from "./storage";

/**
 * The player's finished games: date → guesses to solve (1–6), or 0 for not solved.
 * Kept small and updated once per game, so stats never re-read every day's full progress.
 */
export type History = Record<IsoDate, number>;

export const HISTORY_KEY = "trendsetter:v1:history";
/** Games played from the archive, after their day: they count in totals, never in streaks. */
export const ARCHIVE_HISTORY_KEY = "trendsetter:v1:archive-history";

export interface Histories {
  /** Games played on their own day. */
  daily: History;
  archive: History;
}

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

function read(store: KeyValueStore | null, key: string): History {
  try {
    return parseHistory(store?.getItem(key) ?? null);
  } catch {
    return {}; // blocked storage: stats from this game alone
  }
}

/** Both histories, for the archive screen. */
export function loadHistories(store: KeyValueStore | null): Histories {
  return { daily: read(store, HISTORY_KEY), archive: read(store, ARCHIVE_HISTORY_KEY) };
}

/** Records a finished game (in the archive history if played after its day) and returns both. Idempotent. */
export function recordGame(
  store: KeyValueStore | null,
  date: IsoDate,
  solvedIn: number | null,
  fromArchive = false,
): Histories {
  const histories = loadHistories(store);
  const which = fromArchive ? "archive" : "daily";
  const value = solvedIn ?? 0;
  // A day already played on its own day stays there.
  if (fromArchive && date in histories.daily) return histories;
  if (histories[which][date] !== value) {
    histories[which] = { ...histories[which], [date]: value };
    try {
      store?.setItem(fromArchive ? ARCHIVE_HISTORY_KEY : HISTORY_KEY, JSON.stringify(histories[which]));
    } catch {
      // full or blocked: still shown for this session
    }
  }
  return histories;
}

/** Totals over both histories; streaks over games played on their own day only. */
export function summarize({ daily: history, archive }: Histories, today: IsoDate): Summary {
  const distribution: number[] = Array.from({ length: GUESS_LIMIT }, () => 0);
  let played = 0;
  let won = 0;
  for (const n of [...Object.values(history), ...Object.values(archive)]) {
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
