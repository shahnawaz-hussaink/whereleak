/**
 * End to end: build the site with different VITE_TILES_URL values and read the
 * Content-Security-Policy that every built page actually ships. Builds go to a
 * fresh temporary folder (never apps/web/dist, which a preview server may be
 * serving) without the public folder, which holds large tile files and has
 * nothing to do with the policy.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../..", import.meta.url));
const PAGES = ["index.html", "business/index.html", "pricing/index.html", "book/index.html"];
const DIRECTIVES = ["default-src", "script-src", "style-src", "img-src", "font-src", "connect-src", "worker-src", "manifest-src", "base-uri", "form-action"];
const work = mkdtempSync(join(tmpdir(), "whereleak-csp-"));
let n = 0;

afterAll(() => rmSync(work, { recursive: true, force: true }));

/** Build with VITE_TILES_URL set to `tiles` (or removed when undefined), restoring the environment afterwards. */
async function buildWith(tiles: string | undefined): Promise<string> {
  const outDir = join(work, `out-${n++}`);
  const before = process.env.VITE_TILES_URL;
  if (tiles === undefined) delete process.env.VITE_TILES_URL;
  else process.env.VITE_TILES_URL = tiles;
  try {
    await build({ root, configFile: join(root, "vite.config.ts"), mode: "production", publicDir: false, logLevel: "silent", build: { outDir, emptyOutDir: true } });
  } finally {
    if (before === undefined) delete process.env.VITE_TILES_URL;
    else process.env.VITE_TILES_URL = before;
  }
  return outDir;
}

const decode = (s: string) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Every CSP meta tag in a built page, decoded, plus where the first one sits relative to the first script. */
function policiesOf(html: string): { policies: string[]; beforeScripts: boolean } {
  const metas = [...html.matchAll(/<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*>/gi)];
  const policies = metas.map((m) => decode(/content="([^"]*)"/.exec(m[0])![1]!));
  const firstScript = html.search(/<script\b/i);
  return { policies, beforeScripts: metas.length > 0 && (firstScript === -1 || metas[0]!.index! < firstScript) };
}

/** Directive name -> its source list, failing on duplicates (a browser uses only the first). */
function directives(policy: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of policy.split(";")) {
    const [name, ...rest] = part.trim().split(/\s+/);
    if (!name) continue;
    expect(out.has(name), `duplicate directive ${name} in ${policy}`).toBe(false);
    out.set(name, rest.join(" "));
  }
  return out;
}

function connectSrcOfEveryPage(outDir: string): string[] {
  return PAGES.map((p) => {
    const { policies, beforeScripts } = policiesOf(readFileSync(join(outDir, p), "utf8"));
    expect(policies, p).toHaveLength(1);
    expect(beforeScripts, `${p}: CSP meta must come before any script`).toBe(true);
    const d = directives(policies[0]!);
    expect([...d.keys()], p).toEqual(DIRECTIVES);
    return d.get("connect-src")!;
  });
}

function builtJs(outDir: string): string {
  const dir = join(outDir, "assets");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
}

describe("built pages' Content-Security-Policy and VITE_TILES_URL", { timeout: 120_000 }, () => {
  it("allows no connections at all when VITE_TILES_URL is not set", async () => {
    expect(connectSrcOfEveryPage(await buildWith(undefined))).toEqual(PAGES.map(() => "'none'"));
  });

  it("treats an empty VITE_TILES_URL as not set", async () => {
    expect(connectSrcOfEveryPage(await buildWith(""))).toEqual(PAGES.map(() => "'none'"));
  });

  it("allows only this site for a path, on every page, and the app gets the same path", async () => {
    const out = await buildWith("/tiles/x.pmtiles");
    expect(connectSrcOfEveryPage(out)).toEqual(PAGES.map(() => "'self'"));
    expect(builtJs(out)).toContain("/tiles/x.pmtiles");
  });

  it("allows exactly the file's origin for a full address, on every page", async () => {
    const out = await buildWith("https://tiles.example.org/a.pmtiles");
    expect(connectSrcOfEveryPage(out)).toEqual(PAGES.map(() => "https://tiles.example.org"));
    expect(builtJs(out)).toContain("https://tiles.example.org/a.pmtiles");
  });

  it("keeps a non-default port and drops the path, query and hash", async () => {
    const out = await buildWith("HTTPS://Tiles.Example.ORG:8443/maps/a.pmtiles?v=2;x=*#z");
    expect(connectSrcOfEveryPage(out)).toEqual(PAGES.map(() => "https://tiles.example.org:8443"));
  });

  it("fails the build for a relative path, naming VITE_TILES_URL", async () => {
    await expect(buildWith("tiles/x.pmtiles")).rejects.toThrow(/VITE_TILES_URL/);
  });

  it("fails the build for a blank value, a protocol-relative address, another scheme or credentials", async () => {
    for (const bad of ["   ", "//tiles.example.org/a.pmtiles", "ftp://tiles.example.org/a.pmtiles", "https://u:p@tiles.example.org/a.pmtiles"]) {
      await expect(buildWith(bad), JSON.stringify(bad)).rejects.toThrow(/VITE_TILES_URL/);
    }
  });

  it("leaves the environment as it found it", () => {
    expect(process.env.VITE_TILES_URL).toBeUndefined();
  });

  // tilesConnectSrc passes "https://t.example.org;worker-src" through (the URL
  // parser decodes %3B in the host), so the built policy gains a second,
  // empty worker-src before the real one. Browsers use the first, which blocks
  // the app's workers. See tiles.edge.test.ts.
  it("a percent-encoded \";\" in the host cannot add a directive to the built policy", async () => {
    const out = await buildWith("https://t.example.org%3Bworker-src/a.pmtiles").catch(() => null);
    if (out === null) return; // refusing to build is a correct answer
    connectSrcOfEveryPage(out);
  });
});
