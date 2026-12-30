/**
 * Output-file safety for `whereleak clean`: never touch the original, never
 * replace another file silently, never leave a half-written copy behind.
 * Tiny hand-written files at public landmarks in Delhi.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli";

const CSV = "user_id,timestamp,lat,lng\na,2026-02-02T08:07:00+05:30,28.631451,77.216667\na,2026-02-02T09:07:00+05:30,28.612912,77.22951\n";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "whereleak-cli-safety-"));
  const src = join(dir, "mine.csv");
  writeFileSync(src, CSV);
  return { dir, src };
}

async function cli(...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

const OPTS = ["--no-auto", "--place", "28.612912,77.22951,300", "--tz", "Asia/Kolkata"];

describe("clean output safety", () => {
  it("refuses an output that is a link to the original, even with --force", async () => {
    const { dir, src } = setup();
    const link = join(dir, "link.csv");
    symlinkSync(src, link);
    const r = await cli("clean", src, "-o", link, "--force", ...OPTS);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/can't overwrite the original/);
    expect(readFileSync(src, "utf8")).toBe(CSV);
  });

  it("refuses to replace an existing file without --force, and replaces it with --force", async () => {
    const { dir, src } = setup();
    const out = join(dir, "out.csv");
    writeFileSync(out, "keep me");
    const r = await cli("clean", src, "-o", out, ...OPTS);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/already exists/);
    expect(readFileSync(out, "utf8")).toBe("keep me");

    const f = await cli("clean", src, "-o", out, "--force", ...OPTS);
    expect(f.code).toBe(0);
    expect(readFileSync(out, "utf8")).not.toContain("77.22951");
  });

  it("leaves no temporary file behind after a successful clean", async () => {
    const { dir, src } = setup();
    const r = await cli("clean", src, ...OPTS);
    expect(r.code).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(["mine.csv", "mine.safer.csv"]);
  });

  it("reports a write failure, exits 1, and writes nothing", async () => {
    const { dir, src } = setup();
    const out = join(dir, "missing-folder", "out.csv");
    const r = await cli("clean", src, "-o", out, ...OPTS);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Couldn't write the safer copy/);
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(dir)).toEqual(["mine.csv"]);
  });

  it("refuses an output that is a folder", async () => {
    const { dir, src } = setup();
    const r = await cli("clean", src, "-o", dir, "--force", ...OPTS);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/isn't a file/);
  });
});
