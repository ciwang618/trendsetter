import type {
  ArchiveResponse,
  GuessRequest,
  GuessResponse,
  IsoDate,
  PuzzleResponse,
  ResolveResponse,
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
  /** The month's ("YYYY-MM") days that have a puzzle, oldest first. */
  archive(month: string): Promise<ArchiveResponse>;
  /** Autocomplete shard for the first two normalized characters: up to 200 titles, alphabetical. */
  suggest(prefix: string): Promise<string[]>;
  /** The normalized prefixes that have a complete list (see suggestLeaves in core). */
  suggestIndex(): Promise<string[]>;
  /** Every title under a prefix from the index, alphabetical. */
  suggestList(prefix: string): Promise<string[]>;
  /** What a typed guess counts as, without using a guess. */
  resolve(input: string): Promise<ResolveResponse>;
}
