// Fails when the JS loaded up front (the entry and its modulepreloads in dist/index.html) is over budget.
// Budget from docs/spec.md: 175 KB gzipped, a guard against big mistakes (a heavy dependency, the mock shipping). Lazy chunks (the mock) don't count.
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const LIMIT = 175_000;
const dist = new URL("../dist/", import.meta.url);
const html = readFileSync(new URL("index.html", dist), "utf8");
const files = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
if (files.length === 0) throw new Error("no JS found in dist/index.html; run vite build first");
let total = 0;
for (const f of new Set(files)) {
  const size = gzipSync(readFileSync(new URL(f, dist))).length;
  total += size;
  console.log(`${(size / 1000).toFixed(1).padStart(7)} kB  ${f}`);
}
console.log(`${(total / 1000).toFixed(1).padStart(7)} kB  initial JS, gzipped (limit ${LIMIT / 1000} kB)`);
if (total > LIMIT) process.exit(1);
