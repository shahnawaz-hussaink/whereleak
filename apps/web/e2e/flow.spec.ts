import { expect, test } from "@playwright/test";
import { SAMPLES, checkFile, makeSaferCopy, openApp } from "./helpers";

test("first screen shows the invented person, clearly labelled", async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole("note")).toContainText("invented person");
  // Findings start hidden: no guess is on the page until it is revealed.
  await expect(page.getByText(/probably live within/)).toHaveCount(0);
  await page.getByRole("button", { name: "Tap to reveal: Likely home" }).click();
  await expect(page.getByText(/probably live within/)).toBeVisible();
});

for (const [kind, name] of Object.entries(SAMPLES)) {
  test(`reads a ${kind} file and finds a likely home`, async ({ page }) => {
    await openApp(page);
    await checkFile(page, name);
    await expect(page.getByRole("note")).toHaveCount(0); // the demo label is gone
    await page.getByRole("button", { name: "Tap to reveal: Likely home" }).click();
    await expect(page.getByText(/You probably live within/)).toBeVisible();
  });
}

test("makes a safer copy, shows the attacks and never calls it anonymous", async ({ page }) => {
  await openApp(page);
  await checkFile(page, SAMPLES.android);
  await makeSaferCopy(page);
  await expect(page.getByText("This copy is safer, not anonymous.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Attack replay" })).toBeVisible();
  await expect(page.locator(".attack-list li")).toHaveCount(6);
  await page.getByRole("button", { name: "Next attack" }).click();
  await expect(page.getByText("Attack 2 of 6")).toBeVisible();
  const text = (await page.locator("body").innerText()).toLowerCase();
  expect(text).not.toMatch(/\banonymi[sz]ed\b|\bis anonymous\b|\bnow anonymous\b/);
});

test("the slider changes how many points the stranger gets", async ({ page }) => {
  await openApp(page);
  const slider = page.getByRole("slider");
  await slider.fill("0");
  await expect(page.locator(".big-number")).toHaveText("3");
  await slider.fill("7");
  await expect(page.locator(".big-number")).toHaveText("500");
});

test("explains a file it can't read, without crashing", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("file-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("just some notes, no locations here") });
  await expect(page.getByRole("alert")).toContainText("doesn't look like a location history file");
});

test("can be used with the keyboard alone", async ({ page }) => {
  await openApp(page);
  await page.getByRole("button", { name: "Tap to reveal: Likely home" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(/probably live within/)).toBeVisible();
});
