import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../../../packages/sample/fixtures");

export const SAMPLES = {
  android: "sample-android-timeline-export.json",
  iphone: "sample-iphone-location-history.json",
  records: "sample-takeout-records.json",
  semantic: "sample-takeout-semantic-2026_FEBRUARY.json",
  gpx: "sample-track.gpx",
  csv: "sample-one-user.csv",
  company: "sample-company-20-users.csv",
} as const;

export const fixture = (name: string) => join(FIXTURES, name);
export const fixtureText = (name: string) => readFileSync(fixture(name), "utf8");

/** Open the app and wait until the invented-person demo has finished. */
export async function openApp(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /invented person/ })).toBeVisible({ timeout: 30_000 });
}

/** Choose a file and wait for its report. */
export async function checkFile(page: Page, name: string): Promise<void> {
  await page.getByTestId("file-input").setInputFiles(fixture(name));
  await expect(page.getByRole("heading", { name: "What a stranger could work out from your file" })).toBeVisible({ timeout: 60_000 });
}

/** Make the safer copy with the default choices and wait for the attack replay. */
export async function makeSaferCopy(page: Page): Promise<void> {
  await page.getByRole("button", { name: /Make the safer copy|Make it again/ }).click();
  await expect(page.getByRole("heading", { name: "Your safer copy" })).toBeVisible({ timeout: 120_000 });
}
