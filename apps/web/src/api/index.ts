import { DEMO, localDate, puzzleNumber, type IsoDate } from "@trendsetter/core";
import type { Api } from "./api";

export { ApiFailure, type Api, type FailureCode } from "./api";

/**
 * Which API: `VITE_API=mock` or `http`. Defaults to the mock in dev (`pnpm dev`, browser tests) and the
 * real Worker in builds. Replaced at build time, so a production build carries no mock code or data.
 */
const useMock = import.meta.env.VITE_API ? import.meta.env.VITE_API === "mock" : import.meta.env.DEV;

/** Mock only: `?date=YYYY-MM-DD` plays that day, with the mock's clock set to match. */
const devDate: IsoDate | null =
  import.meta.env.DEV && useMock ? new URLSearchParams(location.search).get("date") : null;

/** `?demo` plays the demo, in any build. */
const demo = new URLSearchParams(location.search).has("demo");

/**
 * `/archive/YYYY-MM-DD` plays a past day: from EPOCH up to yesterday in the player's calendar.
 * Anything else (today, the future, nonsense) plays today's puzzle instead.
 */
export function archivePath(pathname: string, today: IsoDate): IsoDate | null {
  const date = /^\/archive\/(\d{4}-\d{2}-\d{2})\/?$/.exec(pathname)?.[1];
  return date && puzzleNumber(date) !== null && date < today ? date : null;
}

/** The player's calendar date (in dev with the mock, the `?date=` it is pinned to). */
export function playerToday(): IsoDate {
  return devDate ?? localDate();
}

/** The past day being played from the archive, or null. */
export const archiveDate: IsoDate | null = demo ? null : archivePath(location.pathname, playerToday());

/** The puzzle to play: DEMO, an archive day, or the player's local calendar date. */
export function puzzleDate(): IsoDate {
  return demo ? DEMO : (archiveDate ?? playerToday());
}

// Either implementation loads as its own chunk, outside the initial bundle budget.
const impl: Promise<Api> = useMock
  ? import("./mock").then(({ createMockApi }) =>
      createMockApi({
        now: devDate ? () => Date.parse(`${devDate}T12:00:00Z`) : Date.now,
        latencyMs: 120,
      }),
    )
  : import("./http").then(({ createHttpApi }) => createHttpApi());

/** The only way components reach the network. */
export const api: Api = {
  puzzle: (date) => impl.then((m) => m.puzzle(date)),
  guess: (request) => impl.then((m) => m.guess(request)),
  result: (request) => impl.then((m) => m.result(request)),
  stats: (date) => impl.then((m) => m.stats(date)),
  archive: (month) => impl.then((m) => m.archive(month)),
  suggest: (prefix) => impl.then((m) => m.suggest(prefix)),
  suggestIndex: () => impl.then((m) => m.suggestIndex()),
  suggestList: (prefix) => impl.then((m) => m.suggestList(prefix)),
  resolve: (input) => impl.then((m) => m.resolve(input)),
};
