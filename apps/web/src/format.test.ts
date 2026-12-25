import { describe, expect, it } from "vitest";
import { longDate, withArticle } from "./format";

describe("format", () => {
  it("writes dates out in full, lowercase", () => {
    expect(longDate("2027-01-11")).toBe("monday 11 january");
    expect(longDate("2027-01-13")).toBe("wednesday 13 january");
  });
  it("puts an article before the category", () => {
    expect(withArticle("TV series")).toBe("a tv series");
    expect(withArticle("Event")).toBe("an event");
  });
});
