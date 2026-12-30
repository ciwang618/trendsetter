import { describe, expect, it, vi } from "vitest";
import { ApiFailure } from "./api";
import { createHttpApi } from "./http";

function stub(...responses: (Response | Error)[]) {
  const fetcher = vi.fn((_input: string, _init?: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  return { api: createHttpApi(fetcher), fetcher };
}

const code = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof ApiFailure ? e.code : "other"),
  );

describe("http api", () => {
  it("gets the puzzle for a date", async () => {
    const body = { number: 1, date: "2027-01-01", t0: 24192, curve: [1, null] };
    const { api, fetcher } = stub(Response.json(body));
    expect(await api.puzzle("2027-01-01")).toEqual(body);
    expect(fetcher).toHaveBeenCalledWith("/api/puzzle?date=2027-01-01", undefined);
  });

  it("reads the complete lists' index and a list as static files", async () => {
    const json = (v: unknown) => Response.json(v);
    const { api, fetcher } = stub(json(["jane ", "jap"]), json(["Jane Eyre", "Jane Remover"]));
    expect(await api.suggestIndex()).toEqual(["jane ", "jap"]);
    expect(await api.suggestList("jane ")).toEqual(["Jane Eyre", "Jane Remover"]);
    expect(fetcher.mock.calls.map((c) => c[0])).toEqual(["/suggest/all/index.json", "/suggest/all/6a-61-6e-65-20.json"]);
  });

  it("resolves a guess without using one", async () => {
    const { api, fetcher } = stub(Response.json({ status: "ok", title: "Jane Remover" }));
    expect(await api.resolve("jane rem & co")).toEqual({ status: "ok", title: "Jane Remover" });
    expect(fetcher).toHaveBeenCalledWith("/api/resolve?q=jane%20rem%20%26%20co", undefined);
  });

  it("gets a month of the archive", async () => {
    const body = { month: "2027-01", days: [{ date: "2027-01-01", number: 3 }] };
    const { api, fetcher } = stub(Response.json(body));
    expect(await api.archive("2027-01")).toEqual(body);
    expect(fetcher).toHaveBeenCalledWith("/api/archive?month=2027-01", undefined);
  });

  it("posts guesses and results as JSON", async () => {
    const { api, fetcher } = stub(Response.json({ status: "not_found" }), new Response(null, { status: 204 }));
    expect(await api.guess({ date: "demo", input: "x", guessNumber: 1 })).toEqual({ status: "not_found" });
    await api.result({ date: "2027-01-01", sessionId: "s", solvedIn: 1, bestScore: 0, misses: [] });
    const [, init] = fetcher.mock.calls[0] ?? [];
    expect(init).toMatchObject({ method: "POST", body: JSON.stringify({ date: "demo", input: "x", guessNumber: 1 }) });
    expect(fetcher.mock.calls[1]?.[0]).toBe("/api/result");
  });

  it("turns API errors into failure codes, and anything else into network", async () => {
    const { api } = stub(
      Response.json({ error: "bad_date" }, { status: 400 }),
      Response.json({ error: "bad_request" }, { status: 400 }),
      new Response("oops", { status: 400 }),
      new Response("down", { status: 503 }),
      new TypeError("offline"),
    );
    expect(await code(api.puzzle("x"))).toBe("bad_date");
    expect(await code(api.stats("x"))).toBe("bad_request");
    expect(await code(api.puzzle("x"))).toBe("network");
    expect(await code(api.puzzle("x"))).toBe("network");
    expect(await code(api.puzzle("x"))).toBe("network");
  });

  it("reads suggestions from the static file for the normalized prefix", async () => {
    const { api, fetcher } = stub(Response.json(["Squid Game", 3, "Squirrel"]), new Response(null, { status: 404 }));
    expect(await api.suggest("SQ")).toEqual(["Squid Game", "Squirrel"]);
    expect(fetcher).toHaveBeenCalledWith("/suggest/73-71.json");
    expect(await api.suggest("zq")).toEqual([]);
  });

  it("treats the app's HTML fallback page as no suggestions", async () => {
    const { api } = stub(new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }));
    expect(await api.suggest("qx")).toEqual([]);
  });

  it("doesn't fetch for a prefix that isn't exactly two characters", async () => {
    const { api, fetcher } = stub();
    expect(await api.suggest("s")).toEqual([]);
    expect(await api.suggest("squ")).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
