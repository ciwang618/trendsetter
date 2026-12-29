/**
 * The pack step: pipeline output → D1 SQL, autocomplete files and the lookalike pool.
 * Run in GitHub Actions on files downloaded from R2; outputs go to a temporary folder there.
 *
 *   node packages/pack/src/cli.ts --in <dir with pages.parquet, meta.json> --out <dir>
 *
 * Writes <out>/d1/*.sql (idempotent INSERT OR REPLACE, one statement per row), <out>/assets/suggest/*.json
 * (deployed with the game as static assets, never served from R2), <out>/r2/pool/... with <out>/r2.json
 * (key/file pairs for `wrangler r2 bulk put`), and <out>/summary.json.
 */
import { createWriteStream, mkdirSync, readFileSync, writeFileSync, type WriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { T0, curveRow } from "@trendsetter/core";
import { asyncBufferFromFile, parquetMetadataAsync, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { PoolBuilder } from "./pool.ts";
import { aliasRows, curveRows, suggestFiles, total, type Page } from "./rows.ts";
import { aliasSql, curveSql } from "./sql.ts";

/** Curve rows per SQL file, so a failed file can be retried alone (about 34 MB each at M = 131). */
export const ROWS_PER_FILE = 500;

export interface PackSummary {
  pages: number;
  months: number;
  curveRows: number;
  aliasRows: number;
  aliasKeys: number;
  sqlFiles: number;
  maxStatementBytes: number;
  suggestFiles: number;
  poolPages: number;
  poolBytes: number;
  seconds: number;
}

export async function pack(input: string, out: string, log: (line: string) => void = console.log): Promise<PackSummary> {
  const meta = JSON.parse(readFileSync(join(input, "meta.json"), "utf8")) as { lastMonth: string; nextSlot: number };
  const [year, month] = meta.lastMonth.split("-").map(Number);
  if (!year || !month) throw new Error(`bad lastMonth ${meta.lastMonth}`);
  const months = year * 12 + (month - 1) - T0 + 1;

  const started = Date.now();
  const file = await asyncBufferFromFile(join(input, "pages.parquet"));
  const metadata = await parquetMetadataAsync(file);
  const pageCount = Number(metadata.num_rows);
  if (pageCount !== meta.nextSlot) throw new Error(`${pageCount} pages but nextSlot is ${meta.nextSlot}`);

  mkdirSync(join(out, "d1"), { recursive: true });
  let sqlFile: WriteStream | undefined;
  let sqlFiles = 0;
  let rowsInFile = 0;
  let curveRowCount = 0;
  let maxStatement = 0;
  function writeStatement(statement: string): void {
    if (!sqlFile || rowsInFile === ROWS_PER_FILE) {
      sqlFile?.end();
      sqlFile = createWriteStream(join(out, "d1", `curves-${String(sqlFiles++).padStart(3, "0")}.sql`));
      rowsInFile = 0;
    }
    sqlFile.write(statement + "\n");
    rowsInFile++;
    maxStatement = Math.max(maxStatement, Buffer.byteLength(statement));
  }

  // Aliases and suggestions need every page, but only titles and aliases: keep those, drop the curves.
  const light: Page[] = [];
  const pool = new PoolBuilder();
  let pending: Page[] = [];
  let expectedSlot = 0;

  function flush(upToRow: number): void {
    const ready = pending.filter((p) => curveRow(p.slot) < upToRow);
    pending = pending.filter((p) => curveRow(p.slot) >= upToRow);
    for (const row of curveRows(ready, months)) {
      writeStatement(curveSql(row));
      curveRowCount++;
    }
  }

  let rowStart = 0;
  for (const group of metadata.row_groups) {
    const rowEnd = rowStart + Number(group.num_rows);
    const rows = await parquetReadObjects({
      file,
      metadata,
      compressors,
      rowStart,
      rowEnd,
      columns: ["slot", "page_id", "title", "aliases", "bot_months", "views"],
    });
    for (const r of rows) {
      const page: Page = {
        slot: Number(r.slot),
        pageId: Number(r.page_id),
        title: String(r.title),
        aliases: (r.aliases as string[] | null) ?? [],
        views: r.views as (number | null)[],
        bot: ((r.bot_months as number[] | null) ?? []).length,
      };
      // Slots are dense and in order (checked), so curve rows complete as the file streams.
      if (page.slot !== expectedSlot++) throw new Error(`slot ${page.slot} out of order`);
      if (page.views.length !== months) throw new Error(`slot ${page.slot} has ${page.views.length} months, expected ${months}`);
      const t = total(page.views);
      pool.add(page, t);
      pending.push(page);
      light.push({ ...page, views: [t] });
    }
    flush(curveRow(rowEnd));
    rowStart = rowEnd;
    log(`read ${rowEnd} of ${pageCount} pages (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  }
  flush(Number.POSITIVE_INFINITY);
  await new Promise<void>((done) => (sqlFile ? sqlFile.end(done) : done()));

  // Totals ride along as one-month "views" so the alias clash rule and suggestion ranking see them.
  const aliases = aliasRows(light);
  const aliasLines = [...aliases].map(([b, map]) => aliasSql(b, map));
  for (const s of aliasLines) maxStatement = Math.max(maxStatement, Buffer.byteLength(s));
  writeFileSync(join(out, "d1", "aliases.sql"), aliasLines.join("\n") + "\n");

  const pairs: { key: string; file: string }[] = [];
  function r2(key: string, body: string | Uint8Array): void {
    const path = join(out, "r2", key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
    pairs.push({ key, file: path });
  }
  const suggest = suggestFiles(light);
  mkdirSync(join(out, "assets", "suggest"), { recursive: true });
  for (const [name, titles] of suggest) writeFileSync(join(out, "assets", name), JSON.stringify(titles));
  const { curves, titles } = pool.build();
  r2("pool/curves.bin", curves);
  r2("pool/titles.json", JSON.stringify(titles));
  writeFileSync(join(out, "r2.json"), JSON.stringify(pairs));

  const summary = {
    pages: pageCount,
    months,
    curveRows: curveRowCount,
    aliasRows: aliases.size,
    aliasKeys: [...aliases.values()].reduce((n, m) => n + Object.keys(m).length, 0),
    sqlFiles: sqlFiles + 1,
    maxStatementBytes: maxStatement,
    suggestFiles: suggest.size,
    poolPages: titles.length,
    poolBytes: curves.byteLength,
    seconds: (Date.now() - started) / 1000,
  };
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
  return summary;
}
