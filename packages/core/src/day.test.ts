import { describe, expect, it } from "vitest";
import fixtures from "../../../fixtures/day.json";
import { EPOCH, addDays, archiveRange, dayIndex, isArchiveDate, isServableDate, localDate, puzzleNumber } from "./day.ts";

describe("day", () => {
  it("rejects malformed and impossible dates", () => {
    expect(dayIndex("2026-2-1")).toBeNull();
    expect(dayIndex("2026-02-31")).toBeNull();
    expect(dayIndex("2028-02-29")).not.toBeNull(); // leap year
  });
  it("numbers puzzles from the epoch", () => {
    expect(puzzleNumber("2026-12-30")).toBe(1);
    expect(puzzleNumber("2027-02-01")).toBe(34);
    expect(puzzleNumber("2026-12-29")).toBeNull();
  });
  it("accepts only ±1 day around the server's UTC date", () => {
    const now = Date.parse("2027-03-10T12:00:00Z");
    expect(isServableDate("2027-03-09", now)).toBe(true);
    expect(isServableDate("2027-03-11", now)).toBe(true);
    expect(isServableDate("2027-03-12", now)).toBe(false);
  });
  it("formats the local date with padding", () => {
    expect(localDate(new Date(2027, 0, 5))).toBe("2027-01-05");
  });
});
describe("addDays", () => {
  it("crosses months, years and leap days", () => {
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2027-02-28", 1)).toBe("2027-03-01");
    expect(addDays("2027-02-30", 1)).toBeNull();
  });
});

describe("day fixtures", () => {
  it("uses the fixture epoch", () => {
    expect(EPOCH).toBe(fixtures.epoch);
  });
  it.each(fixtures.numbers)("numbers $date", ({ date, number }) => {
    expect(puzzleNumber(date)).toBe(number);
  });
  it.each(fixtures.servable)("serves $date at $now: $ok", ({ date, now, ok }) => {
    expect(isServableDate(date, Date.parse(now))).toBe(ok);
  });

  it.each(fixtures.archive)("archive has $date at $now: $ok", ({ date, now, ok }) => {
    expect(isArchiveDate(date, Date.parse(now))).toBe(ok);
  });
  it.each(fixtures.archiveRange)("archive range of $month at $now", ({ month, now, range }) => {
    expect(archiveRange(month, Date.parse(now))).toEqual(range);
  });
});
