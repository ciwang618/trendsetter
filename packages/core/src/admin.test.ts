import { describe, expect, it } from "vitest";
import { isEditableDate, isFillableDate, monthsOfData, parseAdminPuzzleRequest } from "./admin.ts";

describe("isEditableDate", () => {
  const now = Date.parse("2027-03-10T12:00:00Z");
  it.each([
    ["2027-03-12", true],
    ["2027-06-01", true],
    ["2027-03-11", false], // already started in the earliest time zones
    ["2027-03-10", false],
    ["2027-01-01", false],
    ["2027-02-30", false],
    ["demo", false],
  ])("%s → %s", (date, ok) => {
    expect(isEditableDate(date, now)).toBe(ok);
  });
});

describe("isFillableDate", () => {
  const now = Date.parse("2027-03-10T12:00:00Z");
  it.each([
    ["2027-03-11", true], // started, so only an empty one can be filled
    ["2027-03-10", true],
    ["2026-12-30", true], // EPOCH
    ["2026-12-29", false], // before EPOCH
    ["2027-03-12", false], // still editable, not just fillable
    ["demo", false],
  ])("%s → %s", (date, ok) => {
    expect(isFillableDate(date, now)).toBe(ok);
  });
});

describe("monthsOfData", () => {
  it("counts months with data, zero included", () => {
    expect(monthsOfData([null, null, 0, 5])).toBe(2);
  });
});

describe("parseAdminPuzzleRequest", () => {
  const ok = { answerSlot: 10, category: " TV series ", difficulty: 2, letterHint: "s____ g___", lookalikeSlots: [1, 2, 3, 4, 5] };

  it("accepts a valid save and trims the category", () => {
    expect(parseAdminPuzzleRequest(ok)).toEqual({ ...ok, category: "TV series" });
    expect(parseAdminPuzzleRequest({ ...ok, difficulty: null })).not.toBeNull();
  });

  it.each([
    ["no category", { ...ok, category: "  " }],
    ["long category", { ...ok, category: "x".repeat(61) }],
    ["no hint", { ...ok, letterHint: "" }],
    ["difficulty 0", { ...ok, difficulty: 0 }],
    ["difficulty 6", { ...ok, difficulty: 6 }],
    ["four lookalikes", { ...ok, lookalikeSlots: [1, 2, 3, 4] }],
    ["repeated lookalike", { ...ok, lookalikeSlots: [1, 1, 3, 4, 5] }],
    ["answer as lookalike", { ...ok, lookalikeSlots: [10, 2, 3, 4, 5] }],
    ["negative slot", { ...ok, answerSlot: -1 }],
    ["fractional slot", { ...ok, answerSlot: 1.5 }],
    ["not an object", [ok]],
  ])("refuses: %s", (_name, body) => {
    expect(parseAdminPuzzleRequest(body)).toBeNull();
  });
});
