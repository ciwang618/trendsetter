import type { Curve } from "@trendsetter/core";
import { useEffect, useMemo, useState } from "react";
import { bucketPeaks } from "../chart/geometry";

const WORD = "trendsetter";
const LETTERS = WORD.split(""); // ASCII, so one code unit per letter
/** Letters set in "trend" use --quiet, the rest --ink. */
const QUIET = 5;
/** Layout units: the word is set at this size and the SVG scales to its column. */
const SIZE = 100;
const TRACK = -0.04 * SIZE;
/** How far the tallest bucket lifts its letter, as a share of the font size. */
const RISE = 0.3 * SIZE;
const DOT_GAP = 0.16 * SIZE;
const DOT_R = 0.032 * SIZE;

interface Metrics {
  advances: number[];
  xHeight: number;
  ascent: number;
}

/** Letter advances from the loaded font. Measured once, after document.fonts.ready. */
function useMetrics(): Metrics | null {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  useEffect(() => {
    let live = true;
    const font = `500 ${SIZE}px "Inter Tight"`;
    void document.fonts
      .load(font)
      .then(() => document.fonts.ready)
      .then(() => {
        const ctx = document.createElement("canvas").getContext("2d");
        if (!ctx || !live) return;
        ctx.font = font;
        setMetrics({
          advances: LETTERS.map((c) => ctx.measureText(c).width + TRACK),
          xHeight: ctx.measureText("x").actualBoundingBoxAscent,
          ascent: ctx.measureText("d").actualBoundingBoxAscent,
        });
      });
    return () => {
      live = false;
    };
  }, []);
  return metrics;
}

/** "trendsetter" with its letters on yesterday's curve and a dotted line through their x-height centres. */
export function Wordmark({ curve }: { curve: Curve | null | undefined }) {
  const metrics = useMetrics();
  // undefined: still loading; null: no yesterday (day 1, or it failed), so the word sits flat.
  const layout = useMemo(() => {
    if (!metrics || curve === undefined) return null;
    const peaks = curve ? bucketPeaks(curve, WORD.length) : LETTERS.map(() => 0);
    const base = metrics.ascent + RISE;
    const width = metrics.advances.reduce((a, b) => a + b, 0);
    const letters: { c: string; x: number; y: number }[] = [];
    const centres: [number, number][] = [];
    let x = 0;
    LETTERS.forEach((c, i) => {
      const adv = metrics.advances[i] ?? 0;
      const y = base - (peaks[i] ?? 0) * RISE;
      letters.push({ c, x, y });
      centres.push([x + adv / 2, y - metrics.xHeight / 2]);
      x += adv;
    });
    const first = centres[0];
    const last = centres[centres.length - 1];
    const path = first && last ? [[0, first[1]] as const, ...centres, [width, last[1]] as const] : [];
    const dots: [number, number][] = [];
    let carry = 0;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1];
      const b = path[k];
      if (!a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t = carry;
      for (; t <= len; t += DOT_GAP) {
        const f = len === 0 ? 0 : t / len;
        dots.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      }
      carry = t - len;
    }
    return { width, height: Math.ceil(base + SIZE * 0.03), letters, dots };
  }, [metrics, curve]);

  // Keep the box the same size while loading so nothing shifts.
  const width = layout?.width ?? 500;
  const height = layout?.height ?? 102;
  return (
    <svg className="wordmark" viewBox={`0 0 ${width.toFixed(1)} ${height}`} role="img" aria-label={WORD}>
      {layout && (
        <>
          <g className="letters" style={{ fontSize: SIZE }}>
            {layout.letters.map((l, i) => (
              <text key={i} x={l.x.toFixed(1)} y={l.y.toFixed(1)} className={i < QUIET ? "trend" : "setter"}>
                {l.c}
              </text>
            ))}
          </g>
          <g className="dots">
            {layout.dots.map(([cx, cy], i) => (
              <circle key={i} cx={cx.toFixed(1)} cy={cy.toFixed(1)} r={DOT_R} />
            ))}
          </g>
        </>
      )}
    </svg>
  );
}
