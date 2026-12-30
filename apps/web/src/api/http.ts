import {
  normalize,
  suggestFile,
  suggestPrefix,
  type ApiError,
  type ArchiveResponse,
  type GuessResponse,
  type PuzzleResponse,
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
      if (suggestPrefix(key) !== key) return [];
      let response: Response;
      try {
        response = await fetcher(`/${suggestFile(key)}`);
      } catch {
        throw new ApiFailure("network");
      }
      // No file: no kept title starts with these two characters. Static hosting may answer that with
      // the app's HTML page instead of a 404, so anything that isn't JSON counts as no file too.
      if (response.status === 404) return [];
      if (!response.ok) throw new ApiFailure("network");
      if (!response.headers.get("Content-Type")?.includes("json")) return [];
      const titles: unknown = await response.json();
      return Array.isArray(titles) ? titles.filter((t): t is string => typeof t === "string") : [];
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
