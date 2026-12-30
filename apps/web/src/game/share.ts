import { DEMO_NUMBER } from "@trendsetter/core";
import { closestMiss, outcome, type Progress } from "./reducer";

/** The public game, in the share text. With the scheme, so chat apps that need it (Discord) still make it a link. */
export const GAME_URL = "https://trendsettr.pages.dev";

const BARS = "▁▂▃▄▅▆▇";
const SOLVE = "█";

/** One character per guess: a miss by its score, a solve as a full block. */
export function bar(score: number, correct: boolean): string {
  // floor(score / 100 * 7) in integers: score * 7 is never a multiple of 100 except 0 and 700.
  return correct ? SOLVE : (BARS[Math.min(6, Math.floor((score * 7) / 100))] ?? "");
}

/** Plain-text share for a finished game, e.g. "trendsetter #42 · https://trendsettr.pages.dev\n▂▅▇█ 4/6"; "demo" for the demo. */
export function shareText(number: number, game: Progress): string {
  const name = number === DEMO_NUMBER ? "demo" : `#${number}`;
  const bars = game.guesses.map((g) => bar(g.score, g.correct)).join("");
  const tail = outcome(game) === "solved" ? `${game.guesses.length}/6` : `closest ${closestMiss(game)?.score ?? 0}`;
  return `trendsetter ${name} · ${GAME_URL}\n${bars} ${tail}`;
}
