import { describe, expect, it } from "vitest";
import fixtures from "../../../fixtures/scoring.json";
import { FULL_OVERLAP, score } from "./score.ts";

/** Dummy curve of `len` months with a repeating up-and-down shape. */
const wave = (len: number): number[] =>
  Array.from({ length: len }, (_, i) => [10, 200, 50, 900][i % 4] ?? 0);

describe("score", () => {
  it("is 100 for identical curves with full overlap", () => {
    expect(score(wave(FULL_OVERLAP), wave(FULL_OVERLAP))).toBe(100);
  });

  it("scales down short overlaps", () => {
    expect(score(wave(12), wave(12))).toBe(50); // 12 / 24 of a perfect match
    expect(score(wave(6), wave(6))).toBe(25);
  });

  it("is 0 with fewer than 3 shared months", () => {
    expect(score([1, 2, null, null], [null, 2, 3, 4])).toBe(0);
  });

  it("skips months missing on either side", () => {
    const a: (number | null)[] = wave(FULL_OVERLAP + 2);
    const b: (number | null)[] = [...a];
    a[5] = null;
    b[9] = null;
    expect(score(a, b)).toBe(100); // 24 shared and matching months
  });

  it("treats 0 views as data, not missing", () => {
    const a = Array.from({ length: FULL_OVERLAP }, (_, i) => (i % 2 ? 100 : 0));
    expect(score(a, a)).toBe(100);
  });

  it("is 0 when either series is constant", () => {
    expect(score(Array(30).fill(5), wave(30))).toBe(0);
  });

  it("clips negative correlation to 0", () => {
    const a = wave(FULL_OVERLAP);
    const b = a.map((x) => 1000 - x);
    expect(score(a, b)).toBe(0);
  });

  it("only scores the overlapping length", () => {
    expect(score(wave(FULL_OVERLAP), [...wave(FULL_OVERLAP), 5, 5])).toBe(100);
  });
});

describe("score fixtures", () => {
  it.each(fixtures.cases)("$name", ({ a, b, score: expected }) => {
    expect(score(a, b)).toBe(expected);
  });
});
