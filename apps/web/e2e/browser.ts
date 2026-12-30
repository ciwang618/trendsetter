import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { afterAll, beforeAll, expect, inject } from "vitest";

/** The day the mock serves as puzzle no. 13; its answer is "Wednesday (TV series)". */
export const DAY = "2027-01-11";
/** Guesses that resolve to articles other than the answer, in order. */
export const MISSES = ["stranger things", "squid game", "tlou tv show", "barbie movie", "oppenheimer movie", "bridgerton"];

/**
 * One browser per test file. `CHROME` may point at a Chromium build when Playwright's own isn't installed.
 * Reduced motion: tests check state, not animation timing.
 */
export function sharedBrowser(): () => Browser {
  let browser: Browser | undefined;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
  });
  afterAll(async () => {
    await browser?.close();
  });
  return () => {
    if (!browser) throw new Error("browser not started");
    return browser;
  };
}

/** A fresh page (empty storage) at `path`, failing the test on any page error. */
export async function open(browser: Browser, path: string, options: BrowserContextOptions = {}): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
    ...options,
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => expect.fail(String(e)));
  await page.goto(new URL(path, inject("baseUrl")).href);
  return page;
}

export function input(page: Page) {
  return page.getByRole("combobox", { name: "your guess" });
}

/** Filled guess slots. */
export function used(page: Page) {
  return page.locator(".slots li:not(.open)");
}

/** The line under the input asking to confirm an autocorrected guess. */
export function confirmNote(page: Page) {
  return page.locator(".note.ask");
}

/** Types a guess, submits with Enter (twice if it's autocorrected) and waits for it to land in a slot. */
export async function guess(page: Page, text: string): Promise<void> {
  const before = await used(page).count();
  await input(page).fill(text);
  await input(page).press("Enter");
  // Either it lands, or it asks to confirm what the text resolved to.
  await expect.poll(async () => (await used(page).count()) > before || (await confirmNote(page).count()) > 0).toBe(true);
  if ((await used(page).count()) === before) await input(page).press("Enter");
  await expect.poll(() => used(page).count()).toBe(before + 1);
}
