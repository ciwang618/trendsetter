import { describe, expect, it } from "vitest";
import { HISTORY_KEY, parseHistory, recordGame, summarize } from "./history";
import type { KeyValueStore } from "./storage";

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe("history", () => {
  it("drops invalid entries and junk", () => {
    expect(parseHistory('{"2027-01-01": 3, "2027-02-30": 1, "x": 2, "2027-01-02": 7, "2027-01-03": 0}')).toEqual({
      "2027-01-01": 3,
      "2027-01-03": 0,
    });
    expect(parseHistory("[1]")).toEqual({});
    expect(parseHistory("{nope")).toEqual({});
    expect(parseHistory(null)).toEqual({});
  });

  it("records a game once", () => {
    const store = memoryStore();
    recordGame(store, "2027-01-05", 3);
    expect(recordGame(store, "2027-01-05", 3)).toEqual({ "2027-01-05": 3 });
    recordGame(store, "2027-01-06", null);
    expect(JSON.parse(store.data.get(HISTORY_KEY) ?? "")).toEqual({ "2027-01-05": 3, "2027-01-06": 0 });
  });

  it("works without storage", () => {
    expect(recordGame(null, "2027-01-05", 2)).toEqual({ "2027-01-05": 2 });
  });

  it("summarizes played, won, distribution and streaks", () => {
    const history = {
      "2027-01-01": 2,
      "2027-01-02": 3,
      "2027-01-03": 1,
      "2027-01-04": 0,
      "2027-01-06": 4,
      "2027-01-07": 4,
    };
    expect(summarize(history, "2027-01-07")).toEqual({
      played: 6,
      won: 5,
      streak: 2,
      maxStreak: 3,
      distribution: [1, 1, 1, 2, 0, 0],
    });
    // Today not played yet: the streak runs to yesterday.
    expect(summarize(history, "2027-01-08").streak).toBe(2);
    // A gap breaks it.
    expect(summarize(history, "2027-01-09").streak).toBe(0);
    // A loss today ends it.
    expect(summarize({ ...history, "2027-01-08": 0 }, "2027-01-08").streak).toBe(0);
  });
});
