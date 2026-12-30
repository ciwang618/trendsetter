import type { Curve } from "./api.ts";
import { POOL_MISSING, POOL_SCALE } from "./layout.ts";
import { FULL_OVERLAP } from "./score.ts";

/**
 * score() of `answer` against every curve of the lookalike pool, in one pass over its stored logs.
 * The pool already holds log1p(views) × POOL_SCALE, so nothing is decoded. Same algorithm as score(),
 * within a point of it. O(rows × months); `curves` is rows × months values, row after row.
 */
export function poolScores(answer: Readonly<Curve>, curves: Uint16Array, months: number): Uint8Array {
  const rows = months > 0 ? Math.floor(curves.length / months) : 0;
  const out = new Uint8Array(rows);
  const n = Math.min(months, answer.length);
  // The answer's logs on the pool's scale, once; NaN = missing.
  const a = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = answer[i];
    a[i] = v == null ? Number.NaN : Math.log1p(v) * POOL_SCALE;
  }

  for (let r = 0; r < rows; r++) {
    const base = r * months;
    let k = 0;
    let sx = 0;
    let sy = 0;
    let x0 = 0;
    let y0 = 0;
    let varies = 0;
    for (let i = 0; i < n; i++) {
      const y = curves[base + i] ?? POOL_MISSING;
      const x = a[i] ?? Number.NaN;
      if (y === POOL_MISSING || Number.isNaN(x)) continue;
      if (k === 0) {
        x0 = x;
        y0 = y;
      } else {
        if (x !== x0) varies |= 1;
        if (y !== y0) varies |= 2;
      }
      sx += x;
      sy += y;
      k++;
    }
    if (k < 3 || varies !== 3) continue;
    const mx = sx / k;
    const my = sy / k;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      const y = curves[base + i] ?? POOL_MISSING;
      const x = a[i] ?? Number.NaN;
      if (y === POOL_MISSING || Number.isNaN(x)) continue;
      const dx = x - mx;
      const dy = y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }
    // Pearson is scale-free, so the pool's × POOL_SCALE changes nothing.
    const corr = Math.min(1, Math.max(0, sxy / Math.sqrt(sxx * syy)));
    out[r] = Math.floor(corr * Math.min(1, k / FULL_OVERLAP) * 100 + 0.5);
  }
  return out;
}

/** The `count` best rows by score (ties: lower row first), leaving out `skip`. O(rows × count). */
export function topRows(scores: Uint8Array, count: number, skip: (row: number) => boolean = () => false): number[] {
  const best: number[] = [];
  for (let r = 0; r < scores.length; r++) {
    const s = scores[r] ?? 0;
    if (best.length === count && s <= (scores[best[count - 1] ?? 0] ?? 0)) continue;
    if (skip(r)) continue;
    let i = best.length < count ? best.length : count - 1;
    best[i] = r;
    while (i > 0 && (scores[best[i - 1] ?? 0] ?? 0) < s) {
      best[i] = best[i - 1] ?? 0;
      best[i - 1] = r;
      i--;
    }
  }
  return best;
}
