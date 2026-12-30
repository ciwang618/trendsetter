import { describe, expect, it } from "vitest";
import type { Curve } from "./api.ts";
import { poolEncode } from "./layout.ts";
import { poolScores, topRows } from "./pool.ts";
import { score } from "./score.ts";

// A small deterministic generator, so the curves are varied but the test is repeatable.
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe("poolScores", () => {
  const M = 131;
  const rand = rng(7);
  const curve = (): Curve => {
    const start = Math.floor(rand() * 100);
    const scale = 10 ** (1 + rand() * 5);
    const phase = rand() * 6;
    return Array.from({ length: M }, (_, i) =>
      i < start ? null : rand() < 0.03 ? null : Math.round(scale * (1.5 + Math.sin(i / 6 + phase)) * (0.7 + rand() * 0.6)),
    );
  };
  const rows = Array.from({ length: 400 }, curve);
  const pool = new Uint16Array(rows.flatMap((c) => c.map(poolEncode)));

  it("is within a point of score() on every row", () => {
    const answer = curve();
    const got = poolScores(answer, pool, M);
    expect(got).toHaveLength(rows.length);
    for (const [i, c] of rows.entries()) expect(Math.abs((got[i] ?? 0) - score(answer, c))).toBeLessThanOrEqual(1);
  });

  it("scores flat, short and empty overlaps 0, like score()", () => {
    const flat = new Uint16Array([...Array.from({ length: 5 }, () => poolEncode(7)), ...Array.from({ length: 5 }, (_, i) => poolEncode(i))]);
    expect([...poolScores([1, 2, 3, 4, 5], flat, 5)]).toEqual([0, score([1, 2, 3, 4, 5], [0, 1, 2, 3, 4])]);
    expect([...poolScores([null, null, null, 1, 2], flat.subarray(5), 5)]).toEqual([0]); // two shared months
    expect(poolScores([1, 2, 3], new Uint16Array(0), 3)).toHaveLength(0);
  });
});

describe("topRows", () => {
  it("returns the best rows, best first, ties by lower row, skipping some", () => {
    const s = new Uint8Array([5, 90, 40, 90, 100, 7, 40]);
    expect(topRows(s, 3)).toEqual([4, 1, 3]);
    expect(topRows(s, 4, (r) => r === 4)).toEqual([1, 3, 2, 6]);
    expect(topRows(s, 10)).toEqual([4, 1, 3, 2, 6, 5, 0]);
  });
});
