import { describe, expect, it } from "vitest";
import fixtures from "../../../fixtures/layout.json";
import { score } from "./score.ts";
import {
  ALIAS_BUCKETS,
  suggestLeaf,
  suggestLeafFile,
  suggestLeaves,
  CURVES_PER_ROW,
  MISSING,
  POOL_MISSING,
  aliasBucket,
  curveRow,
  decodeCurve,
  emptyRow,
  fnv1a32,
  monthsInRow,
  poolDecode,
  poolEncode,
  readCurve,
  suggestFile,
  writeCurve,
} from "./layout.ts";

describe("fnv1a32 and alias buckets (fixtures)", () => {
  it.each(fixtures.hash)("$key", ({ key, hash, bucket }) => {
    expect(fnv1a32(key)).toBe(hash);
    expect(aliasBucket(key)).toBe(bucket);
    expect(bucket).toBeLessThan(ALIAS_BUCKETS);
  });
});

describe("suggestFile (fixtures)", () => {
  it.each(fixtures.suggestFile)("$prefix", ({ prefix, file }) => {
    expect(suggestFile(prefix)).toBe(`suggest/${file}`);
  });
});

describe("curve rows", () => {
  it("puts 64 slots in a row", () => {
    expect(curveRow(0)).toBe(0);
    expect(curveRow(63)).toBe(0);
    expect(curveRow(64)).toBe(1);
    expect(curveRow(333_536)).toBe(5211);
  });

  it("reads back what was written, at its own offset, with gaps as null", () => {
    const blob = emptyRow(5);
    expect(blob.byteLength).toBe(CURVES_PER_ROW * 5 * 4);
    expect(monthsInRow(blob.byteLength)).toBe(5);
    writeCurve(blob, 130, [null, null, 0, 7, 4_000_000_000]);
    writeCurve(blob, 131, [1, 2, 3, 4, 5]);
    expect(readCurve(blob, 130)).toEqual([null, null, 0, 7, 4_000_000_000]);
    expect(readCurve(blob, 131)).toEqual([1, 2, 3, 4, 5]);
    expect(readCurve(blob, 129)).toEqual([null, null, null, null, null]);
    // little-endian on the wire
    expect(new Uint8Array(blob, (131 % 64) * 20, 4)).toEqual(new Uint8Array([1, 0, 0, 0]));
  });

  it("decodes one curve's slice of a row", () => {
    const blob = emptyRow(3);
    writeCurve(blob, 65, [null, 9, 0]);
    const slice = new Uint8Array(blob, (65 % 64) * 12, 12);
    expect(decodeCurve(slice)).toEqual([null, 9, 0]);
    expect(decodeCurve(new Uint8Array(blob, 0, 12))).toEqual([null, null, null]);
  });

  it("takes the month count from the blob, so a longer row still reads", () => {
    const blob = emptyRow(6);
    writeCurve(blob, 0, [1, 2, 3, 4, 5, 6]);
    expect(readCurve(blob, 0)).toHaveLength(6);
  });

  it("refuses curves of the wrong length or values it can't store", () => {
    const blob = emptyRow(3);
    expect(() => writeCurve(blob, 0, [1, 2])).toThrow(RangeError);
    expect(() => writeCurve(blob, 0, [1, -1, 2])).toThrow(RangeError);
    expect(() => writeCurve(blob, 0, [1, 1.5, 2])).toThrow(RangeError);
    expect(() => writeCurve(blob, 0, [1, MISSING, 2])).toThrow(RangeError);
  });
});

describe("lookalike pool encoding", () => {
  it("keeps missing months missing and zero as zero", () => {
    expect(poolEncode(null)).toBe(POOL_MISSING);
    expect(poolDecode(POOL_MISSING)).toBeNull();
    expect(poolEncode(0)).toBe(0);
    expect(poolDecode(0)).toBe(0);
  });

  it("fits the largest monthly views in the data (39 million) and stays within 0.02% of them", () => {
    for (const v of [1, 7, 1234, 39_454_985]) {
      const back = poolDecode(poolEncode(v)) ?? 0;
      expect(poolEncode(v)).toBeLessThan(POOL_MISSING);
      expect(Math.abs(back - v) / v).toBeLessThan(2e-4 * Math.max(1, 1 / v) + 1e-3);
    }
  });

  it("scores within one point of the exact score", () => {
    const a = Array.from({ length: 60 }, (_, i) => Math.round(1000 * (2 + Math.sin(i / 3)) + i * 40));
    const b = Array.from({ length: 60 }, (_, i) => (i < 10 ? null : Math.round(800 * (2 + Math.sin(i / 3 + 0.4)))));
    const approx = (c: (number | null)[]) => c.map((v) => poolDecode(poolEncode(v)));
    expect(Math.abs(score(approx(a), approx(b)) - score(a, b))).toBeLessThanOrEqual(1);
  });
});

describe("complete suggestion lists", () => {
  it("names files like the popular ones, under suggest/all/", () => {
    expect(suggestLeafFile("sq")).toBe("suggest/all/73-71.json");
    expect(suggestLeafFile("")).toBe("suggest/all/.json");
  });

  it("splits crowded prefixes until each list is small enough, keeping every key once", () => {
    const keys = ["jane remover", "jane eyre", "jane", "janet jackson", "japan", "java", "zebra", "jam"];
    const leaves = suggestLeaves(keys, 2);
    const all = [...leaves.values()].flat().sort((a, b) => a - b);
    expect(all).toEqual(keys.map((_, i) => i));
    for (const members of leaves.values()) expect(members.length).toBeLessThanOrEqual(2);
    // "jane" itself is a key and a split prefix: it gets its own list.
    expect(leaves.get("jane")?.map((i) => keys[i])).toEqual(["jane"]);
    expect(leaves.get("z")?.map((i) => keys[i])).toEqual(["zebra"]);
  });

  it("finds the longest prefix with a list, or none", () => {
    const leaves = new Set(["jane ", "jane", "jap", "z"]);
    expect(suggestLeaf("jane rem", leaves)).toBe("jane ");
    expect(suggestLeaf("jane", leaves)).toBe("jane");
    expect(suggestLeaf("zebra", leaves)).toBe("z");
    expect(suggestLeaf("ja", leaves)).toBeNull();
    expect(suggestLeaf("anything", new Set([""]))).toBe("");
  });
});
