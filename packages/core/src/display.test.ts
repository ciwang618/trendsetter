import { describe, expect, it } from "vitest";
import { toDisplay } from "./display.ts";

describe("toDisplay", () => {
  it("scales to 0–1000 by the series max and keeps gaps", () => {
    expect(toDisplay([null, 0, 50, 200, null, 100])).toEqual([null, 0, 250, 1000, null, 500]);
  });
  it("rounds", () => {
    expect(toDisplay([1, 3])).toEqual([333, 1000]);
  });
  it("handles all-zero and all-missing series", () => {
    expect(toDisplay([0, null, 0])).toEqual([0, null, 0]);
    expect(toDisplay([null, null])).toEqual([null, null]);
  });
});
