/**
 * Makes docs/screenshot.png for the README, from the invented person only
 * (every place is a public landmark). Skipped unless SCREENSHOT=1:
 *   SCREENSHOT=1 pnpm --filter @whereleak/web exec playwright test screenshot --project desktop
 */
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { openApp } from "./helpers";

const OUT = fileURLToPath(new URL("../../../docs/screenshot.png", import.meta.url));

test.skip(!process.env.SCREENSHOT, "only when making the README screenshot");

test("README screenshot from the invented person", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await openApp(page);
  await page.getByRole("button", { name: "Reveal everything" }).click();
  // Report heading just below the sticky "invented person" banner.
  await page.locator("#report-title").evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
  await expect(page.getByRole("note")).toContainText("This is an invented person, not you.");
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT, fullPage: false });
});
