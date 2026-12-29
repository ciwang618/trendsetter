import { describe, expect, it } from "vitest";
import { MAX_INPUT, parseGuessRequest, parseResultRequest } from "./validate.ts";

describe("parseGuessRequest", () => {
  it("accepts a well-formed guess", () => {
    const body = { date: "2027-01-11", input: "squid game", guessNumber: 1 };
    expect(parseGuessRequest(body)).toEqual(body);
  });

  it("drops extra fields", () => {
    expect(parseGuessRequest({ date: "d", input: "x", guessNumber: 6, evil: 1 })).toEqual({ date: "d", input: "x", guessNumber: 6 });
  });

  it.each([
    null,
    [],
    "x",
    { date: "d", input: "x" },
    { date: "d", input: "x", guessNumber: 0 },
    { date: "d", input: "x", guessNumber: 7 },
    { date: "d", input: "x", guessNumber: 1.5 },
    { date: "d", input: "x", guessNumber: "1" },
    { date: 1, input: "x", guessNumber: 1 },
    { date: "d", input: 5, guessNumber: 1 },
    { date: "d", input: "x".repeat(MAX_INPUT + 1), guessNumber: 1 },
  ])("refuses %j", (body) => {
    expect(parseGuessRequest(body)).toBeNull();
  });
});

describe("parseResultRequest", () => {
  const solved = { date: "2027-01-11", sessionId: "abc", solvedIn: 3, bestScore: 80, misses: ["A", "B"] };
  const lost = { date: "2027-01-11", sessionId: "abc", solvedIn: null, bestScore: 80, misses: ["A", "B", "C", "D", "E", "F"] };

  it("accepts solves and losses", () => {
    expect(parseResultRequest(solved)).toEqual(solved);
    expect(parseResultRequest(lost)).toEqual(lost);
    expect(parseResultRequest({ ...solved, solvedIn: 1, misses: [] })).not.toBeNull();
  });

  it.each([
    ["no session", { ...solved, sessionId: "" }],
    ["long session", { ...solved, sessionId: "x".repeat(65) }],
    ["solvedIn 0", { ...solved, solvedIn: 0 }],
    ["solvedIn 7", { ...solved, solvedIn: 7 }],
    ["score over 100", { ...solved, bestScore: 101 }],
    ["fractional score", { ...solved, bestScore: 1.5 }],
    ["misses don't match solvedIn", { ...solved, misses: ["A"] }],
    ["loss without six misses", { ...lost, misses: ["A"] }],
    ["repeated miss", { ...solved, misses: ["A", "A"] }],
    ["non-string miss", { ...solved, misses: ["A", 3] }],
    ["not an object", "x"],
  ])("refuses: %s", (_name, body) => {
    expect(parseResultRequest(body)).toBeNull();
  });
});
