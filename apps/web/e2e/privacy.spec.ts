/**
 * The core promise: a person's file never leaves the browser. Every request
 * the page or its worker makes is recorded while a file is checked, cleaned
 * and downloaded, and the test fails if any of them carries the file's name,
 * its coordinates, or any piece of its contents.
 */
import { expect, test, type Request } from "@playwright/test";
import { SAMPLES, checkFile, fixtureText, makeSaferCopy, openApp } from "./helpers";

interface Seen {
  url: string;
  method: string;
  body: string;
  resourceType: string;
}

/** Distinctive strings from a file: coordinates with 4+ decimals, and 24-character slices. */
function secretsOf(text: string): string[] {
  const coords = [...new Set(text.match(/-?\d{1,3}\.\d{4,}/g) ?? [])].slice(0, 400);
  const slices: string[] = [];
  for (let i = 0; i + 24 <= text.length && slices.length < 400; i += Math.max(24, Math.floor(text.length / 400))) {
    const s = text.slice(i, i + 24);
    if (s.trim().length === 24) slices.push(s);
  }
  // Coordinates also travel as E7 integers and URL-encoded.
  const e7 = coords.map((c) => String(Math.round(Number(c) * 1e7)));
  return [...coords, ...e7, ...slices, ...slices.map(encodeURIComponent)];
}

for (const [kind, name] of [
  ["Android Timeline", SAMPLES.android],
  ["multi-person CSV", SAMPLES.company],
  ["GPX", SAMPLES.gpx],
] as const) {
  test(`no request carries any of a ${kind} file`, async ({ page, context, baseURL }) => {
    const seen: Seen[] = [];
    const record = (r: Request) => seen.push({ url: r.url(), method: r.method(), body: r.postData() ?? "", resourceType: r.resourceType() });
    context.on("request", record);
    page.on("websocket", (ws) => seen.push({ url: ws.url(), method: "WEBSOCKET", body: "", resourceType: "websocket" }));

    await openApp(page);
    await checkFile(page, name);
    await page.getByRole("button", { name: "Reveal everything" }).click();
    const slider = page.getByRole("slider");
    if (await slider.count()) await slider.fill("5");
    await makeSaferCopy(page);
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: /^Download / }).click();
    expect((await download).suggestedFilename()).toContain(".safer");
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForTimeout(500);

    expect(seen.length).toBeGreaterThan(0);
    const origin = new URL(baseURL!).origin;
    const secrets = [name, encodeURIComponent(name), ...secretsOf(fixtureText(name))];
    for (const r of seen) {
      // Only this site, only reading, never sending.
      expect(r.url.startsWith("blob:") || r.url.startsWith("data:") || new URL(r.url).origin === origin, r.url).toBe(true);
      expect(["GET", "HEAD"], `${r.method} ${r.url}`).toContain(r.method);
      expect(r.body, r.url).toBe("");
      for (const s of secrets) expect(r.url.includes(s), `${r.url} contains ${s}`).toBe(false);
    }
  });
}

test("keeps working with the network switched off", async ({ page, context }) => {
  await openApp(page);
  await context.setOffline(true);
  await checkFile(page, SAMPLES.records);
  await makeSaferCopy(page);
  await expect(page.getByRole("link", { name: /^Download / })).toBeVisible();
});

test("ships a Content-Security-Policy that allows no outside connections", async ({ page }) => {
  await page.goto("/");
  const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
  expect(csp).toContain("default-src 'none'");
  expect(csp).toMatch(/connect-src 'none'/);
  expect(csp).not.toMatch(/https?:\/\//);
});

test("loads no third-party scripts, fonts or trackers", async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await openApp(page);
  const origin = new URL(baseURL!).origin;
  expect(urls.filter((u) => !u.startsWith(origin) && !u.startsWith("blob:") && !u.startsWith("data:"))).toEqual([]);
});
