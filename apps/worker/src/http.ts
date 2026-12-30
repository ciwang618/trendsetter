import type { ApiError } from "@trendsetter/core";

/** Request bodies are tiny; anything bigger is refused before parsing. */
const MAX_BODY = 4096;

export function json(body: unknown, init: ResponseInit = {}): Response {
  return Response.json(body, init);
}

export function fail(error: ApiError["error"], status = 400, reason?: string): Response {
  const body: ApiError = reason ? { error, reason } : { error };
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** The parsed JSON body, or undefined if it is missing, too big or not JSON. */
export async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > MAX_BODY) return undefined;
  const text = await request.text();
  if (text.length > MAX_BODY) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Seconds until the next UTC midnight, when the day's puzzle changes. */
export function untilUtcMidnight(nowMs: number): number {
  const day = 86_400_000;
  return Math.max(60, Math.ceil((day - (nowMs % day)) / 1000));
}
