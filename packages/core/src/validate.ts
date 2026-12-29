import type { GuessRequest, ResultRequest } from "./api.ts";

/** Guess text longer than this is refused. */
export const MAX_INPUT = 200;
const GUESS_LIMIT = 6;
const MAX_SESSION = 64;
const MAX_TITLE = 300;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isGuessNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= GUESS_LIMIT;
}

/** A well-formed /api/guess body, or null. The date is checked separately. */
export function parseGuessRequest(body: unknown): GuessRequest | null {
  if (!isRecord(body)) return null;
  const { date, input, guessNumber } = body;
  if (typeof date !== "string" || typeof input !== "string" || input.length > MAX_INPUT) return null;
  if (!isGuessNumber(guessNumber)) return null;
  return { date, input, guessNumber };
}

/** A well-formed, self-consistent /api/result body, or null. The date is checked separately. */
export function parseResultRequest(body: unknown): ResultRequest | null {
  if (!isRecord(body)) return null;
  const { date, sessionId, solvedIn, bestScore, misses } = body;
  if (typeof date !== "string") return null;
  if (typeof sessionId !== "string" || sessionId.length === 0 || sessionId.length > MAX_SESSION) return null;
  if (solvedIn !== null && !isGuessNumber(solvedIn)) return null;
  if (typeof bestScore !== "number" || !Number.isInteger(bestScore) || bestScore < 0 || bestScore > 100) return null;
  if (!Array.isArray(misses) || misses.length > GUESS_LIMIT) return null;
  const titles: string[] = [];
  for (const m of misses) {
    if (typeof m !== "string" || m.length === 0 || m.length > MAX_TITLE) return null;
    titles.push(m);
  }
  // A solve in n guesses has n - 1 misses; a loss has all six.
  if (titles.length !== (solvedIn === null ? GUESS_LIMIT : solvedIn - 1)) return null;
  if (new Set(titles).size !== titles.length) return null;
  return { date, sessionId, solvedIn, bestScore, misses: titles };
}
