import { letterPattern, normalize } from "@trendsetter/core";
import { describe, expect, it } from "vitest";
import { COPY } from "../src/copy";
import { DAY, MISSES, confirmNote, guess, input, open, used, sharedBrowser } from "./browser";

const browser = sharedBrowser();

describe("guess input", () => {
  it("suggests alphabetically after two characters; picking fills the input, Enter submits", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await input(page).pressSequentially("s");
    expect(await page.getByRole("option").count()).toBe(0);
    await input(page).pressSequentially("q");
    await page.getByRole("option").first().waitFor();
    const options = await page.getByRole("option").allInnerTexts();
    expect(options.length).toBeGreaterThan(0);
    expect(options.length).toBeLessThanOrEqual(6);
    const keys = options.map(normalize);
    expect(keys).toEqual([...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));

    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect.poll(() => input(page).inputValue()).toBe(options[0]);
    expect(await used(page).count()).toBe(0);
    await page.keyboard.press("Enter");
    await expect.poll(() => used(page).count()).toBe(1);
    expect(await input(page).inputValue()).toBe("");
  });

  it("submits what was typed; unknown and repeated guesses don't use a turn", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await guess(page, "stranger things");

    await input(page).fill("zzzz nope");
    await input(page).press("Enter");
    await expect.poll(() => page.locator(".note").innerText()).toBe(COPY.notFound);
    expect(await input(page).inputValue()).toBe("zzzz nope");

    await input(page).fill("Stranger_Things");
    await page.getByRole("button", { name: "guess", exact: true }).click();
    await expect.poll(() => page.locator(".note").innerText()).toBe(COPY.alreadyGuessed);
    expect(await used(page).count()).toBe(1);

    await input(page).fill("");
    expect(await page.locator(".note").innerText()).toBe("");
  });
});

describe("autocorrected guesses", () => {
  it("ask before they count: typed → title, then a second Enter", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await input(page).fill("tlou tv show");
    await input(page).press("Enter");
    await expect.poll(() => confirmNote(page).innerText()).toBe(
      `tlou tv show → The Last of Us (TV series). ${COPY.confirmGuess}`,
    );
    expect(await used(page).count()).toBe(0);
    await input(page).press("Enter");
    await expect.poll(() => used(page).count()).toBe(1);
    expect(await page.locator(".slots li").first().innerText()).toContain("The Last of Us (TV series)");
  });

  it("drop the question when the text changes, and skip it for exact titles", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await input(page).fill("barbie movie");
    await input(page).press("Enter");
    await confirmNote(page).waitFor();
    await input(page).press("Backspace");
    expect(await confirmNote(page).count()).toBe(0);
    expect(await used(page).count()).toBe(0);

    await input(page).fill("squid_game");
    await input(page).press("Enter");
    await expect.poll(() => used(page).count()).toBe(1);
  });

  it("suggests from the complete lists once the text is long enough", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    await input(page).pressSequentially("the last of");
    await expect.poll(() => page.getByRole("option").allInnerTexts()).toContain("The Last of Us (TV series)");
  });
});

describe("a day's game", () => {
  it("shows one hint step per miss, newest only, with a row to step back", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    const hint = page.locator(".top .b [role=status]");
    const steps = page.getByRole("group", { name: COPY.hints });
    await expect.poll(() => page.locator(".top .b").innerText()).toContain(COPY.categoryLater);
    await guess(page, MISSES[0] ?? "");
    expect(await hint.innerText()).toBe("category: tv series");
    expect(await steps.count()).toBe(0);
    expect(await page.locator(".chart .miss").count()).toBe(1);

    await guess(page, MISSES[1] ?? "");
    expect(await hint.innerText()).toBe(`${COPY.letters} _________ (__ ______)`);
    for (const g of MISSES.slice(2, 4)) await guess(page, g);
    // Looking back at the category when a new step arrives: the view returns to the newest.
    await steps.getByRole("button", { name: "hint 1" }).click();
    expect(await hint.innerText()).toBe("category: tv series");
    await guess(page, MISSES[4] ?? "");
    // Five misses: the newest step, capped at half of each word, with what it added in the accent.
    expect(await page.locator(".top .pattern").innerText()).toBe("wed______ (t_ ser___)");
    expect(await page.locator(".top .pattern .fresh").allInnerTexts()).toEqual(["d", "r"]);
    expect(await steps.getByRole("button", { name: /^hint \d$/ }).count()).toBe(5);
    expect(await steps.locator("[aria-current]").innerText()).toBe("5");

    await steps.getByRole("button", { name: "hint 1" }).click();
    expect(await hint.innerText()).toBe("category: tv series");
    await steps.getByRole("button", { name: COPY.nextHint }).click();
    expect(await hint.innerText()).toBe(`${COPY.letters} _________ (__ ______)`);
    await steps.getByRole("button", { name: COPY.nextHint }).click();
    expect(await page.locator(".top .pattern").innerText()).toBe(letterPattern("Wednesday (TV series)"));
  });

  it("ends after six misses, reveals the answer and keeps it across a reload", async () => {
    const page = await open(browser(), `/?date=${DAY}`);
    for (const g of MISSES) await guess(page, g);
    expect(await input(page).count()).toBe(0);
    expect(await page.locator(".chart").innerText()).toContain("Wednesday (TV series)");
    const share = await page.locator(".verdict").innerText();
    expect(share).toContain("trendsetter #13 · https://trendsettr.pages.dev");
    expect(share).toMatch(/closest \d+/);
    // A loss: the chart only, nothing lit, no answer sentence (the answer is named on the chart).
    const dist = page.getByRole("list", { name: COPY.distribution });
    expect(await dist.locator("li").allInnerTexts()).toEqual(["1\n0", "2\n0", "3\n0", "4\n0", "5\n0", "6\n0"]);
    expect(await dist.locator("[aria-current]").count()).toBe(0);
    expect(share).not.toContain("Answer:");
    expect(await page.locator(".mine").innerText()).toBe("played\n1\nwin %\n0\nstreak\n0\nmax streak\n0");

    await page.reload();
    await page.locator(".verdict").waitFor();
    expect(await used(page).count()).toBe(6);
    expect(await page.locator(".alikes li").count()).toBe(5);
  });

  it("solves, shows stats and copies the share text", async () => {
    const page = await open(browser(), `/?date=${DAY}`, { permissions: ["clipboard-read", "clipboard-write"] });
    await guess(page, "squid game");
    await guess(page, "Wednesday (TV series)");
    // This game's row is lit; the distribution replaces "got it in" and the solved-in numbers.
    const dist = page.getByRole("list", { name: COPY.distribution });
    expect(await dist.locator("[aria-current]").innerText()).toBe("2\n1");
    expect(await page.locator(".verdict .l").count()).toBe(0);
    await expect.poll(() => page.locator(".stats").innerText()).toMatch(/^\d+% of players got it today · most common miss: /);
    expect(await page.locator(".mine").innerText()).toBe("played\n1\nwin %\n100\nstreak\n1\nmax streak\n1");
    expect(await page.locator(".verdict").innerText()).not.toContain("solved in");

    await page.getByRole("button", { name: COPY.copy }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(
      /^trendsetter #13 · https:\/\/trendsettr\.pages\.dev\n.█ 2\/6$/u,
    );
    const history = await page.evaluate(() => localStorage.getItem("trendsetter:v1:history"));
    expect(history).toContain(DAY);
  });
});

describe("demo", () => {
  it("is offered when there's no puzzle, stays out of history, and plays again from the start", async () => {
    const page = await open(browser(), "/?date=2026-06-01");
    await expect.poll(() => page.locator(".failed").innerText()).toContain(COPY.noPuzzle);
    await page.getByRole("link", { name: COPY.tryDemo }).click();
    await page.waitForURL(/\?demo$/);
    expect(await page.locator(".top .a").innerText()).toContain(COPY.demoLine);

    await guess(page, "halloween");
    expect(await page.locator(".verdict").innerText()).toContain("trendsetter demo · https://trendsettr.pages.dev");
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(["trendsetter:v1:demo"]);

    await page.getByRole("button", { name: COPY.playAgain }).click();
    await input(page).waitFor();
    expect(await used(page).count()).toBe(0);
    expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  });
});
