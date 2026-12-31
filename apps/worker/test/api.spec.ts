import { env } from "cloudflare:test";
import {
  CURVES_PER_ROW,
  T0,
  aliasBucket,
  curveRow,
  emptyRow,
  letterPattern,
  normalize,
  score,
  toDisplay,
  writeCurve,
  type GuessResponse,
  type SlotMeta,
  type StatsResponse,
} from "@trendsetter/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearPuzzleCache } from "../src/data.ts";
import worker, { playerApi } from "../src/index.ts";

const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;
const M = 12;
const NOW = "2027-03-10T12:00:00Z";
const TODAY = "2027-03-10";
const wave = (phase: number, base = 1000): number[] =>
  Array.from({ length: M }, (_, i) => Math.round(base * (2 + Math.sin(i + phase))));

// Slots 0–6 in row 0, slot 70 in row 1. Slot 0 is the day's answer, 9 the demo's.
const PAGES: { slot: number; title: string; aliases: string[]; views: (number | null)[] }[] = [
  { slot: 0, title: "Squid Game", aliases: ["squid game tv"], views: wave(0) },
  { slot: 1, title: "Wednesday (TV series)", aliases: ["wednesday tv"], views: wave(0.5) },
  { slot: 2, title: "Alpha", aliases: [], views: wave(0.1) },
  { slot: 3, title: "Beta", aliases: [], views: wave(0.2) },
  { slot: 4, title: "Gamma", aliases: [], views: wave(0.3) },
  { slot: 5, title: "Delta", aliases: [], views: wave(0.4) },
  { slot: 6, title: "Epsilon", aliases: [], views: wave(3) },
  { slot: 9, title: "Halloween", aliases: [], views: wave(1) },
  { slot: 70, title: "New Show", aliases: [], views: [null, null, null, null, null, null, null, 5, 50, 500, 50, 5] },
];
const LOOKALIKES = [2, 3, 4, 5, 70].map((slot) => ({ slot, score: 90 - slot }));

async function seed(): Promise<void> {
  const rows = new Map<number, { views: ArrayBuffer; meta: SlotMeta[] }>();
  const aliases = new Map<number, Record<string, number>>();
  for (const p of PAGES) {
    const r = curveRow(p.slot);
    let row = rows.get(r);
    if (!row) rows.set(r, (row = { views: emptyRow(M), meta: new Array<SlotMeta>(CURVES_PER_ROW).fill(null) }));
    writeCurve(row.views, p.slot, p.views);
    row.meta[p.slot % CURVES_PER_ROW] = { page_id: 1000 + p.slot, title: p.title, bot: 0 };
    for (const name of [p.title, ...p.aliases]) {
      const key = normalize(name);
      const b = aliasBucket(key);
      aliases.set(b, { ...aliases.get(b), [key]: p.slot });
    }
  }
  const puzzle = (date: string, slot: number, category: string, title: string) =>
    env.DB.prepare("INSERT INTO puzzles (date, answer_slot, category, letter_hint, lookalikes) VALUES (?, ?, ?, ?, ?)").bind(
      date,
      slot,
      category,
      letterPattern(title),
      JSON.stringify(LOOKALIKES),
    );
  await env.DB.batch([
    ...[...rows].map(([b, r]) =>
      env.DB.prepare("INSERT INTO curve_buckets (bucket, views, meta) VALUES (?, ?, ?)").bind(b, r.views, JSON.stringify(r.meta)),
    ),
    ...[...aliases].map(([b, map]) =>
      env.DB.prepare("INSERT INTO alias_buckets (bucket, map) VALUES (?, ?)").bind(b, JSON.stringify(map)),
    ),
    puzzle(TODAY, 0, "TV series", "Squid Game"),
    puzzle("2027-01-05", 6, "Letter", "Epsilon"),
    puzzle("demo", 9, "Holiday", "Halloween"),
  ]);
}

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const init: RequestInit<IncomingRequestCfProperties> = { method };
  if (body !== undefined) init.body = typeof body === "string" ? body : JSON.stringify(body);
  const request = new IncomingRequest(`https://trendsetter.test${path}`, init);
  return worker.fetch(request, env);
}

const guess = async (date: string, input: string, guessNumber: number) => {
  const response = await call("POST", "/api/guess", { date, input, guessNumber });
  return { status: response.status, body: (await response.json()) as GuessResponse | { error: string } };
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(NOW));
  await seed();
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  clearPuzzleCache();
});

describe("playerApi (shared with the Pages project)", () => {
  it("serves the players' routes from the database alone, and never the admin", async () => {
    const ok = await playerApi(new Request(`https://trendsettr.pages.dev/api/puzzle?date=${TODAY}`), env.DB, Date.now());
    expect(ok.status).toBe(200);
    const admin = await playerApi(new Request("https://trendsettr.pages.dev/api/admin/puzzles?from=2027-03-01&to=2027-03-02"), env.DB, Date.now());
    expect(admin.status).toBe(404);
  });
});

describe("GET /api/resolve", () => {
  it("says what a guess counts as, by title or alias, without scoring it", async () => {
    const r = await call("GET", "/api/resolve?q=squid_game_tv");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: "ok", title: "Squid Game" });
    expect(await (await call("GET", "/api/resolve?q=WEDNESDAY%20TV")).json()).toEqual({ status: "ok", title: "Wednesday (TV series)" });
    expect(await (await call("GET", "/api/resolve?q=nothing")).json()).toEqual({ status: "not_found" });
    expect(await (await call("GET", "/api/resolve?q=")).json()).toEqual({ status: "not_found" });
    expect((await call("GET", `/api/resolve?q=${"x".repeat(201)}`)).status).toBe(400);
  });
});

describe("GET /api/archive", () => {
  it("lists a month's puzzle dates up to tomorrow, without answers", async () => {
    const response = await call("GET", "/api/archive?month=2027-01");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ month: "2027-01", days: [{ date: "2027-01-05", number: 7 }] });
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    const march = (await (await call("GET", "/api/archive?month=2027-03")).json()) as { days: { date: string }[] };
    expect(march.days.map((d) => d.date)).toEqual([TODAY]);
  });

  it("is empty outside the archive and refuses malformed months", async () => {
    expect(await (await call("GET", "/api/archive?month=2027-05")).json()).toEqual({ month: "2027-05", days: [] });
    expect(await (await call("GET", "/api/archive?month=2026-11")).json()).toEqual({ month: "2026-11", days: [] });
    for (const m of ["2027-1", "2027-13", "", "x"]) expect((await call("GET", `/api/archive?month=${m}`)).status).toBe(400);
  });
});

describe("GET /api/puzzle", () => {
  it("serves today's curve, scaled for drawing, without the answer", async () => {
    const response = await call("GET", `/api/puzzle?date=${TODAY}`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ number: 71, date: TODAY, t0: T0, curve: toDisplay(PAGES[0]?.views ?? []) });
    expect(JSON.stringify(body)).not.toContain("Squid");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=43200");
  });

  it("serves past days (the archive) and the demo", async () => {
    expect((await call("GET", "/api/puzzle?date=2027-01-05")).status).toBe(200);
    const demo = (await (await call("GET", "/api/puzzle?date=demo")).json()) as { number: number };
    expect(demo.number).toBe(0);
  });

  it.each(["2027-03-12", "2026-12-31", "2027-02-30", "", "yesterday", "2027-03-09"])("refuses %j", async (date) => {
    // 2027-03-09 is allowed by the date rule but has no puzzle row.
    const response = await call("GET", `/api/puzzle?date=${date}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "bad_date" });
  });
});

describe("POST /api/guess", () => {
  it("scores a miss against the answer's raw views and returns its display curve", async () => {
    const { status, body } = await guess(TODAY, "wednesday tv", 1);
    expect(status).toBe(200);
    expect(body).toEqual({
      status: "ok",
      title: "Wednesday (TV series)",
      correct: false,
      score: score(PAGES[0]?.views ?? [], PAGES[1]?.views ?? []),
      curve: toDisplay(PAGES[1]?.views ?? []),
      category: "TV series",
    });
  });

  it("resolves titles and aliases through normalization", async () => {
    expect((await guess(TODAY, "  WEDNESDAY_(tv series) ", 1)).body).toMatchObject({ title: "Wednesday (TV series)" });
  });

  it("finds nothing for unknown or empty input", async () => {
    expect((await guess(TODAY, "zzzz nope", 1)).body).toEqual({ status: "not_found" });
    expect((await guess(TODAY, "   ", 1)).body).toEqual({ status: "not_found" });
    expect((await guess(TODAY, "constructor", 1)).body).toEqual({ status: "not_found" });
  });

  it("gives the next hint step on misses 2 to 5: the shape, then a letter per word more each time", async () => {
    expect((await guess(TODAY, "alpha", 1)).body).not.toHaveProperty("letterHint");
    expect((await guess(TODAY, "alpha", 2)).body).toMatchObject({ letterHint: "_____ ____" });
    expect((await guess(TODAY, "alpha", 3)).body).toMatchObject({ letterHint: "s____ g___" });
    expect((await guess(TODAY, "alpha", 4)).body).toMatchObject({ letterHint: "sq___ ga__" });
    // "game" is capped at half its letters.
    expect((await guess(TODAY, "alpha", 5)).body).toMatchObject({ letterHint: "sq___ ga__" });
    expect((await guess(TODAY, "squid game", 3)).body).not.toHaveProperty("letterHint");
  });

  it("reveals the answer and lookalike titles on a solve or the 6th guess", async () => {
    const lookalikes = [
      { title: "Alpha", score: 88 },
      { title: "Beta", score: 87 },
      { title: "Gamma", score: 86 },
      { title: "Delta", score: 85 },
      { title: "New Show", score: 20 },
    ];
    expect((await guess(TODAY, "squid game", 2)).body).toMatchObject({ correct: true, answer: "Squid Game", lookalikes });
    const sixth = (await guess(TODAY, "beta", 6)).body;
    expect(sixth).toMatchObject({ correct: false, answer: "Squid Game", lookalikes });
    expect(sixth).not.toHaveProperty("letterHint");
    expect((await guess(TODAY, "beta", 3)).body).not.toHaveProperty("answer");
  });

  it("plays archive days and the demo", async () => {
    expect((await guess("2027-01-05", "epsilon", 1)).body).toMatchObject({ correct: true, category: "Letter" });
    expect((await guess("demo", "halloween", 1)).body).toMatchObject({ correct: true, answer: "Halloween" });
  });

  it("scores a page with missing months on the months both have", async () => {
    const body = (await guess(TODAY, "new show", 1)).body;
    expect(body).toMatchObject({ score: score(PAGES[0]?.views ?? [], PAGES[8]?.views ?? []) });
    if ("curve" in body) expect(body.curve.slice(0, 7)).toEqual(new Array(7).fill(null));
  });

  it("refuses bad dates and malformed bodies", async () => {
    expect(await guess("2027-03-12", "alpha", 1)).toEqual({ status: 400, body: { error: "bad_date" } });
    expect(await guess(TODAY, "alpha", 7)).toEqual({ status: 400, body: { error: "bad_request" } });
    expect((await call("POST", "/api/guess", "not json")).status).toBe(400);
    expect((await call("POST", "/api/guess", { date: TODAY, input: "x".repeat(5000), guessNumber: 1 })).status).toBe(400);
  });
});

describe("POST /api/result and GET /api/stats", () => {
  const solved = (sessionId: string, misses: string[]) => ({
    date: TODAY,
    sessionId,
    solvedIn: misses.length + 1,
    bestScore: 50,
    misses,
  });

  it("records one result per session and aggregates them", async () => {
    for (const r of [
      solved("a", []),
      solved("b", ["Alpha"]),
      solved("b", ["Alpha"]), // repeat: ignored
      solved("c", ["Alpha", "Beta"]),
      { date: TODAY, sessionId: "d", solvedIn: null, bestScore: 70, misses: ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "New Show"] },
    ]) {
      expect((await call("POST", "/api/result", r)).status).toBe(204);
    }
    const stats = (await (await call("GET", `/api/stats?date=${TODAY}`)).json()) as StatsResponse;
    expect(stats.outcomes).toEqual([1, 1, 1, 0, 0, 0, 1]);
    expect(stats.topMisses).toEqual([
      { title: "Alpha", count: 3 },
      { title: "Beta", count: 2 },
      { title: "Delta", count: 1 },
      { title: "Epsilon", count: 1 },
      { title: "Gamma", count: 1 },
    ]);
  });

  it("takes results for today only: not archive days or the demo", async () => {
    expect((await call("POST", "/api/result", { ...solved("e", []), date: "2027-01-05" })).status).toBe(400);
    expect((await call("POST", "/api/result", { ...solved("e", []), date: "demo" })).status).toBe(400);
    expect((await call("POST", "/api/result", { ...solved("e", []), misses: ["x"] })).status).toBe(400);
  });

  it("serves stats for past days, empty when nobody played, but not for the demo", async () => {
    const response = await call("GET", "/api/stats?date=2027-01-05");
    expect(await response.json()).toEqual({ outcomes: [0, 0, 0, 0, 0, 0, 0], topMisses: [] });
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=300");
    expect((await call("GET", "/api/stats?date=demo")).status).toBe(400);
  });
});

it("answers unknown routes with 404", async () => {
  expect((await call("GET", "/api/nope")).status).toBe(404);
  expect((await call("DELETE", "/api/guess")).status).toBe(404);
});
