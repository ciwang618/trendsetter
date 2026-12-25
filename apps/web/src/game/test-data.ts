import type { Curve, GuessResponse, PuzzleResponse } from "@trendsetter/core";

/** Small hand-made puzzle for reducer and storage tests. */
export const CURVE: Curve = [null, 0, 500, 1000, 250];

export const PUZZLE: PuzzleResponse = { number: 11, date: "2027-01-11", t0: 2016 * 12, curve: CURVE };

export const miss = (title: string, score = 40, extra: Partial<GuessResponse> = {}): GuessResponse => ({
  status: "ok",
  title,
  correct: false,
  score,
  curve: CURVE,
  category: "TV series",
  ...extra,
});

export const LOOKALIKES = [1, 2, 3, 4, 5].map((i) => ({ title: `Alike ${i}`, score: 90 - i, curve: CURVE }));

export const hit = (title: string): GuessResponse => ({
  status: "ok",
  title,
  correct: true,
  score: 100,
  curve: CURVE,
  category: "TV series",
  answer: title,
  lookalikes: LOOKALIKES,
});
