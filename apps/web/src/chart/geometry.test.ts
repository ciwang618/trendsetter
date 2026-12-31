import { describe, expect, it } from "vitest";
import { bucketPeaks, dotPath, januaries, runs, tickPath, yearSpan } from "./geometry";

const id = (n: number) => n;

describe("runs", () => {
  it("breaks lines at missing months", () => {
    expect(runs([null, 1, 2, null, 3], id, id)).toEqual([
      [
        [1, 1],
        [2, 2],
      ],
      [[4, 3]],
    ]);
    expect(runs([null, null], id, id)).toEqual([]);
  });
});

describe("dotPath", () => {
  const count = (d: string) => (d.match(/M/g) ?? []).length;
  it("spaces dots evenly and carries the spacing across vertices", () => {
    // Two 10 px segments with a gap of 4: dots at 0, 4, 8, 12, 16, 20.
    expect(count(dotPath([[[0, 0], [10, 0], [20, 0]]], 4, 1))).toBe(6);
  });
  it("draws a lone point as one dot and skips empty runs", () => {
    expect(count(dotPath([[[5, 5]], []], 4, 1))).toBe(1);
  });
  it("restarts at each run", () => {
    expect(count(dotPath([[[0, 0], [3, 0]], [[10, 0], [13, 0]]], 4, 1))).toBe(2);
  });
});

describe("januaries", () => {
  it("finds each January from t0", () => {
    expect(januaries(2016 * 12, 25)).toEqual([
      { i: 0, year: 2016 },
      { i: 12, year: 2017 },
      { i: 24, year: 2018 },
    ]);
    expect(januaries(2016 * 12 + 11, 13)).toEqual([{ i: 1, year: 2017 }]);
  });
  it("ticks every month or quarter, longer at each January", () => {
    const x = (i: number) => i * 10;
    // Starts in November 2016: Nov, Dec, Jan (long), Feb.
    expect(tickPath(2016 * 12 + 10, 4, x, 100, 1, 4, 9)).toBe("M0.5 100v4M10.5 100v4M20.5 100v9M30.5 100v4");
    // Quarters: Jan, Apr, Jul, Oct only.
    expect(tickPath(2016 * 12, 12, x, 100, 3, 4, 9)).toBe("M0.5 100v9M30.5 100v4M60.5 100v4M90.5 100v4");
  });

  it("gives the year span", () => {
    expect(yearSpan(2016 * 12, 131)).toEqual([2016, 2026]);
  });
});

describe("bucketPeaks", () => {
  it("takes each bucket's peak, scaled to 1, missing as 0", () => {
    expect(bucketPeaks([null, 2, 4, 1, 8, null], 3)).toEqual([0.25, 0.5, 1]);
    expect(bucketPeaks([null, null, 0], 3)).toEqual([0, 0, 0]);
  });
});
