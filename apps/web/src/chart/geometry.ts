import type { Curve } from "@trendsetter/core";

export type Point = readonly [number, number];

/** Runs of consecutive defined points; a null month breaks the line. */
export function runs(curve: Curve, x: (i: number) => number, y: (v: number) => number): Point[][] {
  const out: Point[][] = [];
  let run: Point[] = [];
  for (let i = 0; i < curve.length; i++) {
    const v = curve[i];
    if (v == null) {
      if (run.length) out.push(run);
      run = [];
    } else {
      run.push([x(i), y(v)]);
    }
  }
  if (run.length) out.push(run);
  return out;
}

/**
 * Evenly spaced dots along each polyline, as one filled path of circles. Dots are drawn shapes,
 * never a dashed stroke: Safari drops very short dashes.
 */
export function dotPath(lines: readonly (readonly Point[])[], gap: number, r: number): string {
  const parts: string[] = [];
  const circle = (cx: number, cy: number) =>
    `M${(cx - r).toFixed(1)} ${cy.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  for (const line of lines) {
    const first = line[0];
    if (!first) continue;
    if (line.length === 1) {
      parts.push(circle(first[0], first[1]));
      continue;
    }
    let carry = 0; // distance into the next segment where the next dot falls
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1];
      const b = line[k];
      if (!a || !b) continue;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      let t = carry;
      for (; t <= len; t += gap) {
        const f = len === 0 ? 0 : t / len;
        parts.push(circle(a[0] + dx * f, a[1] + dy * f));
      }
      carry = t - len;
    }
  }
  return parts.join("");
}

/** Indexes of the Januaries in a curve that starts at month index t0, with their years. */
export function januaries(t0: number, length: number): { i: number; year: number }[] {
  const out: { i: number; year: number }[] = [];
  for (let i = (12 - (t0 % 12)) % 12; i < length; i += 12) out.push({ i, year: (t0 + i) / 12 });
  return out;
}

/** First and last calendar year a curve covers. */
export function yearSpan(t0: number, length: number): [number, number] {
  return [Math.floor(t0 / 12), Math.floor((t0 + Math.max(0, length - 1)) / 12)];
}

/** Peak of each of `n` equal buckets, scaled so the highest is 1. Missing months count as 0. */
export function bucketPeaks(curve: Curve, n: number): number[] {
  const peaks: number[] = [];
  const per = curve.length / n;
  let top = 0;
  for (let b = 0; b < n; b++) {
    let peak = 0;
    for (let i = Math.floor(b * per); i < Math.floor((b + 1) * per); i++) peak = Math.max(peak, curve[i] ?? 0);
    peaks.push(peak);
    top = Math.max(top, peak);
  }
  return top > 0 ? peaks.map((p) => p / top) : peaks;
}
