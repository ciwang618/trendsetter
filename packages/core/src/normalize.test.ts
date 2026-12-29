import { describe, expect, it } from "vitest";
import letterCases from "../../../fixtures/letter_pattern.json";
import normalizeCases from "../../../fixtures/normalize.json";
import { letterPattern, normalize, suggestPrefix } from "./normalize.ts";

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
