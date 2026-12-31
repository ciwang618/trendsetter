import {
  DEMO,
  DEMO_NUMBER,
  GUESS_LIMIT,
  T0,
  MAX_INPUT,
  aliasBucket,
  letterPattern,
  patternLevel,
  archiveRange,
  dayIndex,
  isArchiveDate,
  isServableDate,
  normalize,
  parseGuessRequest,
  parseResultRequest,
  puzzleNumber,
  score,
  toDisplay,
  type ArchiveResponse,
  type ResolveResponse,
  type GuessResponse,
  type PuzzleResponse,
  type StatsResponse,
} from "@trendsetter/core";
import { admin } from "./admin.ts";
import { getPuzzle, readSlot, readTitles, resolve } from "./data.ts";
import { fail, json, readJson, untilUtcMidnight } from "./http.ts";

const TOP_MISSES = 5;

export default {
  async fetch(request, env): Promise<Response> {
    const now = Date.now();
    if (env.ADMIN_API === "true" && new URL(request.url).pathname.startsWith("/api/admin/")) return admin(request, env, now);
    return playerApi(request, env.DB, now);
  },
} satisfies ExportedHandler<Env>;

/**
 * The players' API: everything but /api/admin, which answers 404 here. It needs only the database, so the
 * Pages project (pages/functions) runs this same handler for its /api/*.
 */
export async function playerApi(request: Request, db: D1Database, now: number): Promise<Response> {
  const url = new URL(request.url);
  switch (`${request.method} ${url.pathname}`) {
    case "GET /api/puzzle":
      return puzzle(db, url.searchParams.get("date") ?? "", now);
    case "POST /api/guess":
      return guess(db, await readJson(request), now);
    case "POST /api/result":
      return result(db, await readJson(request), now);
    case "GET /api/resolve":
      return resolveName(db, url.searchParams.get("q") ?? "", now);
    case "GET /api/archive":
      return archive(db, url.searchParams.get("month") ?? "", now);
    case "GET /api/stats":
      return stats(db, url.searchParams.get("date") ?? "", now);
    default:
      return url.pathname.startsWith("/api/") ? fail("bad_request", 404) : new Response("Not found", { status: 404 });
  }
}

/** Any puzzle that can be played: the demo, or a day from EPOCH to one day after today (UTC). */
function playable(date: string, now: number): boolean {
  return date === DEMO || isArchiveDate(date, now);
}

async function puzzle(db: D1Database, date: string, now: number): Promise<Response> {
  if (!playable(date, now)) return fail("bad_date");
  const number = date === DEMO ? DEMO_NUMBER : puzzleNumber(date);
  const p = await getPuzzle(db, date, now);
  if (!p || number === null) return fail("bad_date");
  const body: PuzzleResponse = { number, date, t0: T0, curve: toDisplay(p.answerViews) };
  // Curves change only with the monthly import, so caching to the next UTC midnight is safe for every date.
  return json(body, { headers: { "Cache-Control": `public, max-age=${untilUtcMidnight(now)}` } });
}

/** The title a guess would count as: one alias-row read and one title read, both by primary key. */
async function resolveName(db: D1Database, q: string, now: number): Promise<Response> {
  if (q.length > MAX_INPUT) return fail("bad_request");
  const key = normalize(q);
  const slot = key ? await resolve(db, aliasBucket(key), key) : null;
  const title = slot === null ? undefined : (await readTitles(db, [slot])).get(slot);
  const body: ResolveResponse = title === undefined ? { status: "not_found" } : { status: "ok", title };
  // Names change only with the monthly import.
  return json(body, { headers: { "Cache-Control": `public, max-age=${untilUtcMidnight(now)}` } });
}

/** The month's days that have a puzzle: one range read on the primary key, no answers. */
async function archive(db: D1Database, month: string, now: number): Promise<Response> {
  if (!/^\d{4}-\d{2}$/.test(month) || dayIndex(`${month}-01`) === null) return fail("bad_date");
  const range = archiveRange(month, now);
  const days: ArchiveResponse["days"] = [];
  if (range) {
    const { results } = await db
      .prepare("SELECT date FROM puzzles WHERE date BETWEEN ? AND ? ORDER BY date")
      .bind(range[0], range[1])
      .all<{ date: string }>();
    for (const { date } of results) {
      const number = puzzleNumber(date);
      if (number !== null) days.push({ date, number });
    }
  }
  const body: ArchiveResponse = { month, days };
  // Short: an empty started day can still be filled from the admin.
  return json(body, { headers: { "Cache-Control": "public, max-age=300" } });
}

async function guess(db: D1Database, body: unknown, now: number): Promise<Response> {
  const request = parseGuessRequest(body);
  if (!request) return fail("bad_request");
  const { date, input, guessNumber } = request;
  if (!playable(date, now)) return fail("bad_date");
  const p = await getPuzzle(db, date, now);
  if (!p) return fail("bad_date");

  const key = normalize(input);
  const slot = key ? await resolve(db, aliasBucket(key), key) : null;
  const page = slot === null ? null : await readSlot(db, slot);
  if (slot === null || !page) return json({ status: "not_found" } satisfies GuessResponse, noStore);

  const correct = slot === p.answerSlot;
  const response: GuessResponse = {
    status: "ok",
    title: page.title,
    correct,
    score: score(p.answerViews, page.views),
    curve: toDisplay(page.views),
    category: p.category,
  };
  // A miss before the last guess brings the next hint step (the category is in every reply).
  const level = correct || guessNumber >= GUESS_LIMIT ? null : patternLevel(guessNumber);
  if (level !== null) response.letterHint = letterPattern(p.answerTitle, level);
  if (correct || guessNumber === GUESS_LIMIT) {
    const titles = await readTitles(db, p.lookalikes.map((l) => l.slot));
    response.answer = p.answerTitle;
    response.lookalikes = p.lookalikes.flatMap((l) => {
      const title = titles.get(l.slot);
      return title ? [{ title, score: l.score }] : [];
    });
  }
  return json(response, noStore);
}

async function result(db: D1Database, body: unknown, now: number): Promise<Response> {
  const request = parseResultRequest(body);
  if (!request) return fail("bad_request");
  // Same-day games only: archive and demo plays stay on the player's device.
  if (!isServableDate(request.date, now)) return fail("bad_date");
  await db
    .prepare("INSERT OR IGNORE INTO results (date, session_id, solved_in, best_score, misses) VALUES (?, ?, ?, ?, ?)")
    .bind(request.date, request.sessionId, request.solvedIn, request.bestScore, JSON.stringify(request.misses))
    .run();
  return new Response(null, { status: 204 });
}

async function stats(db: D1Database, date: string, now: number): Promise<Response> {
  if (!isArchiveDate(date, now)) return fail("bad_date");
  // Two aggregates in one round trip.
  const [outcomes, misses] = await db.batch<{ k: number | string | null; n: number }>([
    db.prepare("SELECT solved_in AS k, COUNT(*) AS n FROM results WHERE date = ? GROUP BY solved_in").bind(date),
    db
      .prepare(
        "SELECT j.value AS k, COUNT(*) AS n FROM results, json_each(results.misses) AS j WHERE results.date = ? GROUP BY j.value ORDER BY n DESC, k LIMIT ?",
      )
      .bind(date, TOP_MISSES),
  ]);
  const body: StatsResponse = { outcomes: new Array<number>(GUESS_LIMIT + 1).fill(0), topMisses: [] };
  for (const { k, n } of outcomes?.results ?? []) {
    const i = typeof k === "number" ? k - 1 : GUESS_LIMIT;
    body.outcomes[i] = n;
  }
  for (const { k, n } of misses?.results ?? []) if (typeof k === "string") body.topMisses.push({ title: k, count: n });
  return json(body, { headers: { "Cache-Control": "public, max-age=300" } });
}

const noStore = { headers: { "Cache-Control": "no-store" } };

