import {
  DEMO,
  DEMO_NUMBER,
  GUESS_LIMIT,
  dayIndex,
  isServableDate,
  letterPattern,
  normalize,
  puzzleNumber,
  score,
  suggestPrefix,
  toDisplay,
  type Curve,
  type GuessRequest,
  type GuessResponse,
  type IsoDate,
  type Lookalike,
  type PuzzleResponse,
  type ResultRequest,
  type StatsResponse,
} from "@trendsetter/core";
import { ApiFailure, type Api } from "./api";
import data from "./mock-curves.json";

/** Mirrors the pipeline: answers need this many months of data. */
const MIN_ANSWER_MONTHS = 24;
const LOOKALIKES = 5;
const SHARD_SIZE = 200;
const TOP_MISSES = 5;
const MAX_INPUT = 200;

interface Article {
  slot: number;
  title: string;
  /** Normalized title, for the suggest shards. */
  key: string;
  category: string;
  aliases: string[];
  views: Curve;
  total: number;
}

// Built once at load, like the pipeline's write-time work. Slots are dense indexes into ARTICLES.
const ARTICLES: Article[] = data.articles.map((a, slot) => ({
  slot,
  title: a.title,
  key: normalize(a.title),
  category: a.category,
  aliases: a.aliases,
  views: a.views,
  total: a.views.reduce<number>((s, v) => s + (v ?? 0), 0),
}));

/** Shard order: normalized title by code point, then title. Matches Python's default string sort. */
function alphabetical(a: Article, b: Article): number {
  return codePointCompare(a.key, b.key) || codePointCompare(a.title, b.title);
}

function codePointCompare(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i) ?? 0;
    const y = b.codePointAt(j) ?? 0;
    if (x !== y) return x - y;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  return (a.length - i) - (b.length - j);
}

/** Normalized title or alias → slot. On a clash the article with more total views wins. */
const ALIASES = new Map<string, number>();
for (const article of ARTICLES) {
  for (const name of [article.title, ...article.aliases]) {
    const key = normalize(name);
    if (!key) continue;
    const held = ALIASES.get(key);
    const holder = held === undefined ? undefined : ARTICLES[held];
    if (!holder || article.total > holder.total) ALIASES.set(key, article.slot);
  }
}

/** The demo's fixed answer: an established subject with an easy, regular shape. */
const DEMO_TITLE = "Halloween";
const DEMO_ARTICLE = ARTICLES.find((a) => a.title === DEMO_TITLE);

/** The demo answer and its lookalikes. None of them is ever a daily answer: a day shouldn't replay the demo. */
const DEMO_SET = new Set(
  DEMO_ARTICLE
    ? [
        DEMO_ARTICLE.slot,
        ...ARTICLES.filter((a) => a !== DEMO_ARTICLE)
          .map((a) => ({ slot: a.slot, s: score(DEMO_ARTICLE.views, a.views), total: a.total }))
          .sort((p, q) => q.s - p.s || q.total - p.total)
          .slice(0, LOOKALIKES)
          .map((x) => x.slot),
      ]
    : [],
);

const ELIGIBLE = ARTICLES.filter(
  (a) =>
    !DEMO_SET.has(a.slot) &&
    a.views.reduce<number>((n, v) => n + (v == null ? 0 : 1), 0) >= MIN_ANSWER_MONTHS,
);

const BY_VIEWS = [...ARTICLES].sort((a, b) => b.total - a.total);

/** Display curves are computed once per article, as the Worker would at read time from a cached bucket. */
const DISPLAY: Curve[] = ARTICLES.map((a) => toDisplay(a.views));

export interface MockOptions {
  /** The server clock, for the ±1 day rule. */
  now?: () => number;
  /** Simulated round trip. */
  latencyMs?: number;
}

export function createMockApi({ now = Date.now, latencyMs = 0 }: MockOptions = {}): Api {
  const lookalikeCache = new Map<number, Lookalike[]>();
  const results = new Map<IsoDate, Map<string, ResultRequest>>();

  const reply = <T>(value: T): Promise<T> =>
    latencyMs > 0
      ? new Promise((resolve) => setTimeout(() => resolve(value), latencyMs))
      : Promise.resolve(value);
  const fail = (code: "bad_date" | "bad_request"): Promise<never> =>
    latencyMs > 0
      ? new Promise((_, reject) => setTimeout(() => reject(new ApiFailure(code)), latencyMs))
      : Promise.reject(new ApiFailure(code));

  /** The day's answer (or the demo's), or null if the date is not servable. */
  function answerFor(date: string): Article | null {
    if (date === DEMO) return DEMO_ARTICLE ?? null;
    return dailyAnswer(date);
  }

  /** The day's answer; never the demo. Results and stats only exist for days. */
  function dailyAnswer(date: string): Article | null {
    const day = dayIndex(date);
    if (day === null || puzzleNumber(date) === null || !isServableDate(date, now())) return null;
    return ELIGIBLE[day % ELIGIBLE.length] ?? null;
  }

  function lookalikes(answer: Article): Lookalike[] {
    const cached = lookalikeCache.get(answer.slot);
    if (cached) return cached;
    const ranked = ARTICLES.filter((a) => a.slot !== answer.slot)
      .map((a) => ({ a, s: score(answer.views, a.views) }))
      .sort((p, q) => q.s - p.s || q.a.total - p.a.total)
      .slice(0, LOOKALIKES)
      .map(({ a, s }) => ({ title: a.title, score: s }));
    lookalikeCache.set(answer.slot, ranked);
    return ranked;
  }

  return {
    puzzle(date) {
      const answer = answerFor(date);
      const number = date === DEMO ? DEMO_NUMBER : puzzleNumber(date);
      if (!answer || number === null) return fail("bad_date");
      const response: PuzzleResponse = {
        number,
        date,
        t0: data.t0,
        curve: DISPLAY[answer.slot] ?? [],
      };
      return reply(response);
    },

    guess({ date, input, guessNumber }: GuessRequest) {
      const answer = answerFor(date);
      if (!answer) return fail("bad_date");
      if (
        typeof input !== "string" ||
        input.length > MAX_INPUT ||
        !Number.isInteger(guessNumber) ||
        guessNumber < 1 ||
        guessNumber > GUESS_LIMIT
      ) {
        return fail("bad_request");
      }
      const slot = ALIASES.get(normalize(input));
      const guessed = slot === undefined ? undefined : ARTICLES[slot];
      if (!guessed) return reply<GuessResponse>({ status: "not_found" });

      const correct = guessed.slot === answer.slot;
      const response: GuessResponse = {
        status: "ok",
        title: guessed.title,
        correct,
        score: score(answer.views, guessed.views),
        curve: DISPLAY[guessed.slot] ?? [],
        category: answer.category,
      };
      if (!correct && guessNumber === GUESS_LIMIT - 1) response.letterHint = letterPattern(answer.title);
      if (correct || guessNumber === GUESS_LIMIT) {
        response.answer = answer.title;
        response.lookalikes = lookalikes(answer);
      }
      return reply(response);
    },

    result(request: ResultRequest) {
      if (!dailyAnswer(request.date)) return fail("bad_date");
      if (!validResult(request)) return fail("bad_request");
      let day = results.get(request.date);
      if (!day) results.set(request.date, (day = new Map()));
      // Insert-or-ignore on (date, sessionId).
      if (!day.has(request.sessionId)) day.set(request.sessionId, request);
      return reply(undefined);
    },

    stats(date) {
      const answer = dailyAnswer(date);
      if (!answer) return fail("bad_date");
      return reply(statsFor(date, answer, results.get(date)));
    },

    suggest(prefix) {
      const key = normalize(prefix);
      if (suggestPrefix(key) !== key) return reply([]);
      // The most viewed titles with the prefix, listed alphabetically so the order doesn't hint at popularity.
      const picked: Article[] = [];
      for (const a of BY_VIEWS) {
        if (a.key.startsWith(key)) picked.push(a);
        if (picked.length === SHARD_SIZE) break;
      }
      picked.sort(alphabetical);
      return reply(picked.map((a) => a.title));
    },
  };

  /** Seeded crowd so the end screen has something to show, plus every result posted to this mock. */
  function statsFor(
    date: IsoDate,
    answer: Article,
    posted: Map<string, ResultRequest> | undefined,
  ): StatsResponse {
    const rand = mulberry32(dayIndex(date) ?? 0);
    const outcomes = Array.from({ length: GUESS_LIMIT + 1 }, () => Math.floor(rand() * 60));
    const misses = new Map<string, number>();
    for (const [i, l] of lookalikes(answer).entries()) misses.set(l.title, 40 - i * 7);
    for (const r of posted?.values() ?? []) {
      const i = r.solvedIn ?? GUESS_LIMIT + 1;
      outcomes[i - 1] = (outcomes[i - 1] ?? 0) + 1;
      for (const m of r.misses) misses.set(m, (misses.get(m) ?? 0) + 1);
    }
    const topMisses = [...misses]
      .sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0]))
      .slice(0, TOP_MISSES)
      .map(([title, count]) => ({ title, count }));
    return { outcomes, topMisses };
  }
}

function validResult(r: ResultRequest): boolean {
  const solvedOk =
    r.solvedIn === null ||
    (Number.isInteger(r.solvedIn) && r.solvedIn >= 1 && r.solvedIn <= GUESS_LIMIT);
  return (
    typeof r.sessionId === "string" &&
    r.sessionId.length > 0 &&
    r.sessionId.length <= 64 &&
    solvedOk &&
    Number.isInteger(r.bestScore) &&
    r.bestScore >= 0 &&
    r.bestScore <= 100 &&
    Array.isArray(r.misses) &&
    r.misses.length <= GUESS_LIMIT &&
    r.misses.every((m) => typeof m === "string")
  );
}

/** Small deterministic PRNG for the seeded stats. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** For tests: the answer the mock picks for a date, ignoring the clock. */
export function mockAnswerTitle(date: IsoDate): string | null {
  if (date === DEMO) return DEMO_TITLE;
  const day = dayIndex(date);
  return day === null ? null : (ELIGIBLE[day % ELIGIBLE.length]?.title ?? null);
}
