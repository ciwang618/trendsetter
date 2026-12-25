import { DEMO, localDate, type IsoDate } from "@trendsetter/core";
import type { Api } from "./api";

export { ApiFailure, type Api, type FailureCode } from "./api";

/** Dev only: `?date=YYYY-MM-DD` plays that day, with the mock's clock set to match. */
const devDate: IsoDate | null = import.meta.env.DEV
  ? new URLSearchParams(location.search).get("date")
  : null;

/** `?demo` plays the demo, in any build. */
const demo = new URLSearchParams(location.search).has("demo");

/** The puzzle to play: DEMO, or the player's local calendar date. */
export function puzzleDate(): IsoDate {
  return demo ? DEMO : (devDate ?? localDate());
}

// The mock and its curve data load as a separate chunk, outside the initial bundle budget.
const mock: Promise<Api> = import("./mock").then(({ createMockApi }) =>
  createMockApi({
    now: devDate ? () => Date.parse(`${devDate}T12:00:00Z`) : Date.now,
    latencyMs: 120,
  }),
);

/** Swap for the real client when the Worker exists; nothing else changes. */
export const api: Api = {
  puzzle: (date) => mock.then((m) => m.puzzle(date)),
  guess: (request) => mock.then((m) => m.guess(request)),
  result: (request) => mock.then((m) => m.result(request)),
  stats: (date) => mock.then((m) => m.stats(date)),
  suggest: (prefix) => mock.then((m) => m.suggest(prefix)),
};
