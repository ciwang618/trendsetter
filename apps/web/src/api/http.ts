import {
  SUGGEST_INDEX,
  normalize,
  suggestFile,
  suggestLeafFile,
  suggestPrefix,
  type ApiError,
  type ArchiveResponse,
  type GuessResponse,
  type PuzzleResponse,
  type ResolveResponse,
  type StatsResponse,
} from "@trendsetter/core";
import { ApiFailure, type Api, type FailureCode } from "./api";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The real client: same-origin calls to the Worker. */
export function createHttpApi(fetcher: Fetch = (input, init) => fetch(input, init)): Api {
  async function call(path: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(path, init);
    } catch {
      throw new ApiFailure("network");
    }
    if (response.ok) return response;
    throw new ApiFailure(await failureCode(response));
  }

  /** A static list of strings. No file means none: static hosting may answer that with the app's HTML page
   *  instead of a 404, so anything that isn't JSON counts as no file too. */
  async function strings(path: string): Promise<string[]> {
    let response: Response;
    try {
      response = await fetcher(path);
    } catch {
      throw new ApiFailure("network");
    }
    if (response.status === 404) return [];
    if (!response.ok) throw new ApiFailure("network");
    if (!response.headers.get("Content-Type")?.includes("json")) return [];
    const list: unknown = await response.json();
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === "string") : [];
  }

  const post = (path: string, body: unknown) =>
    call(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  return {
    async puzzle(date) {
      return (await (await call(`/api/puzzle?date=${encodeURIComponent(date)}`)).json()) as PuzzleResponse;
    },
    async guess(request) {
      return (await (await post("/api/guess", request)).json()) as GuessResponse;
    },
    async result(request) {
      await post("/api/result", request);
    },
    async stats(date) {
      return (await (await call(`/api/stats?date=${encodeURIComponent(date)}`)).json()) as StatsResponse;
    },
    async archive(month) {
      return (await (await call(`/api/archive?month=${encodeURIComponent(month)}`)).json()) as ArchiveResponse;
    },
    async suggest(prefix) {
      const key = normalize(prefix);
      return suggestPrefix(key) === key ? strings(`/${suggestFile(key)}`) : [];
    },
    suggestIndex: () => strings(`/${SUGGEST_INDEX}`),
    suggestList: (prefix) => strings(`/${suggestLeafFile(prefix)}`),
    async resolve(input) {
      return (await (await call(`/api/resolve?q=${encodeURIComponent(input)}`)).json()) as ResolveResponse;
    },
  };
}

/** The API's error code from a failed response; anything unexpected counts as a network failure. */
async function failureCode(response: Response): Promise<FailureCode> {
  if (response.status !== 400) return "network";
  try {
    const body = (await response.json()) as Partial<ApiError>;
    return body.error === "bad_date" || body.error === "bad_request" ? body.error : "network";
  } catch {
    return "network";
  }
}
