/**
 * "A 100 MB file without freezing": the engine runs in a worker, so the page
 * must stay responsive while a large file is read, analysed and cleaned.
 * Needs the generated file (pnpm sample --big), which is too large for git,
 * so this test is skipped when it is missing.
 */
import { existsSync, statSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { fixture, openApp } from "./helpers";

const BIG = fixture("big-records-100mb.json");

test.skip(!existsSync(BIG), "big-records-100mb.json not generated (pnpm sample --big)");
test.setTimeout(600_000);

test("checks and cleans a 100 MB file without freezing the page", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "timed on desktop only");
  await page.addInitScript(() => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__long.push(e.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  await openApp(page);
  await page.evaluate(() => ((window as unknown as { __long: number[] }).__long = []));

  const t0 = Date.now();
  await page.getByTestId("file-input").setInputFiles(BIG);
  const picked = Date.now();
  // While the worker reads the file, the page must keep answering.
  await expect(page.getByRole("status")).toBeVisible();
  const ping0 = Date.now();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  const frameMs = Date.now() - ping0;
  await expect(page.getByRole("heading", { name: "What a stranger could work out from your file" })).toBeVisible({ timeout: 300_000 });
  const analysed = Date.now();

  await page.getByRole("button", { name: /Make the safer copy/ }).click();
  await expect(page.getByRole("heading", { name: "Your safer copy" })).toBeVisible({ timeout: 300_000 });
  const cleaned = Date.now();

  const long = await page.evaluate(() => (window as unknown as { __long: number[] }).__long);
  const result = {
    sizeMB: Math.round(statSync(BIG).size / 1e6),
    handOverS: (picked - t0) / 1000,
    analyseS: (analysed - picked) / 1000,
    cleanAndAttackS: (cleaned - analysed) / 1000,
    frameWhileReadingMs: frameMs,
    longTasks: long.length,
    longestTaskMs: Math.round(Math.max(0, ...long)),
  };
  console.log("100 MB timing:", JSON.stringify(result));
  await info.attach("timing", { body: JSON.stringify(result, null, 2), contentType: "application/json" });
  expect(frameMs).toBeLessThan(500);
  expect(result.longestTaskMs).toBeLessThan(500);
});
