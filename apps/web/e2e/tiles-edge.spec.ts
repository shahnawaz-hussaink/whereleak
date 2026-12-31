/**
 * Edge cases for the page-wide street-map choice, in a real browser. Like
 * tiles.spec.ts, this spec builds its own copy (VITE_TILES_URL set to a path
 * on this site) into a temporary folder and serves it on a free port of its own.
 *
 * Covered: the consent question (focus, one question at a time, saying no,
 * the keyboard), theme changes while street maps are on, the attack replay,
 * reduced motion, one WebGL map per panel, and that "Back to points only"
 * really stops all tile downloads.
 *
 * The tests for Escape, focus after answering, and the light theme on a
 * dark device were written while those were broken, and pass since the fix.
 */
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { build, preview, type PreviewServer } from "vite";
import { makeSaferCopy } from "./helpers";

const TILES = "/tiles/hyderabad.pmtiles";
const root = fileURLToPath(new URL("..", import.meta.url));

let server: PreviewServer;
let origin: string;
let work: string;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  test.setTimeout(180_000);
  work = mkdtempSync(join(tmpdir(), "whereleak-tiles-edge-e2e-"));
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
  origin = `http://127.0.0.1:${addr.port}`;
});

test.afterAll(async () => {
  await server?.close();
  if (work) rmSync(work, { recursive: true, force: true });
});

declare global {
  interface Window {
    __gl: { made: number; lost: number };
  }
}

/** Count WebGL contexts as they are made and lost (MapLibre loses its context on remove()). */
function countWebGL(page: Page) {
  return page.addInitScript(() => {
    window.__gl = { made: 0, lost: 0 };
    const orig = HTMLCanvasElement.prototype.getContext;
    const seen = new WeakSet<HTMLCanvasElement>();
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      const ctx = (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      if (ctx && /webgl/.test(type) && !seen.has(this)) {
        seen.add(this);
        window.__gl.made++;
        this.addEventListener("webglcontextlost", () => window.__gl.lost++);
      }
      return ctx;
    } as typeof orig;
  });
}

/** Every request (page and workers), console errors, uncaught errors and WebGL warnings. */
function watch(page: Page) {
  const urls: string[] = [];
  const errors: string[] = [];
  const gl: string[] = [];
  page.context().on("request", (r) => urls.push(r.url()));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
    // A graphics driver's speed hint ("GL Driver Message (OpenGL, Performance, …)", seen on CI's
    // software GPU) is about the machine, not the page; every other WebGL message still fails.
    if (/WebGL|too many active/i.test(m.text()) && !/GL Driver Message \([^)]*\bPerformance\b/.test(m.text()))
      gl.push(`${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  const outside = () => urls.filter((u) => !u.startsWith("blob:") && !u.startsWith("data:") && new URL(u).origin !== origin);
  const tiles = () => urls.filter((u) => u.includes("/tiles/"));
  return { urls, errors, gl, outside, tiles };
}

async function open(page: Page): Promise<void> {
  await page.goto(`${origin}/`);
  await expect(page.getByRole("heading", { name: /invented person/ })).toBeVisible({ timeout: 30_000 });
}

const panels = (page: Page) => page.locator("figure.map-panel");
const streets = (page: Page) => page.locator(".map.street");
/** MapLibre's own WebGL canvas, one per street map. */
const glCanvases = (page: Page) => page.locator(".map.street canvas.maplibregl-canvas");

/** Agree on the report's map and wait until every panel is a street map with its WebGL canvas. */
async function streetsOn(page: Page): Promise<number> {
  const n = await panels(page).count();
  await page.getByRole("button", { name: "Show street maps" }).first().click();
  await page.getByRole("button", { name: "Load street maps" }).click();
  await expect(streets(page)).toHaveCount(n, { timeout: 30_000 });
  await expect(glCanvases(page)).toHaveCount(n, { timeout: 30_000 });
  return n;
}

/** Mean luminance (0-255) of what an element shows on screen. */
async function luminance(page: Page, el: Locator): Promise<number> {
  const png = await el.screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const x = c.getContext("2d")!;
    x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    return s / (d.length / 4);
  }, png.toString("base64"));
}

const playNarrowing = async (page: Page) => {
  const narrowing = page.locator("section.narrow");
  await narrowing.getByRole("button", { name: /^Play it/ }).click();
  await expect(narrowing.locator("li.current")).toContainText("One spot", { timeout: 30_000 });
};

test.describe("the consent question", () => {
  test("opens on the map that asked with focus on 'Keep points only', one at a time, and saying no loads nothing", async ({ page }) => {
    const w = watch(page);
    await open(page);
    const n = await panels(page).count();
    const report = page.locator("section.report");
    const narrowing = page.locator("section.narrow");

    await report.getByRole("button", { name: "Show street maps" }).click();
    await expect(report.getByRole("dialog")).toBeVisible();
    await expect(report.getByRole("dialog")).toHaveAccessibleName(/every map on the page/);
    await expect(report.getByRole("button", { name: "Keep points only" })).toBeFocused();
    // The map that asked hides its own button while the question is open; the others still offer it.
    await expect(report.getByRole("button", { name: "Show street maps" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(n - 1);

    // Asking from a second map moves the one question there.
    await narrowing.getByRole("button", { name: "Show street maps" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(narrowing.getByRole("dialog")).toBeVisible();
    await expect(narrowing.getByRole("button", { name: "Keep points only" })).toBeFocused();
    await expect(report.getByRole("button", { name: "Show street maps" })).toHaveCount(1);

    // Saying no closes it and nothing at all is fetched for maps.
    await narrowing.getByRole("button", { name: "Keep points only" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(n);
    await page.waitForTimeout(1000);
    expect(w.tiles(), "tile requests after saying no").toEqual([]);
    expect(w.urls.filter((u) => /maplibre/i.test(u)), "map code after saying no").toEqual([]);
    await expect(streets(page)).toHaveCount(0);
    expect(w.errors).toEqual([]);
  });

  test("can be answered with the keyboard alone: Tab to 'Load street maps' and Enter", async ({ page }) => {
    await open(page);
    const n = await panels(page).count();
    const report = page.locator("section.report");
    await report.getByRole("button", { name: "Show street maps" }).focus();
    await page.keyboard.press("Enter");
    await expect(report.getByRole("button", { name: "Keep points only" })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(report.getByRole("button", { name: "Load street maps" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(streets(page)).toHaveCount(n, { timeout: 30_000 });
  });

  test("Escape closes the question and keeps points only", async ({ page }) => {
    await open(page);
    const report = page.locator("section.report");
    await report.getByRole("button", { name: "Show street maps" }).click();
    await expect(report.getByRole("button", { name: "Keep points only" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 2000 });
  });

  test("after 'Keep points only', focus goes back to the map's 'Show street maps' button", async ({ page }) => {
    await open(page);
    const report = page.locator("section.report");
    await report.getByRole("button", { name: "Show street maps" }).click();
    await report.getByRole("button", { name: "Keep points only" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(report.getByRole("button", { name: "Show street maps" })).toBeFocused({ timeout: 2000 });
  });

  test("after 'Load street maps', focus lands on the map's 'Back to points only' button, not <body>", async ({ page }) => {
    await open(page);
    const report = page.locator("section.report");
    await report.getByRole("button", { name: "Show street maps" }).click();
    await report.getByRole("button", { name: "Load street maps" }).click();
    await expect(report.getByRole("button", { name: "Back to points only" })).toBeFocused({ timeout: 2000 });
  });
});

test.describe("street maps in the browser", () => {
  test("one WebGL map per panel, and changing the theme twice rebuilds them cleanly with nothing from outside", async ({ page }) => {
    await countWebGL(page);
    const w = watch(page);
    await open(page);
    const n = await streetsOn(page);
    const live = () => page.evaluate(() => window.__gl.made - window.__gl.lost);
    await expect.poll(live).toBe(n);

    const theme = page.locator("button.theme");
    for (let k = 0; k < 2; k++) {
      const was = await page.evaluate(() => document.documentElement.dataset.theme);
      await theme.click();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).not.toBe(was);
      await expect(streets(page)).toHaveCount(n);
      await expect(glCanvases(page)).toHaveCount(n);
      // Every old map gave its context back; no more live contexts than maps.
      await expect.poll(live, { timeout: 15_000 }).toBe(n);
      expect(await page.evaluate(() => window.__gl.made)).toBe(n * (k + 2));
    }
    await page.waitForTimeout(1500);
    expect(w.outside(), "requests to anywhere but this page's origin").toEqual([]);
    expect(w.tiles().every((u) => u.startsWith(`${origin}${TILES}`))).toBe(true);
    expect(w.errors, "console errors").toEqual([]);
    expect(w.gl, "WebGL warnings").toEqual([]);
  });

  test("the street map follows the theme button: darker after switching to dark, lighter after switching back", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await open(page);
    await streetsOn(page);
    const map = page.locator("section.report .map.street");
    await page.waitForTimeout(2500);
    const light = await luminance(page, map);
    await page.locator("button.theme").click();
    await expect.poll(() => luminance(page, map), { timeout: 20_000, intervals: [500] }).toBeLessThan(light - 40);
    const dark = await luminance(page, map);
    await page.locator("button.theme").click();
    await expect.poll(() => luminance(page, map), { timeout: 20_000, intervals: [500] }).toBeGreaterThan(dark + 40);
  });

  test("on a device set to dark mode, choosing the light theme gives a light street map", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page);
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    await streetsOn(page);
    const map = page.locator("section.report .map.street");
    await page.waitForTimeout(2500);
    const dark = await luminance(page, map);
    const pageDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.locator("button.theme").click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
    // The page itself goes light, and so should the map.
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe(pageDark);
    await expect.poll(() => luminance(page, map), { timeout: 15_000, intervals: [500] }).toBeGreaterThan(dark + 40);
  });

  test("with reduced motion, the narrowing replay still reaches its last step on a street map", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const w = watch(page);
    await open(page);
    await streetsOn(page);
    await playNarrowing(page);
    await expect(page.locator("section.narrow .map.street")).toHaveCount(1);
    expect(w.errors).toEqual([]);
  });

  test("the attack replay's map also becomes a street map, keeps stepping, and can switch the page back", async ({ page }) => {
    test.setTimeout(240_000);
    await countWebGL(page);
    const w = watch(page);
    await open(page);
    await streetsOn(page);
    await makeSaferCopy(page);

    const replay = page.locator("section.replay");
    const n = await panels(page).count();
    await expect(replay.locator("figure.map-panel")).toHaveCount(1);
    await expect(replay.locator(".map.street")).toHaveCount(1, { timeout: 30_000 });
    await expect(streets(page)).toHaveCount(n);
    await expect(glCanvases(page)).toHaveCount(n, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => window.__gl.made - window.__gl.lost)).toBe(n);
    // Compact: no points-only caption, just the switch back.
    await expect(replay.locator("figcaption")).toHaveText("Back to points only");

    const step = replay.getByText(/^Attack \d of \d$/);
    const total = Number((await step.textContent())!.match(/of (\d)/)![1]);
    for (let k = 2; k <= total; k++) {
      await replay.getByRole("button", { name: "Next attack" }).click();
      await expect(step).toHaveText(`Attack ${k} of ${total}`);
      await expect(replay.locator(".map.street")).toHaveCount(1);
      await expect(replay.locator(".map.street")).toHaveAttribute("aria-label", /\S: \S/);
    }

    // Its own "Back to points only" switches every map back.
    await replay.getByRole("button", { name: "Back to points only" }).click();
    await expect(streets(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show street maps" })).toHaveCount(n);
    await expect.poll(() => page.evaluate(() => window.__gl.made - window.__gl.lost)).toBe(0);
    expect(w.outside()).toEqual([]);
    expect(w.errors).toEqual([]);
  });
});

test.describe("privacy after going back", () => {
  test("after 'Back to points only', the narrowing replay plays without a single tile request", async ({ page }) => {
    const w = watch(page);
    await open(page);
    await streetsOn(page);
    await expect.poll(() => w.tiles().length, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1500);

    await page.getByRole("button", { name: "Back to points only" }).first().click();
    await expect(streets(page)).toHaveCount(0);
    const before = w.tiles().length;
    const all = w.urls.length;

    await playNarrowing(page);
    // Step back and forward by hand too, and move between few-points steps if offered.
    const narrowing = page.locator("section.narrow");
    await narrowing.getByRole("button", { name: "Previous step" }).click();
    await narrowing.getByRole("button", { name: /^Next step/ }).click();
    await page.waitForTimeout(1500);

    expect(w.tiles().slice(before), "tile requests after going back").toEqual([]);
    expect(w.urls.slice(all), "any request at all after going back").toEqual([]);
    expect(w.errors).toEqual([]);
  });
});
