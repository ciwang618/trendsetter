import type { Curve } from "./api.ts";

/** Top of the drawing scale: curves are sent as value / max * DISPLAY_MAX. */
export const DISPLAY_MAX = 1000;

/** Raw views to the 0–1000 drawing scale, rounded. Missing months stay null; an all-zero series stays 0. */
export function toDisplay(views: Curve): Curve {
  let max = 0;
  for (const v of views) if (v != null && v > max) max = v;
  if (max === 0) return views.map((v) => (v == null ? null : 0));
  return views.map((v) => (v == null ? null : Math.round((v / max) * DISPLAY_MAX)));
}
