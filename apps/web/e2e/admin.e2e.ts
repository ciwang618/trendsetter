import {
  LOOKALIKE_COUNT,
  T0,
  addDays,
  letterPattern,
  normalize,
  poolEncode,
  score,
  type AdminPage,
  type AdminPuzzle,
  type Curve,
} from "@trendsetter/core";
import type { Page, Route } from "playwright";
import { describe, expect, inject, it } from "vitest";
import { sharedBrowser } from "./browser";

// A made-up Worker for /api/admin: 40 synthetic pages, all in the pool. No real data.
const M = 60;
const wave = (k: number): Curve =>
  Array.from({ length: M }, (_, i) => (k === 39 && i < 50 ? null : Math.round(1000 * (2 + Math.sin(i / (3 + (k % 7)) + k)))));
const PAGES = Array.from({ length: 40 }, (_, slot) => ({ slot, title: slot === 1 ? "Comet (film)" : `Topic ${slot}`, curve: wave(slot) }));
PAGES[0] = { slot: 0, title: "Comet", curve: wave(0) };
const today = new Date().toISOString().slice(0, 10);
const day = (n: number) => addDays(today, n) ?? today;

function fakeWorker(page: Page): { saved: unknown[] } {
  const saved: unknown[] = [];
  const puzzles = new Map<string, AdminPuzzle>([
    [day(0), { date: day(0), answerSlot: 5, answer: "Topic 5", category: "Thing", difficulty: null, letterHint: "t____ 5", lookalikes: [], editable: false }],
  ]);
  const adminPage = (slot: number): AdminPage | null => {
    const p = PAGES[slot];
    if (!p) return null;
    const usedOn = [...puzzles.values()].find((z) => z.answerSlot === slot)?.date ?? null;
    return { slot, title: p.title, curve: p.curve, t0: T0, months: p.curve.filter((v) => v !== null).length, botMonths: 2, usedOn };
  };
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  void page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    if (url.pathname === "/api/admin/pool/titles.json") return json(route, 200, PAGES.map((p) => [p.slot, p.title]));
    if (url.pathname === "/api/admin/pool/curves.bin") {
      const bytes = new Uint16Array(PAGES.flatMap((p) => p.curve.map(poolEncode)));
      return route.fulfill({ status: 200, contentType: "application/octet-stream", body: Buffer.from(bytes.buffer) });
    }
    if (url.pathname === "/api/admin/puzzles") return json(route, 200, [...puzzles.values()]);
    if (url.pathname === "/api/admin/page") {
      const q = url.searchParams.get("q");
      const slot = q === null ? Number(url.searchParams.get("slot")) : PAGES.findIndex((p) => normalize(p.title) === normalize(q));
      const found = adminPage(slot);
      return found ? json(route, 200, found) : json(route, 404, { error: "bad_request", reason: "No article by that name." });
    }
    const date = /^\/api\/admin\/puzzles\/(.+)$/.exec(url.pathname)?.[1] ?? "";
    if (method === "PUT") {
      const body = route.request().postDataJSON() as { answerSlot: number; category: string; letterHint: string; lookalikeSlots: number[] };
      saved.push(body);
      const answer = PAGES[body.answerSlot]?.curve ?? [];
      const p: AdminPuzzle = {
        date,
        answerSlot: body.answerSlot,
        answer: PAGES[body.answerSlot]?.title ?? "?",
        category: body.category,
        difficulty: null,
        letterHint: body.letterHint,
        lookalikes: body.lookalikeSlots.map((s) => ({ slot: s, title: PAGES[s]?.title ?? "?", score: score(answer, PAGES[s]?.curve ?? []) })),
        editable: true,
      };
      puzzles.set(date, p);
      return json(route, 200, p);
    }
    return json(route, 404, { error: "bad_request" });
  });
  return { saved };
}

const browser = sharedBrowser();

async function openAdmin(colorScheme: "dark" | "light" = "dark") {
  const context = await browser().newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", colorScheme });
  const page = await context.newPage();
  page.on("pageerror", (e) => expect.fail(String(e)));
  const worker = fakeWorker(page);
  await page.goto(new URL("/admin", inject("baseUrl")).href);
  await page.getByRole("heading", { name: "schedule" }).waitFor();
  return { page, worker };
}

describe("/admin", () => {
  it("shows the schedule, warns about gaps and locks today", async () => {
    const { page } = await openAdmin();
    await expect.poll(() => page.getByText("13 empty in the next 14 days").count()).toBe(1);
    const todayRow = page.getByRole("button", { name: new RegExp(`^${day(0)}`) });
    await expect.poll(() => todayRow.textContent()).toContain("Topic 5");
    await expect.poll(() => todayRow.textContent()).toContain("locked");
  });

  it("finds a candidate, picks five lookalikes without its near-duplicate, and saves", async () => {
    const { page, worker } = await openAdmin();
    await page.getByRole("button", { name: new RegExp(`^${day(5)}`) }).click();
    await page.getByPlaceholder("article title or alias").fill("comet");
    await page.getByRole("button", { name: "find" }).click();
    await page.getByText("slot 0 · 60 months").waitFor();
    await expect.poll(() => page.locator(".ranked input:checked").count()).toBe(LOOKALIKE_COUNT);
    // "Comet (film)" shares the name: flagged, and not picked by default.
    const film = page.locator(".ranked li", { hasText: "Comet (film)" });
    await expect.poll(() => film.textContent()).toContain("same name?");
    expect(await film.locator("input").isChecked()).toBe(false);
    expect(await page.locator(".chart .miss").count()).toBe(LOOKALIKE_COUNT);

    const save = page.getByRole("button", { name: "save and publish" });
    expect(await save.isDisabled()).toBe(true); // no category yet
    await page.getByLabel("category").fill("Astronomy");
    expect(await page.getByLabel("letter hint").inputValue()).toBe(letterPattern("Comet"));
    await save.click();
    await page.getByRole("status").getByText(`Saved ${day(5)}: Comet.`).waitFor();
    expect(worker.saved).toHaveLength(1);
    expect(worker.saved[0]).toMatchObject({ answerSlot: 0, category: "Astronomy" });
    await expect.poll(() => page.getByRole("button", { name: new RegExp(`^${day(5)}`) }).textContent()).toContain("Comet");
  });

  it("refuses an answer with too little data, and a read-only date", async () => {
    const { page } = await openAdmin();
    await page.getByRole("button", { name: new RegExp(`^${day(0)}`) }).click();
    await page.getByText("This date is read-only").waitFor();
    // Tomorrow has started too, but it's empty, so it can still be filled.
    await page.getByRole("button", { name: new RegExp(`^${day(1)}`) }).click();
    await expect.poll(() => page.getByText("This date is read-only").count()).toBe(0);
    await page.getByRole("button", { name: new RegExp(`^${day(0)}`) }).click();
    await page.getByPlaceholder("article title or alias").fill("topic 39");
    await page.getByRole("button", { name: "find" }).click();
    await page.getByText("The answer has 10 months of data; it needs 24.").waitFor();
    await page.getByPlaceholder("article title or alias").fill("nothing here");
    await page.getByRole("button", { name: "find" }).click();
    await page.getByText("No article by that name.").waitFor();
  });

  it.each(["dark", "light"] as const)("screenshot (%s)", async (scheme) => {
    const { page } = await openAdmin(scheme);
    await page.getByRole("button", { name: new RegExp(`^${day(3)}`) }).click();
    await page.getByPlaceholder("article title or alias").fill("comet");
    await page.getByRole("button", { name: "find" }).click();
    await expect.poll(() => page.locator(".chart .miss").count()).toBe(LOOKALIKE_COUNT);
    await page.screenshot({ path: `../../screenshots/admin-${scheme}.png`, fullPage: true });
  });
});
