import { env } from "cloudflare:test";
import {
  CURVES_PER_ROW,
  aliasBucket,
  curveRow,
  emptyRow,
  normalize,
  score,
  writeCurve,
  type AdminPage,
  type AdminPuzzle,
  type SlotMeta,
} from "@trendsetter/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAccessKeys, type FetchKeys } from "../src/access.ts";
import { admin } from "../src/admin.ts";
import worker from "../src/index.ts";

const M = 30;
const NOW = Date.parse("2027-03-10T12:00:00Z");
const TEAM = "https://team.cloudflareaccess.com";
const AUD = "test-aud";
const wave = (phase: number): number[] => Array.from({ length: M }, (_, i) => Math.round(1000 * (2 + Math.sin(i / 3 + phase))));

// Slot 0 answers 2027-03-20; slot 9 is the demo; slot 8 has too few months; 1–7 are free.
const PAGES: { slot: number; title: string; views: (number | null)[]; bot?: number }[] = [
  ...Array.from({ length: 8 }, (_, slot) => ({ slot, title: `Page ${slot}`, views: wave(slot / 2), bot: slot })),
  { slot: 8, title: "Young", views: [...new Array<null>(M - 10).fill(null), ...wave(0).slice(0, 10)] },
  { slot: 9, title: "Halloween", views: wave(5) },
  { slot: 70, title: "Far Away", views: wave(9) },
];
const ok = { answerSlot: 1, category: "Thing", difficulty: 3, letterHint: "p___ 1", lookalikeSlots: [2, 3, 4, 5, 70] };

beforeAll(async () => {
  const rows = new Map<number, { views: ArrayBuffer; meta: SlotMeta[] }>();
  const aliases = new Map<number, Record<string, number>>();
  for (const p of PAGES) {
    const r = curveRow(p.slot);
    let row = rows.get(r);
    if (!row) rows.set(r, (row = { views: emptyRow(M), meta: new Array<SlotMeta>(CURVES_PER_ROW).fill(null) }));
    writeCurve(row.views, p.slot, p.views);
    row.meta[p.slot % CURVES_PER_ROW] = { page_id: p.slot, title: p.title, bot: p.bot ?? 0 };
    const key = normalize(p.title);
    aliases.set(aliasBucket(key), { ...aliases.get(aliasBucket(key)), [key]: p.slot });
  }
  const puzzle = env.DB.prepare(
    "INSERT INTO puzzles (date, answer_slot, category, letter_hint, lookalikes) VALUES (?, ?, ?, ?, ?)",
  );
  await env.DB.batch([
    ...[...rows].map(([b, r]) =>
      env.DB.prepare("INSERT INTO curve_buckets (bucket, views, meta) VALUES (?, ?, ?)").bind(b, r.views, JSON.stringify(r.meta)),
    ),
    ...[...aliases].map(([b, map]) =>
      env.DB.prepare("INSERT INTO alias_buckets (bucket, map) VALUES (?, ?)").bind(b, JSON.stringify(map)),
    ),
    puzzle.bind("2027-03-20", 0, "Thing", "p___ 0", JSON.stringify([2, 3, 4, 5, 6].map((slot) => ({ slot, score: 50 })))),
    puzzle.bind("2027-03-10", 7, "Thing", "p___ 7", JSON.stringify([2, 3, 4, 5, 6].map((slot) => ({ slot, score: 50 })))),
    puzzle.bind("demo", 9, "Holiday", "h________", JSON.stringify([6, 2, 3, 4, 5].map((slot) => ({ slot, score: 50 })))),
  ]);
  await env.DATA.put("pool/titles.json", '[[0,"Page 0"]]');
});

// --- Access tokens, signed with a key made for the test ---
let keys: CryptoKeyPair;
let jwk: JsonWebKey & { kid: string };
const fetchKeys: FetchKeys = async () => [jwk];
const b64url = (bytes: Uint8Array | string): string =>
  btoa(typeof bytes === "string" ? bytes : String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

async function token(claims: Record<string, unknown> = {}, kid = "k1"): Promise<string> {
  const header = b64url(JSON.stringify({ alg: "RS256", kid }));
  const payload = b64url(JSON.stringify({ aud: [AUD], iss: TEAM, exp: NOW / 1000 + 600, email: "me@example.com", ...claims }));
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  jwk = { ...((await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey), kid: "k1" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  clearAccessKeys();
});

const configured = { ...env, ADMIN_API: "true", ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };

async function call(method: string, path: string, body?: unknown, jwt?: string | null): Promise<Response> {
  const headers = new Headers();
  const t = jwt === undefined ? await token() : jwt;
  if (t) headers.set("Cf-Access-Jwt-Assertion", t);
  const init: RequestInit = { method, headers };
  if (body !== undefined) init.body = JSON.stringify(body);
  return admin(new Request(`https://trendsetter.test${path}`, init), configured, NOW, fetchKeys);
}

describe("the Access check", () => {
  const viaRouter = async (e: Env) =>
    worker.fetch(
      new Request<unknown, IncomingRequestCfProperties>("https://trendsetter.test/api/admin/puzzles?from=2027-03-01&to=2027-03-31", {
        headers: { "Cf-Access-Jwt-Assertion": await token() },
      }),
      e,
    );

  it("doesn't exist on the players' Worker, even with Access settings and a valid token", async () => {
    const response = await viaRouter({ ...env, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ADMIN_DEV_BYPASS: "true" });
    expect(response.status).toBe(404);
  });

  it("refuses every admin route on the admin Worker when Access isn't configured", async () => {
    const response = await viaRouter({ ...env, ADMIN_API: "true" });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "forbidden" });
  });

  it.each<[string, () => Promise<string | null>]>([
    ["no token", async () => null],
    ["a garbled token", async () => "a.b.c"],
    ["another application", async () => token({ aud: ["other"] })],
    ["another team", async () => token({ iss: "https://evil.cloudflareaccess.com" })],
    ["an expired token", async () => token({ exp: NOW / 1000 - 3600 })],
    ["a token not valid yet", async () => token({ nbf: NOW / 1000 + 3600 })],
    ["an unknown key", async () => token({}, "k2")],
    ["a tampered payload", async () => {
      const [h, , s] = (await token()).split(".");
      return `${h}.${b64url(JSON.stringify({ aud: [AUD], iss: TEAM, exp: NOW / 1000 + 600, email: "x@y" }))}.${s}`;
    }],
  ])("refuses %s", async (_name, make) => {
    expect((await call("GET", "/api/admin/page?q=page 1", undefined, await make())).status).toBe(403);
  });

  it("refuses unknown admin paths after the check", async () => {
    expect((await call("GET", "/api/admin/nothing")).status).toBe(404);
    expect((await call("POST", "/api/admin/puzzles")).status).toBe(404);
  });

  it("skips the check only for the local dev flag on localhost", async () => {
    const dev = { ...env, ADMIN_DEV_BYPASS: "true" };
    const at = (host: string) => admin(new Request(`http://${host}/api/admin/page?q=page 1`), dev, NOW, fetchKeys);
    expect((await at("localhost:8787")).status).toBe(200);
    expect((await at("trendsetter.test")).status).toBe(403);
  });
});

describe("GET /api/admin/page", () => {
  it("resolves a name to the raw curve, months, bot months and earlier use", async () => {
    const body = (await (await call("GET", "/api/admin/page?q=PAGE_0")).json()) as AdminPage;
    expect(body).toMatchObject({ slot: 0, title: "Page 0", months: M, botMonths: 0, usedOn: "2027-03-20" });
    expect(body.curve).toEqual(PAGES[0]?.views);
    const young = (await (await call("GET", "/api/admin/page?slot=8")).json()) as AdminPage;
    expect(young).toMatchObject({ title: "Young", months: 10, usedOn: null });
  });

  it("404s for unknown names and empty slots", async () => {
    expect((await call("GET", "/api/admin/page?q=nope")).status).toBe(404);
    expect((await call("GET", "/api/admin/page?slot=20")).status).toBe(404);
    expect((await call("GET", "/api/admin/page?slot=-1")).status).toBe(404);
  });
});

describe("puzzles", () => {
  it("lists a range with titles and which dates can still change", async () => {
    const list = (await (await call("GET", "/api/admin/puzzles?from=2027-03-01&to=2027-03-31")).json()) as AdminPuzzle[];
    expect(list.map((p) => [p.date, p.answer, p.editable])).toEqual([
      ["2027-03-10", "Page 7", false],
      ["2027-03-20", "Page 0", true],
    ]);
    expect(list[1]?.lookalikes[0]).toEqual({ slot: 2, score: 50, title: "Page 2" });
  });

  it.each(["from=2027-03-31&to=2027-03-01", "from=2027-01-01&to=2027-12-31", "from=x&to=2027-03-01", ""])(
    "refuses the range %j",
    async (q) => {
      expect((await call("GET", `/api/admin/puzzles?${q}`)).status).toBe(400);
    },
  );

  it("saves a puzzle with exact scores, best first, and the game serves it", async () => {
    const response = await call("PUT", "/api/admin/puzzles/2027-03-25", ok);
    expect(response.status).toBe(200);
    const saved = (await response.json()) as AdminPuzzle;
    const answer = PAGES[1]?.views ?? [];
    const expected = ok.lookalikeSlots
      .map((slot) => ({ slot, score: score(answer, PAGES.find((p) => p.slot === slot)?.views ?? []) }))
      .sort((a, b) => b.score - a.score);
    expect(saved.lookalikes.map(({ slot, score: s }) => ({ slot, score: s }))).toEqual(expected);
    expect(saved).toMatchObject({ date: "2027-03-25", answer: "Page 1", category: "Thing", difficulty: 3, editable: true });

    // Changing it again replaces the row.
    expect((await call("PUT", "/api/admin/puzzles/2027-03-25", { ...ok, category: "Other" })).status).toBe(200);
    const row = await env.DB.prepare("SELECT category FROM puzzles WHERE date = '2027-03-25'").first<{ category: string }>();
    expect(row?.category).toBe("Other");

    expect((await call("DELETE", "/api/admin/puzzles/2027-03-25")).status).toBe(204);
    expect(await env.DB.prepare("SELECT 1 FROM puzzles WHERE date = '2027-03-25'").first()).toBeNull();
  });

  it.each<[string, string, unknown, string]>([
    ["today, which already has a puzzle", "2027-03-10", ok, "already has a puzzle"],
    ["a date before EPOCH", "2026-12-01", ok, "can't have a puzzle"],
    ["a malformed date", "2027-02-30", ok, "can't have a puzzle"],
    ["a bad body", "2027-03-25", { ...ok, lookalikeSlots: [2, 2, 3, 4, 5] }, "Check the form"],
    ["an answer already used", "2027-03-25", { ...ok, answerSlot: 0, lookalikeSlots: [2, 3, 4, 5, 6] }, "2027-03-20"],
    ["the demo's answer", "2027-03-25", { ...ok, answerSlot: 9 }, "demo"],
    ["a demo lookalike", "2027-03-25", { ...ok, answerSlot: 6, lookalikeSlots: [1, 2, 3, 4, 5] }, "demo"],
    ["too few months", "2027-03-25", { ...ok, answerSlot: 8 }, "24 months"],
    ["a missing answer", "2027-03-25", { ...ok, answerSlot: 20 }, "kept article"],
    ["a missing lookalike", "2027-03-25", { ...ok, lookalikeSlots: [2, 3, 4, 5, 21] }, "kept article"],
  ])("refuses to save for %s", async (_name, date, body, reason) => {
    const response = await call("PUT", `/api/admin/puzzles/${date}`, body);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { reason: string }).reason).toContain(reason);
  });

  it("fills a started day only while it's empty, and never deletes it", async () => {
    // Tomorrow and a past day have started but have no puzzle: they can be filled once.
    for (const date of ["2027-03-11", "2027-02-01"]) {
      // Slots 1 and 70 aren't the demo's or another date's answer.
      const answerSlot = date === "2027-03-11" ? 1 : 70;
      const lookalikeSlots = [2, 3, 4, 5, 6];
      const first = await call("PUT", `/api/admin/puzzles/${date}`, { ...ok, answerSlot, lookalikeSlots });
      expect(first.status).toBe(200);
      expect(((await first.json()) as AdminPuzzle).editable).toBe(false);
      const again = await call("PUT", `/api/admin/puzzles/${date}`, { ...ok, answerSlot, lookalikeSlots, category: "Changed" });
      expect(again.status).toBe(400);
      expect((await call("DELETE", `/api/admin/puzzles/${date}`)).status).toBe(400);
      const row = await env.DB.prepare("SELECT category FROM puzzles WHERE date = ?").bind(date).first<{ category: string }>();
      expect(row?.category).toBe("Thing");
    }
  });

  it("refuses to delete today's puzzle", async () => {
    expect((await call("DELETE", "/api/admin/puzzles/2027-03-10")).status).toBe(400);
  });

  it("re-saving a date keeps its own answer allowed", async () => {
    expect((await call("PUT", "/api/admin/puzzles/2027-03-20", { ...ok, answerSlot: 0, lookalikeSlots: [2, 3, 4, 5, 6] })).status).toBe(200);
  });
});

describe("GET /api/admin/pool", () => {
  it("streams pool files from R2 and nothing else", async () => {
    const response = await call("GET", "/api/admin/pool/titles.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=86400");
    expect(await response.text()).toBe('[[0,"Page 0"]]');
    expect((await call("GET", "/api/admin/pool/curves.bin")).status).toBe(404); // not uploaded in this test
    expect((await call("GET", "/api/admin/pool/secret.txt")).status).toBe(404);
  });
});
