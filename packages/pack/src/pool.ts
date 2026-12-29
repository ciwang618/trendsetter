import { poolEncode } from "@trendsetter/core";
import type { Page } from "./rows.ts";

/** Pages in the lookalike pool: the most viewed kept pages. */
export const POOL_SIZE = 50_000;

/** Keeps the pool's candidates compactly while pages stream past, then writes the top POOL_SIZE. */
export class PoolBuilder {
  private readonly encoded: Uint16Array[] = [];
  private readonly entries: { slot: number; title: string; total: number; at: number }[] = [];

  add(page: Page, total: number): void {
    const curve = new Uint16Array(page.views.length);
    for (let i = 0; i < curve.length; i++) curve[i] = poolEncode(page.views[i] ?? null);
    this.entries.push({ slot: page.slot, title: page.title, total, at: this.encoded.length });
    this.encoded.push(curve);
  }

  /** `curves.bin`: n × M little-endian Uint16, row i for titles[i]. `titles.json`: [[slot, title], ...]. */
  build(size = POOL_SIZE): { curves: Uint8Array; titles: [number, string][] } {
    const top = [...this.entries].sort((a, b) => b.total - a.total || a.slot - b.slot).slice(0, size);
    const months = this.encoded[0]?.length ?? 0;
    const curves = new Uint8Array(top.length * months * 2);
    const view = new DataView(curves.buffer);
    top.forEach((e, row) => {
      const curve = this.encoded[e.at] ?? new Uint16Array(months);
      for (let m = 0; m < months; m++) view.setUint16((row * months + m) * 2, curve[m] ?? 0, true);
    });
    return { curves, titles: top.map((e) => [e.slot, e.title]) };
  }
}
