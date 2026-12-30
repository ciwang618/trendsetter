import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  CURVES_PER_ROW,
  SUGGEST_INDEX,
  SUGGEST_LEAF_MAX,
  aliasBucket,
  curveRow,
  decodeCurve,
  normalize,
  poolDecode,
  score,
  suggestLeaf,
  suggestLeafFile,
} from "@trendsetter/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pack, type PackSummary } from "./pack.ts";

// Synthetic input (test-data/make_fixture.py): 3000 pages, 12 months, two row groups, made-up curves.
const input = new URL("../test-data", import.meta.url).pathname;
let out: string;
let summary: PackSummary;
let db: DatabaseSync;

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), "pack-test-"));
  // The fixture has no Halloween, so a fixture page stands in as the demo.
  summary = await pack(input, out, { demoTitle: "Page 0100", log: () => {} });
  db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../../apps/worker/migrations/0001_init.sql", import.meta.url), "utf8"));
  for (const f of readdirSync(join(out, "d1")).sort()) db.exec(readFileSync(join(out, "d1", f), "utf8"));
});
afterAll(() => {
  rmSync(out, { recursive: true, force: true });
});

const expected = (slot: number) =>
  Array.from({ length: 12 }, (_, m) =>
    slot === 7 ? 0 : m < slot % 5 ? null : Math.trunc(1000 + 900 * Math.sin(slot + m) + (3000 - slot)),
  );

describe("pack on a parquet file", () => {
  it("writes the demo's puzzle with exact lookalike scores", () => {
    const row = db.prepare("SELECT * FROM puzzles WHERE date = 'demo'").get() as Record<string, unknown>;
    expect(row).toMatchObject({ answer_slot: 100, category: "Holiday", letter_hint: "p___ 0100" });
    const lookalikes = JSON.parse(String(row.lookalikes)) as { slot: number; score: number }[];
    expect(lookalikes).toHaveLength(5);
    expect(lookalikes).toEqual(summary.demo?.lookalikes.map(({ slot, score: s }) => ({ slot, score: s })));
    expect(summary.demo?.lookalikes.map((l) => l.title)).toEqual(lookalikes.map((l) => (l.slot < 5 ? expect.any(String) : `Page ${String(l.slot).padStart(4, "0")}`)));
    expect(lookalikes.map((l) => l.slot)).not.toContain(100);
    const scores = lookalikes.map((l) => l.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(scores[0]).toBe(score(expected(100), expected(lookalikes[0]?.slot ?? 0)));
  });

  it("skips the demo puzzle when its title isn't in the data", async () => {
    const other = mkdtempSync(join(tmpdir(), "pack-test-"));
    try {
      const lines: string[] = [];
      const s = await pack(input, other, { demoTitle: "No Such Page", log: (l) => lines.push(l) });
      expect(s.demo).toBeNull();
      expect(readdirSync(join(other, "d1"))).not.toContain("puzzles-demo.sql");
      expect(lines.some((l) => l.includes("No Such Page"))).toBe(true);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("summarizes what it wrote", () => {
    expect(summary).toMatchObject({ pages: 3000, months: 12, curveRows: Math.ceil(3000 / 64), poolPages: 3000 });
    expect(summary.maxStatementBytes).toBeLessThan(100_000);
  });

  it("writes every curve so the Worker's read returns it exactly", () => {
    const stride = `(length(views) / ${CURVES_PER_ROW})`;
    const read = db.prepare(`SELECT substr(views, ? * ${stride} + 1, ${stride}) AS views, meta FROM curve_buckets WHERE bucket = ?`);
    for (const slot of [0, 2, 7, 63, 64, 2047, 2048, 2999]) {
      const row = read.get(slot % CURVES_PER_ROW, curveRow(slot)) as { views: Uint8Array; meta: string };
      expect(decodeCurve(row.views)).toEqual(expected(slot));
      const meta = JSON.parse(row.meta)[slot % CURVES_PER_ROW];
      expect(meta.page_id).toBe(5000 + slot);
    }
    expect((db.prepare("SELECT count(*) AS n FROM curve_buckets").get() as { n: number }).n).toBe(47);
  });

  it("resolves titles and aliases, giving shared keys to the more viewed page", () => {
    const resolve = (name: string) => {
      const key = normalize(name);
      const row = db.prepare("SELECT map FROM alias_buckets WHERE bucket = ?").get(aliasBucket(key)) as { map: string } | undefined;
      return row ? (JSON.parse(row.map) as Record<string, number>)[key] : undefined;
    };
    expect(resolve("Squid Game")).toBe(0);
    expect(resolve("squid game (tv)")).toBe(0);
    expect(resolve("Squid")).toBe(1);
    expect(resolve("elodie")).toBe(3);
    expect(resolve("오징어 게임")).toBe(4);
    expect(resolve("page2999")).toBe(2999);
    expect(resolve("not a page")).toBeUndefined();
  });

  it("writes autocomplete files as static assets, never for R2", () => {
    const sq = JSON.parse(readFileSync(join(out, "assets", "suggest/73-71.json"), "utf8"));
    expect(sq).toEqual(["Squid", "Squid Game"]);
    const pa = JSON.parse(readFileSync(join(out, "assets", "suggest/70-61.json"), "utf8")) as string[];
    expect(pa).toHaveLength(200);
    const pairs = JSON.parse(readFileSync(join(out, "r2.json"), "utf8")) as { key: string; file: string }[];
    expect(pairs.map((p) => p.key).sort((a, b) => a.localeCompare(b))).toEqual(["pool/curves.bin", "pool/titles.json"]);
  });

  it("writes complete autocomplete lists that reach every title, beyond the popular 200", () => {
    const read = (name: string) => JSON.parse(readFileSync(join(out, "assets", name), "utf8")) as string[];
    const index = read(SUGGEST_INDEX);
    const leaves = new Set(index);
    expect(summary.completeLists).toBe(index.length);
    // "page " holds about 3,000 titles, so it is split into smaller lists.
    expect(index.some((p) => p.startsWith("page ") && p.length > "page ".length)).toBe(true);
    const lists = new Map(index.map((p) => [p, read(suggestLeafFile(p))]));
    let count = 0;
    for (const titles of lists.values()) {
      expect(titles.length).toBeLessThanOrEqual(SUGGEST_LEAF_MAX);
      count += titles.length;
    }
    const titles = db.prepare("SELECT meta FROM curve_buckets").all() as { meta: string }[];
    const all = new Set(titles.flatMap((r) => (JSON.parse(r.meta) as ({ title: string } | null)[]).flatMap((m) => (m ? [m.title] : []))));
    expect(count).toBe(all.size); // each title once
    for (const title of all) {
      const leaf = suggestLeaf(normalize(title), leaves);
      expect(leaf === null ? [] : lists.get(leaf)).toContain(title);
    }
    // A title outside its popular two-letter file is still in its complete list.
    expect(read("suggest/70-61.json")).not.toContain("Page 2999");
    expect(lists.get(suggestLeaf("page 2999", leaves) ?? "")).toContain("Page 2999");
  });

  it("writes the lookalike pool for R2", () => {
    const titles = JSON.parse(readFileSync(join(out, "r2", "pool/titles.json"), "utf8")) as [number, string][];
    const curves = readFileSync(join(out, "r2", "pool/curves.bin"));
    expect(curves.byteLength).toBe(titles.length * 12 * 2);
    const i = titles.findIndex(([slot]) => slot === 2);
    const first = new DataView(curves.buffer, curves.byteOffset).getUint16(i * 24 + 2 * 2, true);
    expect(poolDecode(first)).toBeCloseTo(expected(2)[2] ?? 0, -1);
    expect(poolDecode(new DataView(curves.buffer, curves.byteOffset).getUint16(i * 24, true))).toBeNull();
  });
});
