import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { DAY, MISSES, guess, open, sharedBrowser } from "./browser";

const browser = sharedBrowser();

const SIZES = [
  { name: "desktop", viewport: { width: 1280, height: 800 } },
  { name: "phone", viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
] as const;

function scrolls(page: Page) {
  return page.evaluate(() => {
    const d = document.documentElement;
    return d.scrollWidth > innerWidth || d.scrollHeight > innerHeight;
  });
}

describe("layout", () => {
  for (const { name, ...size } of SIZES) {
    for (const colorScheme of ["dark", "light"] as const) {
      it(`${name} ${colorScheme}: nothing scrolls at the start or after a full game`, async () => {
        const page = await open(browser(), `/?date=${DAY}`, { ...size, colorScheme });
        await page.locator(".slots").waitFor();
        expect(await scrolls(page)).toBe(false);
        for (const g of MISSES) await guess(page, g);
        await page.locator(".verdict").waitFor();
        expect(await scrolls(page)).toBe(false);
        // Phones drop the similar topics so the stats leave the curve room.
        expect(await page.locator(".similar").isVisible()).toBe(name === "desktop");
        // The page clips sideways overflow rather than scrolling, so check the end screen stays inside it.
        for (const sel of [".copy", ".dist"]) {
          const box = await page.locator(sel).boundingBox();
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.viewport.width);
        }
        const chart = await page.locator(".chart").boundingBox();
        expect(chart?.height ?? 0).toBeGreaterThan(150);
      });
    }
  }

  it("phone: tapping a miss pins its curve, tapping again unpins it", async () => {
    const page = await open(browser(), `/?date=${DAY}`, SIZES[1]);
    await guess(page, MISSES[0] ?? "");
    await guess(page, MISSES[1] ?? "");
    const first = page.locator(".slots li button").first();
    await first.tap();
    await expect.poll(() => page.locator(".chart .miss.hot").count()).toBe(1);
    await first.tap();
    await expect.poll(() => page.locator(".chart .miss.hot").count()).toBe(0);
  });

  it("keyboard: tabbing to a miss highlights its curve", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await guess(page, MISSES[0] ?? "");
    await page.locator(".slots li button").first().focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect.poll(() => page.locator(".chart .miss.hot").count()).toBe(1);
  });

  it("the theme choice outlasts a reload", async () => {
    const page = await open(browser(), `/?date=${DAY}`, { colorScheme: "dark" });
    await page.getByRole("button", { name: "switch to light theme" }).click();
    await page.reload();
    await page.getByRole("button", { name: "switch to dark theme" }).waitFor();
  });
});
