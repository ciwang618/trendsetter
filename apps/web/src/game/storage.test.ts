import { describe, expect, it } from "vitest";
import { CURVE, LOOKALIKES, PUZZLE } from "./test-data";
import type { Progress } from "./reducer";
import { clearProgress, loadProgress, parseProgress, progressKey, saveProgress, type KeyValueStore } from "./storage";

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const g = (title: string, correct = false, score = 40) => ({ input: title.toLowerCase(), title, correct, score, curve: CURVE });

const PLAYING: Progress = {
  guesses: [g("A"), g("B")],
  category: "TV series",
  letterHint: null,
  answer: null,
  lookalikes: null,
  sessionId: "s1",
  resultSent: false,
};
const SOLVED: Progress = {
  ...PLAYING,
  guesses: [g("A"), g("W", true, 100)],
  answer: "W",
  lookalikes: LOOKALIKES,
  resultSent: true,
};
const FAILED: Progress = {
  ...PLAYING,
  guesses: ["A", "B", "C", "D", "E", "F"].map((t) => g(t)),
  letterHint: "w__",
  answer: "W",
  lookalikes: LOOKALIKES,
};

describe("progress storage", () => {
  it("round-trips under trendsetter:v1:<date>", () => {
    const store = memoryStore();
    for (const p of [PLAYING, SOLVED, FAILED]) {
      saveProgress(store, PUZZLE.date, p);
      expect([...store.data.keys()]).toEqual(["trendsetter:v1:2027-01-11"]);
      expect(loadProgress(store, PUZZLE)).toEqual(p);
    }
  });

  it("keeps a pattern from the 2nd miss, and games saved before patterns came that early", () => {
    const store = memoryStore();
    // PLAYING has two misses and no pattern: saved under the old rule (pattern after 5 misses).
    for (const p of [{ ...PLAYING, letterHint: "__ __" }, PLAYING]) {
      saveProgress(store, PUZZLE.date, p);
      expect(loadProgress(store, PUZZLE)).toEqual(p);
    }
  });

  it("keeps older saves whose lookalikes carried a curve, dropping the curve", () => {
    const old = { ...SOLVED, lookalikes: LOOKALIKES.map((l) => ({ ...l, curve: CURVE })) };
    expect(parseProgress(old, CURVE.length)).toEqual(SOLVED);
  });

  it("keeps the demo under its own key and can clear it", () => {
    const store = memoryStore();
    const demo = { ...PUZZLE, number: 0, date: "demo" };
    saveProgress(store, "demo", PLAYING);
    expect([...store.data.keys()]).toEqual(["trendsetter:v1:demo"]);
    expect(loadProgress(store, demo)).toEqual(PLAYING);
    clearProgress(store, "demo");
    expect(loadProgress(store, demo)).toBeNull();
  });

  it("returns null when nothing is saved", () => {
    expect(loadProgress(memoryStore(), PUZZLE)).toBeNull();
  });

  it("discards and removes values that fail to parse", () => {
    const store = memoryStore({ [progressKey(PUZZLE.date)]: "{not json" });
    expect(loadProgress(store, PUZZLE)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("survives blocked or full storage", () => {
    const blocked: KeyValueStore = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {},
    };
    expect(loadProgress(blocked, PUZZLE)).toBeNull();
    expect(() => saveProgress(blocked, PUZZLE.date, PLAYING)).not.toThrow();
  });

  const invalid: [string, unknown][] = [
    ["not an object", [1, 2]],
    ["too many guesses", { ...FAILED, guesses: [...FAILED.guesses, g("G")] }],
    ["bad score", { ...PLAYING, guesses: [g("A", false, 101)] }],
    ["fractional score", { ...PLAYING, guesses: [g("A", false, 4.5)] }],
    ["curve of the wrong length", { ...PLAYING, guesses: [{ ...g("A"), curve: [1, 2] }] }],
    ["curve out of range", { ...PLAYING, guesses: [{ ...g("A"), curve: [null, 0, 0, 2000, 0] }] }],
    ["duplicate titles", { ...PLAYING, guesses: [g("A"), g("A")] }],
    ["correct guess not last", { ...SOLVED, guesses: [g("W", true, 100), g("A")] }],
    ["category before any guess", { ...PLAYING, guesses: [] }],
    ["no category after a guess", { ...PLAYING, category: null }],
    ["answer while playing", { ...PLAYING, answer: "W" }],
    ["no answer when over", { ...SOLVED, answer: null }],
    ["answer not the solving title", { ...SOLVED, answer: "Q" }],
    ["no lookalikes when over", { ...FAILED, lookalikes: null }],
    ["bad lookalike", { ...SOLVED, lookalikes: [{ title: "x", score: -1 }] }],
    ["hint before two misses", { ...PLAYING, guesses: PLAYING.guesses.slice(0, 1), letterHint: "w__" }],
    ["result sent while playing", { ...PLAYING, resultSent: true }],
    ["missing session", { ...PLAYING, sessionId: "" }],
    ["wrong types", { ...PLAYING, resultSent: "yes" }],
  ];
  it.each(invalid)("rejects %s", (_, value) => {
    expect(parseProgress(value, CURVE.length)).toBeNull();
    const store = memoryStore({ [progressKey(PUZZLE.date)]: JSON.stringify(value) });
    expect(loadProgress(store, PUZZLE)).toBeNull();
    expect(store.data.size).toBe(0);
  });
});
