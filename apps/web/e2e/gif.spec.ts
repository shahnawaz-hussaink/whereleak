/**
 * Makes docs/demo.gif for the README, from the invented person only (every
 * place is a public landmark). Skipped unless GIF=1:
 *   GIF=1 pnpm --filter @whereleak/web exec playwright test gif --project desktop
 * Frames are screenshots; the same browser decodes them on a blank page, and
 * gifenc encodes them, so nothing beyond Playwright needs installing.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import gifenc from "gifenc";
import { openApp } from "./helpers";

const { GIFEncoder, applyPalette, quantize } = gifenc;
const OUT = fileURLToPath(new URL("../../../docs/demo.gif", import.meta.url));
const W = 760;
const H = 760;

test.skip(!process.env.GIF, "only when making the README GIF");
test.setTimeout(240_000);

test("README GIF from the invented person", async ({ page, context }) => {
  await page.setViewportSize({ width: W, height: H });
  await page.emulateMedia({ colorScheme: "light" });

  // Screenshots are kept as PNGs while filming, with the real time each one
  // stayed on screen, and only encoded at the end: encoding is slow, and doing
  // it while filming would let the animation run past unrecorded.
  const shots: { png: Buffer; ms: number }[] = [];
  const shoot = async (ms: number) => {
    const png = await page.screenshot({ type: "png" });
    const prev = shots.at(-1);
    if (prev && prev.png.equals(png)) prev.ms += ms;
    else shots.push({ png, ms });
  };
  const hold = (ms: number) => shoot(ms);
  /** Film for `totalMs`, as fast as screenshots allow, timing each frame by the clock. */
  const film = async (totalMs: number) => {
    const end = Date.now() + totalMs;
    let png = await page.screenshot({ type: "png" });
    let at = Date.now();
    while (at < end) {
      const next = await page.screenshot({ type: "png" });
      const now = Date.now();
      const prev = shots.at(-1);
      if (prev && prev.png.equals(png)) prev.ms += now - at;
      else shots.push({ png, ms: now - at });
      png = next;
      at = now;
    }
    shots.push({ png, ms: 100 });
  };
  const scrollTo = async (selector: string, offset: number) => {
    await page.locator(selector).first().evaluate((el, o) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - o), offset);
    await page.waitForTimeout(250);
  };

  await openApp(page);
  await expect(page.getByRole("note")).toContainText("This is an invented person, not you.");
  await hold(1800);

  // The sticky example note stays on top, so each section goes just under it.
  const note = await page.getByRole("note").boundingBox();
  const below = Math.round((note?.height ?? 120) + 16);

  // The report, hidden under black bars, then one finding revealed.
  await scrollTo("#report-title", below);
  await hold(1400);
  await page.getByRole("button", { name: "Tap to reveal: Likely home" }).click();
  await page.waitForTimeout(300);
  await hold(1800);

  // From a whole city to one spot.
  await scrollTo(".narrow h2", below);
  await hold(1000);
  await page.locator(".narrow").getByRole("button", { name: /^Play it/ }).click();
  await film(9_000);
  await expect(page.locator(".narrow li.current")).toContainText("One spot");
  await hold(3000);

  // Encode: the same browser decodes each PNG to pixels, gifenc makes the GIF.
  const decoder = await context.newPage();
  const gif = GIFEncoder();
  for (const { png, ms } of shots) {
    const rgba = await decoder.evaluate(
      async ({ b64, w, h }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0, w, h);
        return Array.from(ctx.getImageData(0, 0, w, h).data);
      },
      { b64: png.toString("base64"), w: W, h: H },
    );
    const data = Uint8Array.from(rgba);
    const palette = quantize(data, 128);
    gif.writeFrame(applyPalette(data, palette), W, H, { palette, delay: ms });
  }
  gif.finish();
  writeFileSync(OUT, gif.bytes());
  await decoder.close();
});
