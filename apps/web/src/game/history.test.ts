import { describe, expect, it } from "vitest";
import { ARCHIVE_HISTORY_KEY, HISTORY_KEY, loadHistories, parseHistory, recordGame, summarize } from "./history";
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
    expect(recordGame(store, "2027-01-05", 3).daily).toEqual({ "2027-01-05": 3 });
    recordGame(store, "2027-01-06", null);
    expect(JSON.parse(store.data.get(HISTORY_KEY) ?? "")).toEqual({ "2027-01-05": 3, "2027-01-06": 0 });
  });

  it("works without storage", () => {
    expect(recordGame(null, "2027-01-05", 2)).toEqual({ daily: { "2027-01-05": 2 }, archive: {} });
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
    expect(summarize({ daily: history, archive: {} }, "2027-01-07")).toEqual({
      played: 6,
      won: 5,
      streak: 2,
      maxStreak: 3,
      distribution: [1, 1, 1, 2, 0, 0],
    });
    // Today not played yet: the streak runs to yesterday.
    expect(summarize({ daily: history, archive: {} }, "2027-01-08").streak).toBe(2);
    // A gap breaks it.
    expect(summarize({ daily: history, archive: {} }, "2027-01-09").streak).toBe(0);
    // A loss today ends it.
    expect(summarize({ daily: { ...history, "2027-01-08": 0 }, archive: {} }, "2027-01-08").streak).toBe(0);
  });

  it("keeps archive games out of streaks but in the totals", () => {
    const store = memoryStore();
    recordGame(store, "2027-01-01", 2);
    recordGame(store, "2027-01-03", 1);
    // Played later from the archive: it fills the gap on 01-02, but mustn't bridge the streak.
    const both = recordGame(store, "2027-01-02", 4, true);
    expect(JSON.parse(store.data.get(ARCHIVE_HISTORY_KEY) ?? "")).toEqual({ "2027-01-02": 4 });
    expect(loadHistories(store)).toEqual(both);
    expect(summarize(both, "2027-01-03")).toEqual({
      played: 3,
      won: 3,
      streak: 1,
      maxStreak: 1,
      distribution: [1, 1, 0, 1, 0, 0],
    });
  });

  it("doesn't move a day already played on its own day into the archive", () => {
    const store = memoryStore();
    recordGame(store, "2027-01-01", 2);
    expect(recordGame(store, "2027-01-01", 5, true)).toEqual({ daily: { "2027-01-01": 2 }, archive: {} });
    expect(store.data.has(ARCHIVE_HISTORY_KEY)).toBe(false);
  });
});
