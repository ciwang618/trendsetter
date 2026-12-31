import { letterPattern, normalize, score, type GuessResponse } from "@trendsetter/core";
import { describe, expect, it } from "vitest";
import { ApiFailure } from "./api";
import { createMockApi, mockAnswerTitle } from "./mock";
import data from "./mock-curves.json";

const DATE = "2027-02-11";
const api = createMockApi({ now: () => Date.parse(`${DATE}T12:00:00Z`) });
const ANSWER = mockAnswerTitle(DATE) ?? "";
const article = (title: string) => {
  const a = data.articles.find((x) => x.title === title);
  if (!a) throw new Error(`no ${title}`);
  return a;
};
const MISS = data.articles.find((a) => a.title !== ANSWER)?.title ?? "";

async function ok(input: string, guessNumber = 1): Promise<Extract<GuessResponse, { status: "ok" }>> {
  const r = await api.guess({ date: DATE, input, guessNumber });
  if (r.status !== "ok") throw new Error(`not found: ${input}`);
  return r;
}

async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiFailure) return e.code;
    throw e;
  }
  throw new Error("expected a rejection");
}

describe("mock puzzle", () => {
  it("serves the day's curve on the 0–1000 scale with gaps, and nothing else", async () => {
    const p = await api.puzzle(DATE);
    expect(Object.keys(p).sort()).toEqual(["curve", "date", "number", "t0"]);
    expect(p.number).toBe(44);
    expect(p.t0).toBe(2016 * 12);
    const raw = article(ANSWER).views;
    expect(p.curve).toHaveLength(raw.length);
    expect(Math.max(...p.curve.map((v) => v ?? 0))).toBe(1000);
    p.curve.forEach((v, i) => expect(v === null).toBe(raw[i] === null));
  });

  it("rejects dates outside ±1 day of its clock and before the epoch", async () => {
    expect(await failure(api.puzzle("2027-02-13"))).toBe("bad_date");
    expect(await failure(api.puzzle("2027-02-31"))).toBe("bad_date");
    const early = createMockApi({ now: () => Date.parse("2026-12-29T12:00:00Z") });
    expect(await failure(early.puzzle("2026-12-29"))).toBe("bad_date");
  });

  it("picks a different answer on consecutive days", () => {
    expect(mockAnswerTitle("2027-02-12")).not.toBe(ANSWER);
  });
});

describe("mock guess", () => {
  it("resolves titles and aliases through normalization", async () => {
    for (const input of ["Squid Game", "squid_game", "  SQUID   game ", "오징어 게임", "Round Six"]) {
      expect((await ok(input)).title).toBe("Squid Game");
    }
  });

  it("resolves every title to itself", async () => {
    for (const a of data.articles) expect((await ok(a.title)).title).toBe(a.title);
  });

  it("reports unknown input as not found", async () => {
    expect(await api.guess({ date: DATE, input: "zzzz not a page", guessNumber: 1 })).toEqual({
      status: "not_found",
    });
    expect(await api.guess({ date: DATE, input: "   ", guessNumber: 1 })).toEqual({ status: "not_found" });
  });

  it("scores misses with core score() on raw views and sends the display curve", async () => {
    const r = await ok(MISS);
    expect(r.correct).toBe(false);
    expect(r.score).toBe(score(article(ANSWER).views, article(MISS).views));
    expect(Math.max(...r.curve.map((v) => v ?? 0))).toBe(1000);
    expect(r.category).toBe(article(ANSWER).category);
    expect(r.letterHint).toBeUndefined();
    expect(r.answer).toBeUndefined();
    expect(r.lookalikes).toBeUndefined();
  });

  it("compares slots, so an alias of the answer wins", async () => {
    const alias = article(ANSWER).aliases.find((x) => normalize(x) !== normalize(ANSWER));
    const r = await ok(alias ?? ANSWER, 2);
    expect(r.correct).toBe(true);
    expect(r.title).toBe(ANSWER);
  });

  it("sends the letter hint only on a 5th-guess miss", async () => {
    expect((await ok(MISS, 1)).letterHint).toBeUndefined();
    expect((await ok(MISS, 2)).letterHint).toBe(letterPattern(ANSWER, 0));
    expect((await ok(MISS, 4)).letterHint).toBe(letterPattern(ANSWER, 2));
    expect((await ok(MISS, 5)).letterHint).toBe(letterPattern(ANSWER, 3));
    expect((await ok(ANSWER, 5)).letterHint).toBeUndefined();
    expect((await ok(MISS, 6)).letterHint).toBeUndefined();
  });

  it("reveals the answer and five lookalikes on a solve or the 6th guess", async () => {
    for (const r of [await ok(ANSWER, 1), await ok(MISS, 6)]) {
      expect(r.answer).toBe(ANSWER);
      const l = r.lookalikes ?? [];
      expect(l).toHaveLength(5);
      expect(l.map((x) => x.title)).not.toContain(ANSWER);
      expect(l.map((x) => x.score)).toEqual([...l.map((x) => x.score)].sort((a, b) => b - a));
      for (const x of l) expect(x.score).toBe(score(article(ANSWER).views, article(x.title).views));
    }
  });

  it("rejects bad guess numbers and dates", async () => {
    for (const guessNumber of [0, 7, 1.5]) {
      expect(await failure(api.guess({ date: DATE, input: MISS, guessNumber }))).toBe("bad_request");
    }
    expect(await failure(api.guess({ date: "2027-02-14", input: MISS, guessNumber: 1 }))).toBe("bad_date");
  });
});

describe("mock result and stats", () => {
  it("counts a session once and adds its misses", async () => {
    const local = createMockApi({ now: () => Date.parse(`${DATE}T12:00:00Z`) });
    const before = await local.stats(DATE);
    const result = { date: DATE, sessionId: "abc", solvedIn: 3, bestScore: 70, misses: ["Wordle", "Barbie"] };
    await local.result(result);
    await local.result(result);
    const after = await local.stats(DATE);
    expect(after.outcomes[2]).toBe((before.outcomes[2] ?? 0) + 1);
    expect(after.outcomes.reduce((a, b) => a + b)).toBe(before.outcomes.reduce((a, b) => a + b) + 1);
    expect(after.outcomes).toHaveLength(7);
    expect(after.topMisses.length).toBeLessThanOrEqual(5);
  });

  it("rejects malformed results", async () => {
    const base = { date: DATE, sessionId: "abc", solvedIn: 1, bestScore: 10, misses: [] }; // valid until one field is broken
    expect(await failure(api.result({ ...base, solvedIn: 7 }))).toBe("bad_request");
    expect(await failure(api.result({ ...base, bestScore: 101 }))).toBe("bad_request");
    expect(await failure(api.result({ ...base, sessionId: "" }))).toBe("bad_request");
  });
});

describe("mock archive", () => {
  it("serves past days to play, but takes results only for the same day", async () => {
    const past = "2027-01-20";
    expect((await api.puzzle(past)).date).toBe(past);
    const r = await api.guess({ date: past, input: mockAnswerTitle(past) ?? "", guessNumber: 1 });
    expect(r.status).toBe("ok");
    const request = { date: past, sessionId: "s", solvedIn: 1, bestScore: 0, misses: [] };
    expect(await failure(api.result(request))).toBe("bad_date");
    expect((await api.stats(past)).outcomes).toHaveLength(7);
  });

  it("lists every day of a month from EPOCH up to tomorrow", async () => {
    const dec = await api.archive("2026-12");
    expect(dec.days).toEqual([
      { date: "2026-12-30", number: 1 },
      { date: "2026-12-31", number: 2 },
    ]);
    const feb = await api.archive("2027-02");
    expect(feb.days.at(-1)).toEqual({ date: "2027-02-12", number: 45 });
    expect((await api.archive("2027-03")).days).toEqual([]);
    expect(await failure(api.archive("2027-13"))).toBe("bad_date");
  });
});

describe("mock complete lists and resolve", () => {
  it("splits every title into lists the index points to", async () => {
    const index = await api.suggestIndex();
    expect(index.length).toBeGreaterThan(1);
    const lists = await Promise.all(index.map((p) => api.suggestList(p)));
    expect(lists.flat().sort()).toEqual([...new Set(data.articles.map((a) => a.title))].sort());
    for (const l of lists) expect(l.length).toBeLessThanOrEqual(20);
  });

  it("resolves aliases to titles without using a guess", async () => {
    const alias = data.articles.find((a) => a.aliases.length > 0);
    if (!alias) throw new Error("no alias in the mock data");
    expect(await api.resolve(alias.aliases[0] ?? "")).toEqual({ status: "ok", title: alias.title });
    expect(await api.resolve("no such article")).toEqual({ status: "not_found" });
  });
});

describe("mock suggest", () => {
  it("serves titles with the two-character prefix, alphabetically", async () => {
    const titles = await api.suggest("Th");
    expect(titles.length).toBeGreaterThan(1);
    for (const t of titles) expect(normalize(t).startsWith("th")).toBe(true);
    const keys = titles.map(normalize);
    expect(keys).toEqual([...keys].sort());
    // Not in view order, or the list would hint at the answer.
    const total = (t: string) => article(t).views.reduce<number>((s, v) => s + (v ?? 0), 0);
    expect(titles.map(total)).not.toEqual([...titles.map(total)].sort((a, b) => b - a));
    expect(await api.suggest("t")).toEqual([]);
  });
});

describe("mock demo", () => {
  // A clock far from any real day: the demo doesn't depend on the date.
  const anyDay = createMockApi({ now: () => Date.parse("2026-06-01T12:00:00Z") });

  it("serves one fixed puzzle on any day, numbered 0", async () => {
    const p = await anyDay.puzzle("demo");
    expect(p.number).toBe(0);
    expect(p.date).toBe("demo");
    expect(p.curve.length).toBeGreaterThan(0);
  });

  it("scores guesses and reveals the answer like a day", async () => {
    const miss = await anyDay.guess({ date: "demo", input: "squid game", guessNumber: 1 });
    expect(miss).toMatchObject({ status: "ok", correct: false, category: "Holiday" });
    const hit = await anyDay.guess({ date: "demo", input: "All Hallows' Eve", guessNumber: 2 });
    expect(hit).toMatchObject({ status: "ok", correct: true, title: "Halloween", answer: "Halloween" });
    if (hit.status === "ok") expect(hit.lookalikes?.[0]?.title).toBe("Trick-or-treating");
  });

  it("takes no results and has no stats", async () => {
    const result = { date: "demo", sessionId: "abc", solvedIn: 1, bestScore: 0, misses: [] };
    expect(await failure(anyDay.result(result))).toBe("bad_date");
    expect(await failure(anyDay.stats("demo"))).toBe("bad_date");
  });

  it("never makes the demo answer or its lookalikes a daily answer", () => {
    const demoSet = ["Halloween", "Trick-or-treating", "Jack-o'-lantern", "October 31", "Samhain", "Geography of Halloween"];
    for (let d = 0; d < 60; d++) {
      const date = new Date(Date.UTC(2027, 0, 1 + d)).toISOString().slice(0, 10);
      expect(demoSet).not.toContain(mockAnswerTitle(date));
    }
    expect(mockAnswerTitle("2027-01-11")).toBe("Wednesday (TV series)");
  });
});
