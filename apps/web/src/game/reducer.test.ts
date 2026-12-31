import { letterPattern } from "@trendsetter/core";
import type { GuessResponse } from "@trendsetter/core";
import { describe, expect, it } from "vitest";
import { CURVE, LOOKALIKES, PUZZLE, hit, miss } from "./test-data";
import {
  closestMiss,
  guessedBefore,
  initialState,
  outcome,
  reducer,
  resultRequest,
  type Action,
  type Game,
  type State,
} from "./reducer";

const loaded = reducer(initialState, { type: "loaded", puzzle: PUZZLE, saved: null, sessionId: "s1" });

function game(state: State): Game {
  if (state.phase !== "ready") throw new Error(`phase ${state.phase}`);
  return state.game;
}

/** Submit and resolve one guess the way the app does. */
function play(state: State, input: string, response: GuessResponse): State {
  const n = game(state).guesses.length + 1;
  const sent = reducer(state, { type: "submitted" });
  return reducer(sent, { type: "resolved", date: PUZZLE.date, guessNumber: n, input, response });
}

function playAll(state: State, responses: [string, GuessResponse][]): State {
  return responses.reduce((s, [input, r]) => play(s, input, r), state);
}

const FIVE_MISSES: [string, GuessResponse][] = [1, 2, 3, 4, 5].map((i) => [
  `typed ${i}`,
  miss(`Miss ${i}`, i * 10, i >= 2 ? { letterHint: letterPattern("Wednesday (TV series)", i - 2) } : {}),
]);

describe("reducer", () => {
  it("loads a fresh game", () => {
    expect(loaded).toMatchObject({ phase: "ready", pending: false, notice: null, fresh: null });
    expect(game(loaded)).toMatchObject({ guesses: [], category: null, sessionId: "s1", resultSent: false });
  });

  it("restores saved progress over a fresh one", () => {
    const saved = { ...game(play(loaded, "a", miss("A"))), sessionId: "old" };
    const s = reducer(initialState, { type: "loaded", puzzle: PUZZLE, saved, sessionId: "new" });
    expect(game(s).guesses).toHaveLength(1);
    expect(game(s).sessionId).toBe("old");
  });

  it("goes to error only from loading", () => {
    expect(reducer(initialState, { type: "loadFailed" })).toEqual({ phase: "error" });
    expect(reducer(loaded, { type: "loadFailed" })).toBe(loaded);
  });

  it("goes back to loading on a retry after an error", () => {
    expect(reducer({ phase: "error" }, { type: "retried" })).toEqual({ phase: "loading" });
    expect(reducer(loaded, { type: "retried" })).toBe(loaded);
  });

  it("marks a guess in flight and ignores a second submit", () => {
    const sent = reducer(loaded, { type: "submitted" });
    expect(sent).toMatchObject({ pending: true });
    expect(reducer(sent, { type: "submitted" })).toBe(sent);
  });

  it("records a miss with its score and reveals the category", () => {
    const s = play(loaded, "stranger things", miss("Stranger Things", 3));
    expect(s).toMatchObject({ pending: false, notice: null });
    expect(game(s).guesses).toEqual([
      { input: "stranger things", title: "Stranger Things", correct: false, score: 3, curve: CURVE },
    ]);
    expect(game(s).category).toBe("TV series");
    expect(outcome(game(s))).toBe("playing");
    expect(s).toMatchObject({ fresh: 1 });
    expect(play(s, "zzz", { status: "not_found" })).toMatchObject({ fresh: 1 });
  });

  it("does not use a guess for input that resolves to nothing", () => {
    const s = play(loaded, "zzz", { status: "not_found" });
    expect(s).toMatchObject({ pending: false, notice: "not_found" });
    expect(game(s).guesses).toHaveLength(0);
    expect(game(s).category).toBeNull();
  });

  it("does not use a guess for an article already guessed, and drops what the reply reveals", () => {
    const four = playAll(loaded, FIVE_MISSES.slice(0, 4));
    const s = play(four, "another spelling", miss("Miss 1", 10, { letterHint: "x", answer: "X", lookalikes: LOOKALIKES }));
    expect(s).toMatchObject({ notice: "already_guessed" });
    expect(game(s).guesses).toHaveLength(4);
    expect(game(s).letterHint).toBe(letterPattern("Wednesday (TV series)", 2));
    expect(game(s).answer).toBeNull();
  });

  it("keeps the newest letter pattern, through the last guess", () => {
    expect(game(playAll(loaded, FIVE_MISSES.slice(0, 1))).letterHint).toBeNull();
    expect(game(playAll(loaded, FIVE_MISSES.slice(0, 2))).letterHint).toBe("_________ (__ ______)");
    const s = playAll(loaded, FIVE_MISSES);
    expect(game(s).letterHint).toBe("wed______ (t_ ser___)");
    expect(game(play(s, "six", miss("Miss 6"))).letterHint).toBe("wed______ (t_ ser___)");
  });

  it("ends solved on a correct guess, with answer and lookalikes", () => {
    const s = play(play(loaded, "a", miss("A")), "wednesday", hit("Wednesday (TV series)"));
    const g = game(s);
    expect(outcome(g)).toBe("solved");
    expect(g.answer).toBe("Wednesday (TV series)");
    expect(g.lookalikes).toEqual(LOOKALIKES);
    expect(reducer(s, { type: "submitted" })).toBe(s);
  });

  it("ends failed after six misses", () => {
    const s = play(playAll(loaded, FIVE_MISSES), "six", miss("Miss 6", 5, { answer: "W", lookalikes: LOOKALIKES }));
    expect(outcome(game(s))).toBe("failed");
    expect(game(s).answer).toBe("W");
    expect(reducer(s, { type: "submitted" })).toBe(s);
  });

  it("ignores late replies for another day or another guess number", () => {
    const sent = reducer(loaded, { type: "submitted" });
    const wrongDay: Action = { type: "resolved", date: "2027-01-10", guessNumber: 1, input: "a", response: miss("A") };
    const wrongN: Action = { type: "resolved", date: PUZZLE.date, guessNumber: 2, input: "a", response: miss("A") };
    expect(reducer(sent, wrongDay)).toBe(sent);
    expect(reducer(sent, wrongN)).toBe(sent);
  });

  it("shows a network error and lets the player retry", () => {
    const sent = reducer(loaded, { type: "submitted" });
    const failed = reducer(sent, { type: "rejected", notice: "network" });
    expect(failed).toMatchObject({ pending: false, notice: "network" });
    expect(reducer(failed, { type: "submitted" })).toMatchObject({ pending: true, notice: null });
  });

  it("clears a notice, and returns the same state when there is none", () => {
    const s = play(loaded, "zzz", { status: "not_found" });
    expect(reducer(s, { type: "noticeCleared" })).toMatchObject({ notice: null });
    expect(reducer(loaded, { type: "noticeCleared" })).toBe(loaded);
  });

  it("marks the result sent once", () => {
    const s = reducer(loaded, { type: "resultSent" });
    expect(game(s).resultSent).toBe(true);
    expect(reducer(s, { type: "resultSent" })).toBe(s);
  });
});

describe("helpers", () => {
  const s = playAll(loaded, [
    ["tlou", miss("The Last of Us (TV series)", 81)],
    ["barbie", miss("Barbie (film)", 81)],
    ["st", miss("Stranger Things", 3)],
  ]);

  it("spots repeats by typed input or canonical title, normalized", () => {
    expect(guessedBefore(game(s), "  TLOU ")).toBe(true);
    expect(guessedBefore(game(s), "the_last_of_us_(tv_series)")).toBe(true);
    expect(guessedBefore(game(s), "wednesday")).toBe(false);
  });

  it("picks the earliest of tied closest misses", () => {
    expect(closestMiss(game(s))?.title).toBe("The Last of Us (TV series)");
    expect(closestMiss(game(loaded))).toBeNull();
  });

  it("builds the result only once the game is over", () => {
    expect(resultRequest(game(s))).toBeNull();
    const solved = play(s, "wednesday", hit("Wednesday (TV series)"));
    expect(resultRequest(game(solved))).toEqual({
      date: PUZZLE.date,
      sessionId: "s1",
      solvedIn: 4,
      bestScore: 81,
      misses: ["The Last of Us (TV series)", "Barbie (film)", "Stranger Things"],
    });
    const first = play(loaded, "wednesday", hit("Wednesday (TV series)"));
    expect(resultRequest(game(first))).toMatchObject({ solvedIn: 1, bestScore: 0, misses: [] });
    const failed = play(playAll(loaded, FIVE_MISSES), "six", miss("Miss 6", 5, { answer: "W", lookalikes: LOOKALIKES }));
    expect(resultRequest(game(failed))).toMatchObject({ solvedIn: null, bestScore: 50 });
  });
});
