import { describe, expect, it } from "vitest";
import { archiveDays, monthLabel, pickMonth, shiftMonth } from "./days";

describe("archive months", () => {
  it("steps across years", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2027-03", -14)).toBe("2026-01");
  });

  it("writes the month out in full, lowercase", () => {
    expect(monthLabel("2026-12")).toBe("december 2026");
  });

  it("keeps the month between EPOCH's and today's", () => {
    expect(pickMonth("2027-01", "2027-03-10")).toBe("2027-01");
    expect(pickMonth("2026-12", "2027-03-10")).toBe("2026-12");
    expect(pickMonth("2026-11", "2027-03-10")).toBe("2027-03");
    expect(pickMonth("2027-04", "2027-03-10")).toBe("2027-03");
    expect(pickMonth("nonsense", "2027-03-10")).toBe("2027-03");
    expect(pickMonth(null, "2027-03-10")).toBe("2027-03");
  });
});

describe("archiveDays", () => {
  const response = {
    month: "2027-03",
    days: ["01", "02", "03", "04", "05", "06"].map((d, i) => ({ date: `2027-03-${d}`, number: 62 + i })),
  };
  it("marks each day from this player's history and saved progress, up to today", () => {
    const days = archiveDays(
      response,
      "2027-03-05",
      { daily: { "2027-03-01": 3, "2027-03-02": 0 }, archive: { "2027-03-03": 6 } },
      (date) => date === "2027-03-04",
    );
    expect(days.map((d) => [d.date, d.state, d.today])).toEqual([
      ["2027-03-01", { kind: "won", guesses: 3 }, false],
      ["2027-03-02", { kind: "lost" }, false],
      ["2027-03-03", { kind: "won", guesses: 6 }, false],
      ["2027-03-04", { kind: "playing" }, false],
      ["2027-03-05", { kind: "open" }, true],
    ]);
  });
});
