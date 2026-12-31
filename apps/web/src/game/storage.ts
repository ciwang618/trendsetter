import { DISPLAY_MAX, GUESS_LIMIT, type Curve, type IsoDate, type Lookalike, type PuzzleResponse } from "@trendsetter/core";
import { outcome, type Guess, type Progress } from "./reducer";

export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const PREFIX = "trendsetter:v1:";
export const progressKey = (date: IsoDate): string => PREFIX + date;

/** Saved progress for the puzzle, or null. Anything that fails to parse or validate is removed, never trusted. */
export function loadProgress(store: KeyValueStore, puzzle: PuzzleResponse): Progress | null {
  const key = progressKey(puzzle.date);
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return null; // storage blocked
  }
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = null;
  }
  const progress = parseProgress(value, puzzle.curve.length);
  if (!progress) {
    try {
      store.removeItem(key);
    } catch {
      // nothing to do
    }
  }
  return progress;
}

/** Forgets a game, for playing the demo again. */
export function clearProgress(store: KeyValueStore, date: IsoDate): void {
  try {
    store.removeItem(progressKey(date));
  } catch {
    // nothing to do
  }
}

export function saveProgress(store: KeyValueStore, date: IsoDate, progress: Progress): void {
  const saved: Progress = {
    guesses: progress.guesses,
    category: progress.category,
    letterHint: progress.letterHint,
    answer: progress.answer,
    lookalikes: progress.lookalikes,
    sessionId: progress.sessionId,
    resultSent: progress.resultSent,
  };
  try {
    store.setItem(progressKey(date), JSON.stringify(saved));
  } catch {
    // Full or blocked storage: the game still plays, it just won't survive a reload.
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isScore = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100;
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const orNull = <T>(v: unknown, ok: (v: unknown) => v is T): T | null | undefined =>
  v === null ? null : ok(v) ? v : undefined;

function parseCurve(v: unknown, length: number): Curve | null {
  if (!Array.isArray(v) || v.length !== length) return null;
  for (const x of v) {
    if (x !== null && !(typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= DISPLAY_MAX)) return null;
  }
  return v as Curve;
}

function parseGuess(v: unknown, length: number): Guess | null {
  if (!isObj(v)) return null;
  const { input, title, correct, score } = v;
  const curve = parseCurve(v.curve, length);
  if (!isText(input, 200) || !isText(title, 300) || typeof correct !== "boolean" || !isScore(score) || !curve) {
    return null;
  }
  return { input, title, correct, score, curve };
}

/** Extra fields (older saves kept a curve here) are dropped. */
function parseLookalike(v: unknown): Lookalike | null {
  if (!isObj(v) || !isText(v.title, 300) || !isScore(v.score)) return null;
  return { title: v.title, score: v.score };
}

const isString = (v: unknown): v is string => typeof v === "string";

/** Validates shape and consistency: a game that could not have been played is rejected whole. */
export function parseProgress(v: unknown, curveLength: number): Progress | null {
  if (!isObj(v) || !Array.isArray(v.guesses) || v.guesses.length > GUESS_LIMIT) return null;
  const guesses: Guess[] = [];
  for (const g of v.guesses) {
    const guess = parseGuess(g, curveLength);
    if (!guess) return null;
    guesses.push(guess);
  }
  const category = orNull(v.category, isString);
  const letterHint = orNull(v.letterHint, isString);
  const answer = orNull(v.answer, isString);
  const sessionId = v.sessionId;
  if (category === undefined || letterHint === undefined || answer === undefined) return null;
  if (!isText(sessionId, 64) || typeof v.resultSent !== "boolean") return null;

  let lookalikes: Lookalike[] | null = null;
  if (v.lookalikes !== null) {
    if (!Array.isArray(v.lookalikes)) return null;
    lookalikes = [];
    for (const l of v.lookalikes) {
      const lookalike = parseLookalike(l);
      if (!lookalike) return null;
      lookalikes.push(lookalike);
    }
  }

  const progress: Progress = { guesses, category, letterHint, answer, lookalikes, sessionId, resultSent: v.resultSent };
  const titles = new Set(guesses.map((g) => g.title));
  const correctAt = guesses.findIndex((g) => g.correct);
  const over = outcome(progress) !== "playing";
  const misses = guesses.length - (correctAt === -1 ? 0 : 1);
  const consistent =
    titles.size === guesses.length &&
    (correctAt === -1 || correctAt === guesses.length - 1) &&
    (guesses.length === 0) === (category === null) &&
    over === (answer !== null) &&
    over === (lookalikes !== null) &&
    // A pattern comes with the 2nd miss. Games saved under the old rule (pattern after 5) have none before.
    (letterHint === null || misses >= 2) &&
    (correctAt === -1 || guesses[correctAt]?.title === answer) &&
    (!progress.resultSent || over);
  return consistent ? progress : null;
}
