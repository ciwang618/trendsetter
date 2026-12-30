import { describe, expect, it } from "vitest";
import type { Progress } from "./reducer";
import { bar, shareText } from "./share";
import { CURVE, LOOKALIKES } from "./test-data";

const g = (title: string, score: number, correct = false) => ({ input: title, title, correct, score, curve: CURVE });
const base = { category: "TV series", letterHint: null, lookalikes: LOOKALIKES, sessionId: "s", resultSent: false };

describe("share", () => {
  it("maps scores to bars by min(6, floor(score / 100 * 7))", () => {
    expect([0, 14, 15, 28, 29, 57, 85, 86, 99, 100].map((s) => bar(s, false)).join("")).toBe("▁▁▂▂▃▄▆▇▇▇");
    expect(bar(40, true)).toBe("█");
  });

  it("writes a solve as n/6", () => {
    const game: Progress = { ...base, guesses: [g("a", 20), g("b", 60), g("c", 91), g("W", 100, true)], answer: "W" };
    expect(shareText(42, game)).toBe("trendsetter #42 · https://trendsettr.pages.dev\n▂▅▇█ 4/6");
  });

  it("names the demo instead of a number", () => {
    const game: Progress = { ...base, guesses: [g("W", 100, true)], answer: "W" };
    expect(shareText(0, game)).toBe("trendsetter demo · https://trendsettr.pages.dev\n█ 1/6");
  });

  it("writes a loss with the closest score", () => {
    const game: Progress = {
      ...base,
      letterHint: "w",
      answer: "W",
      guesses: [g("a", 20), g("b", 60), g("c", 91), g("d", 80), g("e", 60), g("f", 40)],
    };
    expect(shareText(42, game)).toBe("trendsetter #42 · https://trendsettr.pages.dev\n▂▅▇▆▅▃ closest 91");
  });
});
