/**
 * wrangler.jsonc for the tiles Worker: only /tiles/* may run the script, with the bindings the
 * Worker's code uses; and the CI build step's check on a VITE_TILES_URL path on this site.
 */
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

/** Drop // and /* *\/ comments outside strings, then trailing commas: enough for wrangler.jsonc. */
function parseJsonc(text: string): unknown {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i = text.indexOf("*/", i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

interface Wrangler {
  main?: string;
  assets?: { directory?: string; binding?: string; run_worker_first?: unknown; not_found_handling?: string };
  r2_buckets?: { binding: string; bucket_name: string; preview_bucket_name?: string }[];
  routes?: unknown;
  route?: unknown;
  observability?: { enabled?: boolean };
  [k: string]: unknown;
}

const config = parseJsonc(readFileSync(join(root, "wrangler.jsonc"), "utf8")) as Wrangler;

describe("wrangler.jsonc and the tiles Worker", () => {
  it("runs the Worker first only for /tiles/*: never `true`, never a broader pattern", () => {
    expect(config.assets?.run_worker_first).toEqual(["/tiles/*"]);
  });

  it("points main at the Worker entry, which exists, and gives it exactly the ASSETS and TILES bindings it uses", () => {
    expect(config.main).toBe("./apps/web/src/worker/index.ts");
    expect(existsSync(join(root, config.main!))).toBe(true);
    expect(config.assets?.binding).toBe("ASSETS");
    expect(config.r2_buckets).toEqual([{ binding: "TILES", bucket_name: "whereleak-tiles" }]);
    const entry = readFileSync(join(root, config.main!), "utf8");
    expect(entry).toMatch(/env\.TILES\b/);
    expect(entry).toMatch(/env\.ASSETS\.fetch\b/);
    for (const other of ["kv_namespaces", "d1_databases", "durable_objects", "queues", "services", "vars", "routes", "route", "triggers"]) {
      expect(config[other], other).toBeUndefined();
    }
  });

  it("the Worker's own prefix check matches the routing pattern (both '/tiles/')", () => {
    const tiles = readFileSync(join(root, "apps/web/src/worker/tiles.ts"), "utf8");
    expect(tiles).toContain('url.pathname.startsWith("/tiles/")');
    expect((config.assets!.run_worker_first as string[])[0]).toBe("/tiles/*");
  });

  it("keeps Cloudflare's request logs off and the static site's 404 page", () => {
    expect(config.observability).toEqual({ enabled: false });
    expect(config.assets?.not_found_handling).toBe("404-page");
    expect(config.assets?.directory).toBe("./apps/web/dist");
  });
});

// js-yaml through @lhci/cli -> @lhci/utils, as ci-deploy.test.ts does.
const fromCli = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
const yaml = createRequire(fromCli.resolve("@lhci/utils/package.json"))("js-yaml") as { load(s: string): unknown };
const wf = yaml.load(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8")) as { jobs: { deploy: { steps: { name?: string; run?: string; shell?: string }[] } } };
const buildStep = wf.jobs.deploy.steps.find((s) => s.name === "Build the site")!;

const work = mkdtempSync(join(tmpdir(), "whereleak-wcfg-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let n = 0;

/** The build step under GitHub's default shell (bash -e, no shell: key), with a fake pnpm that prints "built". */
function runBuild(tilesUrl: string): Promise<{ code: number; log: string }> {
  expect(buildStep.shell).toBeUndefined();
  const dir = join(work, `b${n++}`);
  mkdirSync(join(dir, "bin"), { recursive: true });
  writeFileSync(join(dir, "bin", "pnpm"), "#!/bin/sh\necho built\n");
  chmodSync(join(dir, "bin", "pnpm"), 0o755);
  writeFileSync(join(dir, "step.sh"), buildStep.run!);
  return new Promise((ok) => {
    execFile("bash", ["-e", join(dir, "step.sh")], { cwd: dir, env: { PATH: `${join(dir, "bin")}:${process.env.PATH}`, VITE_TILES_URL: tilesUrl, LC_ALL: "C.UTF-8" } }, (err, stdout) => {
      ok({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, log: stdout });
    });
  });
}

describe("ci.yml build step: a map path on this site", () => {
  it("accepts the longest name the Worker serves and refuses one character more", async () => {
    const ok = `/tiles/${"a".repeat(100)}.pmtiles`;
    expect((await runBuild(ok)).log).toContain("built");
    const long = await runBuild(`/tiles/${"a".repeat(101)}.pmtiles`);
    expect(long.code).not.toBe(0);
  });

  it("refuses unicode, a trailing slash, a double slash, a space and a percent escape", async () => {
    for (const t of ["/tiles/ındia.pmtiles", "/tiles/india.pmtiles/", "/tiles//india.pmtiles", "/tiles/in dia.pmtiles", "/tiles/indi%61.pmtiles", "/tiles/india.pmtiles "]) {
      const r = await runBuild(t);
      expect(r.code, t).not.toBe(0);
      expect(r.log, t).not.toContain("built");
    }
  });

  // ci.yml build step: `printf '%s' "$VITE_TILES_URL" | grep -Eq '^/tiles/...$'` matches line by
  // line, so a value whose FIRST line is a good path passes the check whatever follows. Low
  // impact: the build itself then fails (tilesConnectSrc refuses control characters), just not
  // with this step's message. Fix: grep -x plus a check for no newline, or a bash [[ =~ ]] test.
  it("refuses a multi-line value whose first line is a good path", async () => {
    const r = await runBuild("/tiles/india.pmtiles\nhttps://evil.example/x.pmtiles");
    expect(r.code).not.toBe(0);
    expect(r.log).not.toContain("built");
  });
});
