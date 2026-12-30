import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { mockAnswerTitle } from "../src/api/mock";
import { COPY } from "../src/copy";
import { guess, open, sharedBrowser } from "./browser";

// The mock's clock is pinned with ?date=, so "today" is 2027-02-12 and February has 12 days so far.
const TODAY = "2027-02-12";
const PAST = "2027-02-03";
const browser = sharedBrowser();

async function seed(page: Page): Promise<void> {
  await page.evaluate(() => {
    localStorage.setItem("trendsetter:v1:history", JSON.stringify({ "2027-02-01": 3, "2027-02-02": 0 }));
    localStorage.setItem("trendsetter:v1:archive-history", JSON.stringify({ "2027-02-04": 6 }));
    localStorage.setItem("trendsetter:v1:2027-02-05", JSON.stringify({ guesses: [] }));
  });
  await page.reload();
}

const cells = (page: Page) => page.locator(".days .day");

describe("archive", () => {
  it("lists the month's days with this player's results, up to today", async () => {
    const page = await open(browser(), `/archive?date=${TODAY}`);
    await seed(page);
    await expect.poll(() => cells(page).count()).toBe(12);
    const kinds = await cells(page).evaluateAll((els) => els.map((e) => e.className.replace("day ", "")));
    expect(kinds.slice(0, 5)).toEqual(["won", "lost", "open", "won", "playing"]);
    expect(await cells(page).first().getAttribute("class")).toBe("day won");
    expect(await page.getByRole("link", { name: /^no\. 34, monday 1 february: solved in 3\/6$/ }).count()).toBe(1);
    expect(await cells(page).last().locator("a").getAttribute("href")).toBe("/");
    expect(await page.locator(".top .a").innerText()).toContain("february 2027");
  });

  it("pages back to EPOCH's month and no further", async () => {
    const page = await open(browser(), `/archive?date=${TODAY}`);
    await expect.poll(() => cells(page).count()).toBe(12);
    expect(await page.locator(".pages .next").innerText()).toBe("");
    await page.getByRole("button", { name: "← january 2027" }).click();
    await expect.poll(() => cells(page).count()).toBe(31);
    await page.getByRole("button", { name: "← december 2026" }).click();
    await expect.poll(() => cells(page).count()).toBe(2);
    expect(await page.locator(".pages .prev").innerText()).toBe("");
    expect(page.url()).toContain("month=2026-12");
  });

  it("plays a past day: no result posted, kept out of streaks", async () => {
    const page = await open(browser(), `/archive/${PAST}?date=${TODAY}`);
    const posts: string[] = [];
    page.on("request", (r) => r.method() === "POST" && r.url().includes("/api/result") && posts.push(r.url()));
    expect(await page.locator(".top .a").innerText()).toContain(COPY.fromArchive);
    await guess(page, mockAnswerTitle(PAST) ?? "");
    await expect.poll(() => page.locator(".stats").innerText()).toContain("got it that day");
    const stored = await page.evaluate(() => ({
      daily: localStorage.getItem("trendsetter:v1:history"),
      archive: localStorage.getItem("trendsetter:v1:archive-history"),
    }));
    expect(stored.daily).toBeNull();
    expect(JSON.parse(stored.archive ?? "{}")).toEqual({ [PAST]: 1 });
    expect(posts).toEqual([]);
    expect(await page.locator(".mine div").nth(2).innerText()).toBe("streak\n0");
  });

  it("is linked from the game", async () => {
    const page = await open(browser(), `/?date=${TODAY}`);
    await page.getByRole("link", { name: COPY.archive }).click();
    await page.waitForURL(/\/archive/);
    await expect.poll(() => cells(page).count()).toBeGreaterThan(0);
  });

  it.each([
    ["desktop", { width: 1280, height: 800 }],
    ["mobile", { width: 390, height: 844 }],
  ] as const)("fits one screen on %s, dark and light", async (name, viewport) => {
    for (const colorScheme of ["dark", "light"] as const) {
      const page = await open(browser(), `/archive?date=2027-01-31`, { viewport, colorScheme });
      await seed(page);
      await page.evaluate(() =>
        localStorage.setItem(
          "trendsetter:v1:history",
          JSON.stringify({ "2027-01-01": 3, "2027-01-02": 0, "2027-01-03": 1, "2027-01-07": 5, "2027-01-08": 2 }),
        ),
      );
      await page.reload();
      await expect.poll(() => cells(page).count()).toBe(31);
      const scroll = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(scroll).toBeLessThanOrEqual(0);
      // The screen clips overflow, so also check the last row ends above the month links.
      const gap = await page.evaluate(() => {
        const days = document.querySelector(".days")?.getBoundingClientRect();
        const pages = document.querySelector(".pages")?.getBoundingClientRect();
        return days && pages ? pages.top - days.bottom : -1;
      });
      expect(gap).toBeGreaterThan(0);
      await page.screenshot({ path: `../../screenshots/archive-${name}-${colorScheme}.png` });
      await page.context().close();
    }
  });
});


