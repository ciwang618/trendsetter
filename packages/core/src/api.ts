// "YYYY-MM-DD" 
export type IsoDate = string;

/** One value per month starting at t0; null means no data that month. */
export type Curve = (number | null)[];

export interface PuzzleResponse {
  /** Days since EPOCH + 1; DEMO_NUMBER (0) for the demo. */
  number: number;
  /** The puzzle date, or DEMO. */
  date: IsoDate;
  /** Month index of curve[0]: year * 12 + (month - 1). */
  t0: number;
  /** Scaled to 0–1000 for drawing. Never the raw views, the answer or the category. */
  curve: Curve;
}

export interface GuessRequest {
  /** The puzzle date, or DEMO. */
  date: IsoDate;
  input: string;
  guessNumber: number; // 6 guesses total
}

/** Precomputed in curation; titles and scores only, no curves. */
export interface Lookalike {
  title: string;
  score: number;
}

export type GuessResponse =
  | { status: "not_found" }
  | {
      status: "ok";
      title: string;
      correct: boolean;
      score: number;
      curve: Curve;
      /** The answer's category, e.g. "TV series". Revealed from the first scored guess. */
      category: string;
      /** Only after the 5th miss. */
      letterHint?: string;
      /** Only on a solve or the 6th guess. */
      answer?: string;
      lookalikes?: Lookalike[];
    };

export interface ResultRequest {
  date: IsoDate;
  sessionId: string;
  solvedIn: number | null;
  bestScore: number;
  misses: string[];
}

export interface StatsResponse {
  /** Index 0–5: solved in 1–6 guesses. Index 6: not solved. */
  outcomes: number[];
  topMisses: { title: string; count: number }[];
}

/** GET /api/resolve?q=: what a typed guess counts as, without using a guess or revealing anything. */
export type ResolveResponse = { status: "ok"; title: string } | { status: "not_found" };

/** GET /api/archive?month=YYYY-MM: the month's days that have a puzzle, oldest first. */
export interface ArchiveResponse {
  month: string;
  days: { date: IsoDate; number: number }[];
}

export interface ApiError {
  /** forbidden: admin endpoints only. */
  error: "bad_date" | "bad_request" | "forbidden";
  /** Admin endpoints: why a save was refused, for the form. */
  reason?: string;
}