import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { aliasBucket, curveRow, decodeCurve, normalize, readCurve, score, CURVES_PER_ROW } from "@trendsetter/core";
import { describe, expect, it } from "vitest";
import { topLookalikes } from "./lookalikes.ts";
import { SUGGEST_SIZE, aliasRows, curveRows, suggestFiles, total, type Page } from "./rows.ts";
import { MAX_STATEMENT, aliasSql, curveSql, puzzleSql } from "./sql.ts";

const M = 6;
const page = (slot: number, title: string, views: (number | null)[], aliases: string[] = []): Page => ({
  slot,
  pageId: 1000 + slot,
  title,
  aliases,
  views,
  bot: slot % 2,
});
const PAGES = [
  page(0, "Squid Game", [10, 20, 30, 40, 50, 60], ["Squid_Game_(TV)"]),
  page(1, "Squid", [5, 5, 5, 5, 5, 6], ["SQUID GAME"]), // loses the shared key: fewer views
  page(64, "O'Brien's \"Show\"", [null, null, 1, 2, 3, 4]),
  page(65, "Squirrel", [0, 0, 0, 0, 0, 0]),
];

describe("curveRows", () => {
  it("packs 64 slots per row and reads back every curve and title", () => {
    const rows = curveRows(PAGES, M);
    expect(rows.map((r) => r.bucket)).toEqual([0, 1]);
    for (const p of PAGES) {
      const row = rows.find((r) => r.bucket === curveRow(p.slot));
      expect(row && readCurve(row.views, p.slot)).toEqual(p.views);
      expect(row?.meta[p.slot % CURVES_PER_ROW]).toEqual({ page_id: p.pageId, title: p.title, bot: p.bot });
    }
    expect(rows[0]?.meta[2]).toBeNull();
  });

  it("refuses a slot given twice", () => {
    expect(() => curveRows([PAGES[0] as Page, PAGES[0] as Page], M)).toThrow(/twice/);
  });
});

describe("aliasRows", () => {
  it("normalizes keys, buckets them by hash, and gives a shared key to the page with more views", () => {
    const rows = aliasRows(PAGES);
    const lookup = (name: string) => rows.get(aliasBucket(normalize(name)))?.[normalize(name)];
    expect(lookup("squid game")).toBe(0);
    expect(lookup("Squid Game (TV)")).toBe(0);
    expect(lookup("squid")).toBe(1);
    expect(lookup("o'brien's \"show\"")).toBe(64);
    expect(lookup("nothing")).toBeUndefined();
  });

  it("doesn't depend on input order", () => {
    const flat = (rows: Map<number, Record<string, number>>) =>
      [...rows].flatMap(([b, m]) => Object.entries(m).map(([k, v]) => `${b} ${k} ${v}`)).sort((x, y) => x.localeCompare(y));
    expect(flat(aliasRows([...PAGES].reverse()))).toEqual(flat(aliasRows(PAGES)));
  });
});

describe("suggestFiles", () => {
  it("lists each prefix's titles alphabetically", () => {
    expect(suggestFiles(PAGES).get("suggest/73-71.json")).toEqual(["Squid", "Squid Game", "Squirrel"]);
    expect(suggestFiles(PAGES).get("suggest/6f-27.json")).toEqual(["O'Brien's \"Show\""]);
  });

  it("keeps only the most viewed titles of a crowded prefix", () => {
    const many = Array.from({ length: SUGGEST_SIZE + 10 }, (_, i) => page(i, `ab ${String(i).padStart(3, "0")}`, [i, i, i, i, i, i]));
    const titles = suggestFiles(many).get("suggest/61-62.json") ?? [];
    expect(titles).toHaveLength(SUGGEST_SIZE);
    expect(titles).not.toContain("ab 000");
    expect(titles[0]).toBe("ab 010");
  });
});

describe("topLookalikes", () => {
  it("ranks by score against the answer, leaving the answer out", () => {
    const [answer, ...rest] = PAGES as [Page, ...Page[]];
    const ranked = topLookalikes(answer, PAGES, 2);
    expect(ranked.map((l) => l.slot)).not.toContain(answer.slot);
    expect(ranked).toHaveLength(2);
    expect(ranked[0]?.score).toBe(Math.max(...rest.map((p) => score(answer.views, p.views))));
  });
});

describe("SQL", () => {
  function database(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(readFileSync(new URL("../../../apps/worker/migrations/0001_init.sql", import.meta.url), "utf8"));
    return db;
  }

  it("loads into the real schema and reads back exactly, the way the Worker reads it", () => {
    const db = database();
    const rows = curveRows(PAGES, M);
    db.exec([...rows.map(curveSql), ...[...aliasRows(PAGES)].map(([b, m]) => aliasSql(b, m))].join("\n"));
    // Rerunning an import replaces rows instead of failing.
    db.exec(rows.map(curveSql).join("\n"));

    const stride = `(length(views) / ${CURVES_PER_ROW})`;
    const read = db.prepare(`SELECT substr(views, ? * ${stride} + 1, ${stride}) AS views, meta FROM curve_buckets WHERE bucket = ?`);
    for (const p of PAGES) {
      const row = read.get(p.slot % CURVES_PER_ROW, curveRow(p.slot)) as { views: Uint8Array; meta: string };
      expect(decodeCurve(row.views)).toEqual(p.views);
      expect(JSON.parse(row.meta)[p.slot % CURVES_PER_ROW].title).toBe(p.title);
    }
    const key = normalize("O'Brien's \"Show\"");
    const alias = db.prepare("SELECT map FROM alias_buckets WHERE bucket = ?").get(aliasBucket(key)) as { map: string };
    expect(JSON.parse(alias.map)[key]).toBe(64);
  });

  it("writes puzzle rows with quotes escaped", () => {
    const db = database();
    db.exec(puzzleSql({ date: "2027-01-01", answerSlot: 64, category: "Talk show's", letterHint: "o'_____'_ \"____\"", lookalikes: [{ slot: 0, score: 91 }] }));
    expect(db.prepare("SELECT * FROM puzzles").get()).toEqual({
      date: "2027-01-01",
      answer_slot: 64,
      category: "Talk show's",
      difficulty: null,
      pattern_day: null,
      letter_hint: "o'_____'_ \"____\"",
      lookalikes: '[{"slot":0,"score":91}]',
    });
  });

  it("keeps a full-size curve row under D1's statement limit at today's length, and refuses one over it", () => {
    const busy = Array.from({ length: CURVES_PER_ROW }, (_, i) => page(i, `Page ${i} ${"x".repeat(60)}`, new Array(131).fill(4_000_000_000)));
    const statement = curveSql(curveRows(busy, 131)[0] ?? { bucket: 0, views: new ArrayBuffer(0), meta: [] });
    expect(Buffer.byteLength(statement)).toBeLessThan(MAX_STATEMENT);
    const long = busy.map((p) => ({ ...p, views: new Array(200).fill(1) }));
    expect(() => curveSql(curveRows(long, 200)[0] ?? { bucket: 0, views: new ArrayBuffer(0), meta: [] })).toThrow(/exceeds/);
  });

  it("sums totals with missing months as zero", () => {
    expect(total([null, 1, 2])).toBe(3);
  });
});
