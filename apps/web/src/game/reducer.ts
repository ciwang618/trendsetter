import {
  GUESS_LIMIT,
  normalize,
  type Curve,
  type GuessResponse,
  type IsoDate,
  type Lookalike,
  type PuzzleResponse,
  type ResultRequest,
} from "@trendsetter/core";

export interface Guess {
  /** What the player typed. */
  input: string;
  /** The canonical title it resolved to. */
  title: string;
  correct: boolean;
  score: number;
  curve: Curve;
}

/** Everything about a day's game that is saved and restored. */
export interface Progress {
  guesses: Guess[];
  category: string | null;
  /** The newest letter pattern, from the 2nd miss; earlier steps are lower levels of it. */
  letterHint: string | null;
  answer: string | null;
  lookalikes: Lookalike[] | null;
  /** Random per device per day; the key that makes /api/result idempotent. */
  sessionId: string;
  resultSent: boolean;
}

export interface Game extends Progress {
  puzzle: PuzzleResponse;
}

export type Notice = "not_found" | "already_guessed" | "network";

export type State =
  | { phase: "loading" }
  | { phase: "error" }
  | {
      phase: "ready";
      game: Game;
      pending: boolean;
      notice: Notice | null;
      /** Guess number added by the latest reply in this session, for its draw-in; null after a load. */
      fresh: number | null;
    };

export type Action =
  | { type: "loaded"; puzzle: PuzzleResponse; saved: Progress | null; sessionId: string }
  | { type: "loadFailed" }
  | { type: "retried" }
  | { type: "submitted" }
  | { type: "resolved"; date: IsoDate; guessNumber: number; input: string; response: GuessResponse }
  | { type: "rejected"; notice: Notice }
  | { type: "noticeCleared" }
  | { type: "resultSent" };

export const initialState: State = { phase: "loading" };

export type Outcome = "playing" | "solved" | "failed";

export function outcome(game: Progress): Outcome {
  if (game.guesses.some((g) => g.correct)) return "solved";
  return game.guesses.length >= GUESS_LIMIT ? "failed" : "playing";
}

/** True if the input matches what was typed or resolved before, so it needn't go to the server. */
export function guessedBefore(game: Progress, input: string): boolean {
  const key = normalize(input);
  return game.guesses.some((g) => normalize(g.input) === key || normalize(g.title) === key);
}

/** The highest-scoring miss; the earliest on a tie. */
export function closestMiss(game: Progress): Guess | null {
  let best: Guess | null = null;
  for (const g of game.guesses) if (!g.correct && (!best || g.score > best.score)) best = g;
  return best;
}

/** The one /api/result write for a finished game, or null while it is still being played. */
export function resultRequest(game: Game): ResultRequest | null {
  const o = outcome(game);
  if (o === "playing") return null;
  const misses = game.guesses.filter((g) => !g.correct);
  return {
    date: game.puzzle.date,
    sessionId: game.sessionId,
    solvedIn: o === "solved" ? game.guesses.length : null,
    bestScore: closestMiss(game)?.score ?? 0,
    misses: misses.map((g) => g.title),
  };
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "loaded": {
      const progress: Progress = action.saved ?? {
        guesses: [],
        category: null,
        letterHint: null,
        answer: null,
        lookalikes: null,
        sessionId: action.sessionId,
        resultSent: false,
      };
      return {
        phase: "ready",
        game: { ...progress, puzzle: action.puzzle },
        pending: false,
        notice: null,
        fresh: null,
      };
    }
    case "loadFailed":
      return state.phase === "loading" ? { phase: "error" } : state;
    case "retried":
      return state.phase === "error" ? { phase: "loading" } : state;
    case "submitted":
      if (state.phase !== "ready" || state.pending || outcome(state.game) !== "playing") return state;
      return { ...state, pending: true, notice: null };
    case "rejected":
      if (state.phase !== "ready") return state;
      return { ...state, pending: false, notice: action.notice };
    case "noticeCleared":
      if (state.phase !== "ready" || state.notice === null) return state;
      return { ...state, notice: null };
    case "resultSent":
      if (state.phase !== "ready" || state.game.resultSent) return state;
      return { ...state, game: { ...state.game, resultSent: true } };
    case "resolved":
      return resolve(state, action);
  }
}

function resolve(state: State, action: Extract<Action, { type: "resolved" }>): State {
  if (state.phase !== "ready") return state;
  const { game } = state;
  // A late reply for another day or another guess changes nothing.
  if (
    action.date !== game.puzzle.date ||
    action.guessNumber !== game.guesses.length + 1 ||
    outcome(game) !== "playing"
  ) {
    return state;
  }
  const r = action.response;
  if (r.status === "not_found") return { ...state, pending: false, notice: "not_found" };
  // Compared by canonical title. Whatever else this reply carries (hint, answer) is dropped.
  if (game.guesses.some((g) => g.title === r.title)) {
    return { ...state, pending: false, notice: "already_guessed" };
  }
  const guess: Guess = { input: action.input, title: r.title, correct: r.correct, score: r.score, curve: r.curve };
  return {
    ...state,
    pending: false,
    notice: null,
    fresh: game.guesses.length + 1,
    game: {
      ...game,
      guesses: [...game.guesses, guess],
      category: r.category,
      // Each hint step replaces the last; the client derives earlier steps from it (letterPattern levels).
      letterHint: r.letterHint ?? game.letterHint,
      answer: r.answer ?? game.answer,
      lookalikes: r.lookalikes ?? game.lookalikes,
    },
  };
}
