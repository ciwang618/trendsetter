import { localDate, type IsoDate } from "@trendsetter/core";
import type { Api } from "./api";
import { createMockApi } from "./mock";

export { ApiFailure, type Api, type FailureCode } from "./api";

/** Dev only: `?date=YYYY-MM-DD` plays that day, with the mock's clock set to match. */
const devDate: IsoDate | null = import.meta.env.DEV
  ? new URLSearchParams(location.search).get("date")
  : null;

/** The puzzle date: the player's local calendar date. */
export function today(): IsoDate {
  return devDate ?? localDate();
}

/** Swap for the real client when the Worker exists; nothing else changes. */
export const api: Api = createMockApi({
  now: devDate ? () => Date.parse(`${devDate}T12:00:00Z`) : Date.now,
  latencyMs: 120,
});
