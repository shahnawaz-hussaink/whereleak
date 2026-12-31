/**
 * The files the deploy uploads: build the site into a fresh temporary folder
 * (never apps/web/dist, which a preview server may be serving) and check that
 * Cloudflare's _headers sends exactly the policy each built page carries in its
 * <meta> tag, plus frame-ancestors; that .assetsignore keeps the tile files
 * out; and that the 404 page is built like the other pages.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "../security";

const root = fileURLToPath(new URL("../..", import.meta.url));
const PAGES = ["index.html", "business/index.html", "pricing/index.html", "book/index.html", "404.html"];
const work = mkdtempSync(join(tmpdir(), "whereleak-deploy-"));
let n = 0;

afterAll(() => rmSync(work, { recursive: true, force: true }));

async function buildWith(tiles: string | undefined, publicDir: string | false = false): Promise<string> {
  const outDir = join(work, `out-${n++}`);
  const before = process.env.VITE_TILES_URL;
  if (tiles === undefined) delete process.env.VITE_TILES_URL;
  else process.env.VITE_TILES_URL = tiles;
  try {
    await build({ root, configFile: join(root, "vite.config.ts"), mode: "production", publicDir, logLevel: "silent", build: { outDir, emptyOutDir: true } });
  } finally {
    if (before === undefined) delete process.env.VITE_TILES_URL;
    else process.env.VITE_TILES_URL = before;
  }
  return outDir;
}

const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function metaPolicies(html: string): string[] {
  return [...html.matchAll(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi)].map((m) => decode(/content="([^"]*)"/.exec(m[0])![1]!));
}

/** Cloudflare's _headers format, strictly: a path in column 0, then two-space-indented "Name: value" lines. */
function parseHeaders(file: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const line of file.split("\n")) {
    if (line === "") continue;
    if (!line.startsWith(" ")) {
      expect(rules.has(line), `duplicate rule ${line}`).toBe(false);
      current = new Map();
      rules.set(line, current);
      continue;
    }
    const m = /^ {2}([A-Za-z-]+): (\S.*)$/.exec(line);
    expect(m, `header line ${JSON.stringify(line)}`).not.toBeNull();
    expect(current, "header line before any path").not.toBeNull();
    expect(current!.has(m![1]!), `duplicate header ${m![1]}`).toBe(false);
    current!.set(m![1]!, m![2]!);
  }
  return rules;
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split("\\").join("/"))
    .sort();
}

describe("the deployed files", { timeout: 120_000 }, () => {
  for (const tiles of [undefined, "/tiles/x.pmtiles", "https://tiles.example.org/a.pmtiles"]) {
    it(`_headers sends every page's own <meta> policy plus frame-ancestors, with tiles ${tiles ?? "unset"}`, async () => {
      const out = await buildWith(tiles);
      const headers = parseHeaders(readFileSync(join(out, "_headers"), "utf8"));
      const csp = headers.get("/*")!.get("Content-Security-Policy")!;
      expect(csp).toBe(`${contentSecurityPolicy(tiles)}; frame-ancestors 'none'`);
      for (const page of PAGES) {
        const metas = metaPolicies(readFileSync(join(out, page), "utf8"));
        expect(metas, page).toHaveLength(1);
        expect(csp, page).toBe(`${metas[0]}; frame-ancestors 'none'`);
        // A header policy and a meta policy are both enforced; frame-ancestors must not leak into the meta, where browsers ignore it with a warning.
        expect(metas[0], page).not.toContain("frame-ancestors");
      }
    });
  }

  it("_headers has exactly one rule, protective headers on every path and no long cache", async () => {
    const headers = parseHeaders(readFileSync(join(await buildWith(undefined), "_headers"), "utf8"));
    expect([...headers.keys()]).toEqual(["/*"]);
    const all = headers.get("/*")!;
    expect(all.has("Cache-Control"), "a long cache would also apply to 404s").toBe(false);
    expect(all.get("Strict-Transport-Security")).toMatch(/^max-age=\d{7,}/);
    for (const [k, v] of [
      ["X-Content-Type-Options", "nosniff"],
      ["Referrer-Policy", "no-referrer"],
      ["X-Frame-Options", "DENY"],
      ["Cross-Origin-Opener-Policy", "same-origin"],
      ["Cross-Origin-Resource-Policy", "same-origin"],
    ]) expect(all.get(k!), k).toBe(v);
    for (const f of ["camera", "geolocation", "microphone", "payment", "usb", "browsing-topics"]) expect(all.get("Permissions-Policy")).toContain(`${f}=()`);
  });

  it("_headers stays well inside Cloudflare's limits (100 rules, 2,000 characters a line)", async () => {
    const file = readFileSync(join(await buildWith("https://tiles.example.org:8443/a.pmtiles"), "_headers"), "utf8");
    expect(file.endsWith("\n")).toBe(true);
    expect(file).not.toContain("\r");
    for (const line of file.split("\n")) expect(line.length).toBeLessThan(2000);
  });

  it(".assetsignore leaves out exactly the tiles folder", async () => {
    expect(readFileSync(join(await buildWith(undefined), ".assetsignore"), "utf8")).toBe("tiles/\n");
  });

  it("the 404 page is built with the policy <meta> first, noindex, and its script under /assets/", async () => {
    const out = await buildWith(undefined);
    const html = readFileSync(join(out, "404.html"), "utf8");
    expect(html.search(/http-equiv="Content-Security-Policy"/)).toBeLessThan(html.search(/<script\b/));
    expect(html).toMatch(/<meta name="robots" content="noindex"/);
    expect(html).toMatch(/<meta name="referrer" content="no-referrer"/);
    const src = /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(src, "a root-relative script, so /a/b/missing works too").toBeDefined();
    expect(filesUnder(out)).toContain(src!.slice(1));
    // The other pages must not be noindex.
    for (const page of PAGES.filter((p) => p !== "404.html")) expect(readFileSync(join(out, page), "utf8"), page).not.toContain("noindex");
  });

  it("with the public folder, tiles are copied but ignored, and every uploaded file is under Cloudflare's 25 MiB", async () => {
    const pub = join(work, "public");
    mkdirSync(join(pub, "tiles"), { recursive: true });
    writeFileSync(join(pub, "robots.txt"), "User-agent: *\n");
    writeFileSync(join(pub, "tiles", "x.pmtiles"), "fake");
    const out = await buildWith("/tiles/x.pmtiles", pub);
    const files = filesUnder(out);
    expect(files).toEqual(expect.arrayContaining(["_headers", ".assetsignore", "404.html", "robots.txt", "tiles/x.pmtiles"]));
    for (const f of files.filter((f) => !f.startsWith("tiles/"))) expect(statSync(join(out, f)).size, f).toBeLessThan(25 * 1024 * 1024);
  });

  it("a _headers or .assetsignore in the public folder can't silently replace the generated one", async () => {
    const pub = join(work, "public-clash");
    mkdirSync(pub, { recursive: true });
    writeFileSync(join(pub, "_headers"), "/*\n  X-Test: from-public\n");
    const out = await buildWith(undefined, pub).catch((e: Error) => e);
    if (out instanceof Error) return; // refusing to build is a correct answer
    expect(readFileSync(join(out, "_headers"), "utf8")).toContain("Content-Security-Policy");
  });
});
