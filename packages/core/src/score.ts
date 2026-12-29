import type { Curve } from "./api.ts";

/** Months of overlap needed for full weight. Shorter overlaps are scaled down. */
export const FULL_OVERLAP = 24;

/**
 * Shape similarity of two raw monthly pageview series on the same month index, 0–100
 * Similarity is computed with log1p (ln of 1 + x), then Pearson correlation with scores clipped to 0
 * Score only uses months where both have data count
 */
export function score(a: Readonly<Curve>, b: Readonly<Curve>): number {
  const n = Math.min(a.length, b.length);

  // Pass 1: count shared months, sum the logs, detect constant series.
  let k = 0;
  let sx = 0;
  let sy = 0;
  let x0 = 0;
  let y0 = 0;
  let varies = 0; // bit 1: x varies, bit 2: y varies
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x == null || y == null) continue;
    const lx = Math.log1p(x);
    const ly = Math.log1p(y);
    if (k === 0) {
      x0 = lx;
      y0 = ly;
    } else {
      if (lx !== x0) varies |= 1;
      if (ly !== y0) varies |= 2;
    }
    sx += lx;
    sy += ly;
    k++;
  }
  if (k < 3 || varies !== 3) return 0;

  // Pass 2: Pearson from deviations around the mean.
  const mx = sx / k;
  const my = sy / k;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    if (x == null || y == null) continue;
    const dx = Math.log1p(x) - mx;
    const dy = Math.log1p(y) - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const r = Math.min(1, Math.max(0, sxy / Math.sqrt(sxx * syy)));
  const w = Math.min(1, k / FULL_OVERLAP);
  // floor(x + 0.5), as the spec writes it, so fixtures can state the rounding exactly.
  return Math.floor(r * w * 100 + 0.5);
}