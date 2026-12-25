import type {
  GuessRequest,
  GuessResponse,
  IsoDate,
  PuzzleResponse,
  ResultRequest,
  StatsResponse,
} from "@trendsetter/core";

export type FailureCode = "bad_date" | "bad_request" | "network";

/** Every rejected API call rejects with this. */
export class ApiFailure extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode) {
    super(code);
    this.name = "ApiFailure";
    this.code = code;
  }
}

/** The only way components reach the network. The mock and the real client both implement it. */
export interface Api {
  puzzle(date: IsoDate): Promise<PuzzleResponse>;
  guess(request: GuessRequest): Promise<GuessResponse>;
  result(request: ResultRequest): Promise<void>;
  stats(date: IsoDate): Promise<StatsResponse>;
  /** Autocomplete shard for the first two normalized characters: up to 200 titles, most viewed first. */
  suggest(prefix: string): Promise<string[]>;
}
