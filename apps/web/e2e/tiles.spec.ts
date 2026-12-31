/**
 * Street-map tiles on this site itself (VITE_TILES_URL=/tiles/...). This spec
 * builds its own copy into a temporary folder and serves it on a free port of
 * its own, so it doesn't depend on (or disturb) the build the other specs use.
 *
 * Before the person agrees, nothing is fetched from the tiles path. After they
 * agree, every request goes to the page's own origin, whichever host name the
 * page was opened with (localhost, or an address like the one used on Wi-Fi),
 * and the browser reports no CSP violation.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { build, preview, type PreviewServer } from "vite";

const TILES = "/tiles/hyderabad.pmtiles";
const root = fileURLToPath(new URL("..", import.meta.url));

let server: PreviewServer;
let port: number;
let work: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  work = mkdtempSync(join(tmpdir(), "whereleak-tiles-e2e-"));
  const outDir = join(work, "dist");
  const before = process.env.VITE_TILES_URL;
  process.env.VITE_TILES_URL = TILES;
  try {
    await build({ root, configFile: join(root, "vite.config.ts"), mode: "production", logLevel: "silent", build: { outDir, emptyOutDir: true } });
    // A real (tiny) map file, so the street map loads without errors on any machine, CI included.
    mkdirSync(join(outDir, "tiles"), { recursive: true });
    copyFileSync(fileURLToPath(new URL("./fixtures/hyderabad-z9-11.pmtiles", import.meta.url)), join(outDir, "tiles", "hyderabad.pmtiles"));
  } finally {
    if (before === undefined) delete process.env.VITE_TILES_URL;
    else process.env.VITE_TILES_URL = before;
  }
  server = await preview({ root, configFile: join(root, "vite.config.ts"), logLevel: "silent", build: { outDir }, preview: { host: "127.0.0.1", port: 0, strictPort: false, open: false } });
  const addr = server.httpServer.address();
  if (!addr || typeof addr === "string") throw new Error("preview server has no port");
  port = addr.port;
});

test.afterAll(async () => {
  await server?.close();
  if (work) rmSync(work, { recursive: true, force: true });
});

/** Every request the page and its workers make, plus CSP violations the browser reports. */
function watch(page: Page) {
  const urls: string[] = [];
  const violations: string[] = [];
  page.context().on("request", (r) => urls.push(r.url()));
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  return { urls, violations };
}

for (const host of ["127.0.0.1", "localhost"]) {
  test(`on ${host}: no tile request before consent, only this site's own origin after it`, async ({ page }) => {
    const origin = `http://${host}:${port}`;
    const { urls, violations } = watch(page);
    await page.goto(`${origin}/`);
    await expect(page.getByRole("heading", { name: /invented person/ })).toBeVisible({ timeout: 30_000 });

    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute("content");
    expect(csp).toMatch(/connect-src 'self';/);

    // Ask, then look at the question for a moment: still nothing from the tiles path.
    await page.getByRole("button", { name: "Show street maps" }).first().click();
    await expect(page.getByRole("dialog")).toContainText("every map on the page");
    await page.waitForTimeout(1000);
    expect(urls.filter((u) => u.includes("/tiles/")), "tile requests before consent").toEqual([]);
    expect(urls.filter((u) => u.includes("maplibre")), "map code before consent").toEqual([]);

    // Say no: still nothing.
    await page.getByRole("button", { name: "Keep points only" }).click();
    await page.waitForTimeout(500);
    expect(urls.filter((u) => u.includes("/tiles/"))).toEqual([]);

    // Agree: the tiles file is read from this page's own origin.
    await page.getByRole("button", { name: "Show street maps" }).first().click();
    const tileRequest = page.context().waitForEvent("request", { predicate: (r) => r.url().includes(TILES), timeout: 30_000 });
    await page.getByRole("button", { name: "Load street maps" }).click();
    expect(new URL((await tileRequest).url()).origin).toBe(origin);
    await page.waitForTimeout(1500);

    const outside = urls.filter((u) => !u.startsWith("blob:") && !u.startsWith("data:") && new URL(u).origin !== origin);
    expect(outside, "requests to anywhere but this page's origin").toEqual([]);
    expect(violations, "CSP violations").toEqual([]);
  });
}

test("one choice switches every map on the page, and one click switches them all back", async ({ page }) => {
  const origin = `http://127.0.0.1:${port}`;
  await page.goto(`${origin}/`);
  await expect(page.getByRole("heading", { name: /invented person/ })).toBeVisible({ timeout: 30_000 });
  const pointMaps = await page.locator("figure.map-panel").count();
  expect(pointMaps, "the report, the narrowing replay and the few-points maps").toBeGreaterThanOrEqual(3);
  await expect(page.locator(".map.street")).toHaveCount(0);

  // Every map offers the choice, and asking from one of the later maps opens the question right there.
  await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(pointMaps);
  const narrowing = page.locator("section.narrow");
  await narrowing.getByRole("button", { name: "Show street maps" }).click();
  await expect(narrowing.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await narrowing.getByRole("button", { name: "Load street maps" }).click();

  await expect(page.locator(".map.street")).toHaveCount(pointMaps, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to points only" })).toHaveCount(pointMaps);

  // The narrowing replay keeps stepping on the street map.
  await narrowing.getByRole("button", { name: /^Play it/ }).click();
  await expect(narrowing.locator("li.current")).toContainText("One spot", { timeout: 20_000 });
  await expect(narrowing.locator(".map.street")).toHaveCount(1);

  await page.getByRole("button", { name: "Back to points only" }).first().click();
  await expect(page.locator(".map.street")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(pointMaps);
});
