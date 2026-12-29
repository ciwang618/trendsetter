import { describe, expect, it } from "vitest";
import letterCases from "../../../fixtures/letter_pattern.json";
import normalizeCases from "../../../fixtures/normalize.json";
import { compareCodePoints, compareSuggestions, letterPattern, normalize, suggestPrefix } from "./normalize.ts";

describe("normalize", () => {
  it.each(normalizeCases.cases)("normalizes $input", ({ input, expected }) => {
    expect(normalize(input)).toBe(expected);
  });
  it("is idempotent", () => {
    for (const { input } of normalizeCases.cases) {
      expect(normalize(normalize(input))).toBe(normalize(input));
    }
  });
});

describe("letterPattern", () => {
  it.each(letterCases.cases)("$title → $expected", ({ title, expected }) => {
    expect(letterPattern(title)).toBe(expected);
  });
});

describe("suggestPrefix", () => {
  it("takes the first two code points of the normalized input", () => {
    expect(suggestPrefix("Squid Game")).toBe("sq");
    expect(suggestPrefix("  S")).toBeNull();
    expect(suggestPrefix("A b")).toBe("a ");
    expect(suggestPrefix("😀😀x")).toBe("😀😀");
    expect(suggestPrefix("Ｓｑ")).toBe("sq");
    expect(suggestPrefix("")).toBeNull();
  });
});

describe("compareCodePoints", () => {
  it("orders by code point, so astral characters sort after the rest of the BMP", () => {
    const words = ["\u{1F383}", "\uFFFD", "b", "a", "ab", ""];
    expect([...words].sort(compareCodePoints)).toEqual(["", "a", "ab", "b", "\uFFFD", "\u{1F383}"]);
    // UTF-16 order would put the pumpkin (surrogates) before U+FFFD.
    expect(["\u{1F383}", "\uFFFD"].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))).toEqual(["\u{1F383}", "\uFFFD"]);
  });

  it("breaks ties between equal keys by title", () => {
    const a = { key: "it", title: "It" };
    const b = { key: "it", title: "IT" };
    expect([a, b].sort(compareSuggestions)).toEqual([b, a]);
  });
});

