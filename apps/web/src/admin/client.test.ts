import { poolEncode } from "@trendsetter/core";
import { describe, expect, it, vi } from "vitest";
import { AdminError, createAdminClient, parsePool } from "./client";

const reply = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

describe("admin client", () => {
  it("sends saves as JSON PUTs and returns the saved puzzle", async () => {
    const fetcher = vi.fn(async (_input: string, _init?: RequestInit) => reply(200, { date: "2027-03-25" }));
    const client = createAdminClient(fetcher);
    const request = { answerSlot: 1, category: "x", difficulty: null, letterHint: "x", lookalikeSlots: [2, 3, 4, 5, 6] };
    expect(await client.save("2027-03-25", request)).toEqual({ date: "2027-03-25" });
    const [path, init] = fetcher.mock.calls[0] ?? [];
    expect(path).toBe("/api/admin/puzzles/2027-03-25");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(init?.body as string)).toEqual(request);
  });

  it("encodes page queries", async () => {
    const fetcher = vi.fn(async (_input: string) => reply(200, {}));
    const client = createAdminClient(fetcher);
    await client.page({ q: "AC/DC & co" });
    await client.page({ slot: 42 });
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(["/api/admin/page?q=AC%2FDC%20%26%20co", "/api/admin/page?slot=42"]);
  });

  it("turns refusals into errors with the Worker's reason", async () => {
    const client = createAdminClient(async () => reply(400, { error: "bad_request", reason: "Already used." }));
    await expect(client.remove("2027-03-25")).rejects.toEqual(new AdminError(400, "Already used."));
    const forbidden = createAdminClient(async () => reply(403, { error: "forbidden" }));
    await expect(forbidden.puzzles("2027-03-01", "2027-03-31")).rejects.toMatchObject({ status: 403 });
    const html = createAdminClient(async () => reply(502, "<html>"));
    await expect(html.page({ slot: 1 })).rejects.toMatchObject({ message: "Request failed (502)." });
  });

  it("loads the pool once, and retries after a failure", async () => {
    let fail = true;
    const fetcher = vi.fn(async (input: string) => {
      if (fail) return reply(404, { error: "bad_request", reason: "No pool." });
      return input.endsWith(".json") ? reply(200, [[7, "Seven"]]) : new Response(new Uint16Array([1, 2, 3]).buffer);
    });
    const client = createAdminClient(fetcher);
    await expect(client.pool()).rejects.toThrow("No pool.");
    fail = false;
    const pool = await client.pool();
    expect(pool.months).toBe(3);
    expect(await client.pool()).toBe(pool);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
});

describe("parsePool", () => {
  it("indexes rows by slot", () => {
    const curves = new Uint16Array([poolEncode(1), poolEncode(2), poolEncode(null), poolEncode(4)]);
    const pool = parsePool([[10, "Ten"], [3, "Three"]], curves.buffer);
    expect(pool).toMatchObject({ titles: ["Ten", "Three"], months: 2 });
    expect([...pool.slots]).toEqual([10, 3]);
    expect(pool.rowOf.get(3)).toBe(1);
  });

  it.each<[string, unknown, number]>([
    ["titles not a list", { a: 1 }, 4],
    ["a bad entry", [[1, 2]], 4],
    ["curves not matching", [[1, "a"], [2, "b"], [3, "c"]], 4],
  ])("refuses %s", (_name, titles, n) => {
    expect(() => parsePool(titles, new Uint16Array(n).buffer)).toThrow(AdminError);
  });
});
