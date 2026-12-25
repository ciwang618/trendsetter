import { describe, expect, it } from "vitest";
import { filterShard } from "./suggest";

const shard = ["Squid Game", "Squid Games (disambiguation)", "Squidward", "Squirrel", "Squash"].map((title) => ({
  title,
  key: title.toLowerCase(),
}));

describe("filterShard", () => {
  it("keeps shard order, matches the normalized prefix and skips guessed titles", () => {
    expect(filterShard(shard, "SQUID_G", new Set()).map((s) => s.title)).toEqual([
      "Squid Game",
      "Squid Games (disambiguation)",
    ]);
    expect(filterShard(shard, "squi", new Set(["Squidward"])).map((s) => s.title)).toEqual([
      "Squid Game",
      "Squid Games (disambiguation)",
      "Squirrel",
    ]);
  });
  it("shows at most six", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ title: `Sq ${i}`, key: `sq ${i}` }));
    expect(filterShard(many, "sq", new Set())).toHaveLength(6);
  });
});
