import {
  DEMO,
  LOOKALIKE_COUNT,
  MAX_ADMIN_RANGE_DAYS,
  MIN_ANSWER_MONTHS,
  T0,
  aliasBucket,
  dayIndex,
  isEditableDate,
  isFillableDate,
  letterPattern,
  monthsOfData,
  normalize,
  parseAdminPuzzleRequest,
  score,
  type AdminPage,
  type AdminPuzzle,
} from "@trendsetter/core";
import { verifyAccess, type FetchKeys } from "./access.ts";
import { clearPuzzleCache, parseLookalikes, readSlot, readSlots, readTitles, resolve } from "./data.ts";
import { fail, json, readJson } from "./http.ts";

interface PuzzleRow {
  date: string;
  answer_slot: number;
  category: string;
  difficulty: number | null;
  lookalikes: string;
}

const POOL_FILES = new Set(["curves.bin", "titles.json"]);
const DATE_PATH = /^\/api\/admin\/puzzles\/(\d{4}-\d{2}-\d{2})$/;
const noStore = { headers: { "Cache-Control": "no-store" } };

/** Every /api/admin request: the Access check first, then the route. Anything unmatched is refused. */
export async function admin(request: Request, env: Env, now: number, fetchKeys?: FetchKeys): Promise<Response> {
  const url = new URL(request.url);
  // Local development only: a .dev.vars flag, honoured on localhost and nowhere else.
  const devBypass = env.ADMIN_DEV_BYPASS === "true" && url.hostname === "localhost";
  const config = env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD ? { teamDomain: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD } : null;
  if (!devBypass && (await verifyAccess(request, config, now, fetchKeys)) === null) return fail("forbidden", 403);

  const date = DATE_PATH.exec(url.pathname)?.[1];
  switch (`${request.method} ${date ? "/api/admin/puzzles/:date" : url.pathname}`) {
    case "GET /api/admin/puzzles":
      return listPuzzles(env.DB, url.searchParams.get("from") ?? "", url.searchParams.get("to") ?? "", now);
    case "GET /api/admin/page":
      return page(env.DB, url.searchParams);
    case "PUT /api/admin/puzzles/:date":
      return savePuzzle(env.DB, date ?? "", await readJson(request), now);
    case "DELETE /api/admin/puzzles/:date":
      return deletePuzzle(env.DB, date ?? "", now);
    default: {
      const file = /^\/api\/admin\/pool\/([\w.]+)$/.exec(url.pathname)?.[1];
      if (request.method === "GET" && file && POOL_FILES.has(file)) return pool(env.DATA, file, request);
      return fail("bad_request", 404);
    }
  }
}

async function toAdminPuzzles(db: D1Database, rows: readonly PuzzleRow[], now: number): Promise<AdminPuzzle[]> {
  const parsed = rows.map((r) => ({ row: r, lookalikes: parseLookalikes(r.lookalikes) }));
  const titles = await readTitles(
    db,
    parsed.flatMap(({ row, lookalikes }) => [row.answer_slot, ...lookalikes.map((l) => l.slot)]),
  );
  return parsed.map(({ row, lookalikes }) => ({
    date: row.date,
    answerSlot: row.answer_slot,
    answer: titles.get(row.answer_slot) ?? "?",
    category: row.category,
    difficulty: row.difficulty,
    lookalikes: lookalikes.map((l) => ({ ...l, title: titles.get(l.slot) ?? "?" })),
    editable: isEditableDate(row.date, now),
  }));
}

async function listPuzzles(db: D1Database, from: string, to: string, now: number): Promise<Response> {
  const a = dayIndex(from);
  const b = dayIndex(to);
  if (a === null || b === null || b < a || b - a > MAX_ADMIN_RANGE_DAYS) return fail("bad_date");
  const { results } = await db
    .prepare(
      "SELECT date, answer_slot, category, difficulty, lookalikes FROM puzzles WHERE date BETWEEN ? AND ? ORDER BY date",
    )
    .bind(from, to)
    .all<PuzzleRow>();
  return json(await toAdminPuzzles(db, results, now), noStore);
}

/** The page `q` resolves to (or `slot`, for picks from the lookalike pool), with its raw curve. */
async function page(db: D1Database, params: URLSearchParams): Promise<Response> {
  let slot: number | null = null;
  const bySlot = params.get("slot");
  if (bySlot !== null) {
    slot = /^\d{1,9}$/.test(bySlot) ? Number(bySlot) : null;
  } else {
    const key = normalize(params.get("q") ?? "");
    slot = key ? await resolve(db, aliasBucket(key), key) : null;
  }
  const found = slot === null ? null : await readSlot(db, slot);
  if (slot === null || !found) return fail("bad_request", 404, "No article by that name.");
  const used = await db.prepare("SELECT date FROM puzzles WHERE answer_slot = ?").bind(slot).first<{ date: string }>();
  const body: AdminPage = {
    slot,
    title: found.title,
    curve: found.views,
    t0: T0,
    months: monthsOfData(found.views),
    botMonths: found.bot,
    usedOn: used?.date ?? null,
  };
  return json(body, noStore);
}

async function savePuzzle(db: D1Database, date: string, body: unknown, now: number): Promise<Response> {
  // A started day can only be filled while empty: a plain INSERT, which fails if a puzzle exists.
  const fillOnly = isFillableDate(date, now);
  if (!fillOnly && !isEditableDate(date, now)) return fail("bad_date", 400, "That date can't have a puzzle.");
  const request = parseAdminPuzzleRequest(body);
  if (!request) return fail("bad_request", 400, "Check the form: category and five different lookalikes.");

  const slots = [request.answerSlot, ...request.lookalikeSlots];
  const [pages, used, demo] = await Promise.all([
    readSlots(db, slots),
    db.prepare("SELECT date FROM puzzles WHERE answer_slot = ? AND date <> ?").bind(request.answerSlot, date).first<{ date: string }>(),
    db.prepare("SELECT answer_slot, lookalikes FROM puzzles WHERE date = ?").bind(DEMO).first<{ answer_slot: number; lookalikes: string }>(),
  ]);
  const [answer, ...lookalikePages] = pages;
  if (!answer) return fail("bad_request", 400, "The answer isn't a kept article.");
  if (monthsOfData(answer.views) < MIN_ANSWER_MONTHS) {
    return fail("bad_request", 400, `The answer needs at least ${MIN_ANSWER_MONTHS} months of data.`);
  }
  if (used) return fail("bad_request", 400, `That article is already the answer on ${used.date}.`);
  if (demo && [demo.answer_slot, ...parseLookalikes(demo.lookalikes).map((l) => l.slot)].includes(request.answerSlot)) {
    return fail("bad_request", 400, "That article is the demo's answer or one of its lookalikes.");
  }
  if (lookalikePages.length !== LOOKALIKE_COUNT || lookalikePages.some((p) => !p)) {
    return fail("bad_request", 400, "A lookalike isn't a kept article.");
  }

  // Scores come from exact curves here, never from the client (the pool's are approximate).
  const lookalikes = request.lookalikeSlots
    .map((slot, i) => ({ slot, score: score(answer.views, lookalikePages[i]?.views ?? []) }))
    .sort((a, b) => b.score - a.score);
  // letter_hint is no longer read (hints come from the title per guess); the column is NOT NULL, so it gets
  // the first-letters pattern.
  const insert = await db
    .prepare(
      `INSERT ${fillOnly ? "OR IGNORE" : "OR REPLACE"} INTO puzzles (date, answer_slot, category, difficulty, letter_hint, lookalikes) VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(date, request.answerSlot, request.category, request.difficulty, letterPattern(answer.title), JSON.stringify(lookalikes))
    .run();
  if (insert.meta.changes === 0) {
    return fail("bad_date", 400, "That day has started and already has a puzzle, so it can't be changed.");
  }
  clearPuzzleCache();
  const row: PuzzleRow = {
    date,
    answer_slot: request.answerSlot,
    category: request.category,
    difficulty: request.difficulty,
    lookalikes: JSON.stringify(lookalikes),
  };
  const [saved] = await toAdminPuzzles(db, [row], now);
  return json(saved, noStore);
}

async function deletePuzzle(db: D1Database, date: string, now: number): Promise<Response> {
  if (!isEditableDate(date, now)) return fail("bad_date", 400, "Today's, tomorrow's and past puzzles can't be changed.");
  await db.prepare("DELETE FROM puzzles WHERE date = ?").bind(date).run();
  clearPuzzleCache();
  return new Response(null, { status: 204 });
}

/** The lookalike pool, streamed from R2 to the signed-in admin; the browser keeps it for a day. */
async function pool(bucket: R2Bucket, file: string, request: Request): Promise<Response> {
  const object = await bucket.get(`pool/${file}`, { onlyIf: request.headers });
  if (!object) return fail("bad_request", 404, "No lookalike pool yet: run the import.");
  const headers = new Headers({
    "Content-Type": file.endsWith(".json") ? "application/json" : "application/octet-stream",
    "Cache-Control": "private, max-age=86400",
    ETag: object.httpEtag,
  });
  return "body" in object ? new Response(object.body, { headers }) : new Response(null, { status: 304, headers });
}
