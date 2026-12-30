import { describe, expect, it } from "vitest";
import { categoryText, longDate } from "./format";

describe("format", () => {
  it("writes dates out in full, lowercase", () => {
    expect(longDate("2027-01-11")).toBe("monday 11 january");
    expect(longDate("2027-01-13")).toBe("wednesday 13 january");
  });
  it("labels the category, lowercase", () => {
    expect(categoryText("TV series")).toBe("category: tv series");
    expect(categoryText("Event")).toBe("category: event");
  });
});
