import { EPOCH, type ArchiveResponse, type IsoDate } from "@trendsetter/core";
import type { Histories } from "../game/history";

/** "YYYY-MM" of a date. */
export const monthOf = (date: IsoDate): string => date.slice(0, 7);

/** The month `n` months after "YYYY-MM" (negative for before). */
export function shiftMonth(month: string, n: number): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

const LABEL = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "december 2026". */
export function monthLabel(month: string): string {
  const [y = 0, m = 1] = month.split("-").map(Number);
  return LABEL.format(new Date(Date.UTC(y, m - 1, 1))).toLowerCase();
}

/** The months the archive can show: from EPOCH's to the player's current one. */
export function monthBounds(today: IsoDate): [string, string] {
  return [monthOf(EPOCH), monthOf(today)];
}

/** A month query parameter if it's within bounds, else the current month. */
export function pickMonth(param: string | null, today: IsoDate): string {
  const [first, last] = monthBounds(today);
  return param && /^\d{4}-\d{2}$/.test(param) && param >= first && param <= last ? param : last;
}

export type DayState =
  | { kind: "open" }
  | { kind: "playing" }
  | { kind: "won"; guesses: number }
  | { kind: "lost" };

export interface ArchiveDay {
  date: IsoDate;
  number: number;
  today: boolean;
  state: DayState;
}

/**
 * The month's days with a puzzle, up to the player's today, with how each went for this player.
 * `inProgress` says whether a day has saved, unfinished progress; it's asked only for days not in history.
 */
export function archiveDays(
  response: ArchiveResponse,
  today: IsoDate,
  histories: Histories,
  inProgress: (date: IsoDate) => boolean,
): ArchiveDay[] {
  return response.days
    .filter((d) => d.date <= today)
    .map(({ date, number }) => {
      const n = histories.daily[date] ?? histories.archive[date];
      let state: DayState;
      if (n !== undefined) state = n > 0 ? { kind: "won", guesses: n } : { kind: "lost" };
      else state = inProgress(date) ? { kind: "playing" } : { kind: "open" };
      return { date, number, today: date === today, state };
    });
}
