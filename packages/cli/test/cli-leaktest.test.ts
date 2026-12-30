import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { LEAK_EXIT, run } from "../src/cli";

const FIX = join(import.meta.dirname, "..", "..", "sample", "fixtures");
const dir = mkdtempSync(join(tmpdir(), "whereleak-leak-"));
const users = join(dir, "users.csv");
const masked = join(dir, "users.masked.csv");

async function cli(...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

/** Coordinates with 4+ decimals, or lat/lng keys. */
const COORDS = /-?\d{1,3}\.\d{4,}|"(lat|lng)"/;

beforeAll(async () => {
  copyFileSync(join(FIX, "sample-company-20-users.csv"), users);
  const r = await cli("clean", users, "-o", masked, "--tz", "Asia/Kolkata");
  expect(r.code).toBe(0);
}, 120_000);

describe("whereleak leaktest", () => {
  it("one file: reports confident homes and workplaces as shares, with no coordinates", async () => {
    const r = await cli("leaktest", users, "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/20 users\./);
    expect(r.out).toMatch(/Homes: found with medium or high confidence for \d+ of 20 users \(\d+%\)/);
    expect(r.out).toMatch(/Add --original/);
    expect(r.out).toMatch(/Not legal advice/);
    expect(r.out).not.toMatch(COORDS);
  });

  it("compare mode: attacks the masked file against the original", async () => {
    const r = await cli("leaktest", masked, "--original", users, "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/against users\.csv/);
    expect(r.out).toMatch(/Homes: found within 150 m for \d+ of 20 users/);
    expect(r.out).toMatch(/by attack:/);
    expect(r.out).not.toMatch(COORDS);
  }, 120_000);

  it("--json gives the full result, per-user rows included, still with no coordinates", async () => {
    const r = await cli("leaktest", masked, "--original", users, "--json", "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    expect(j.result.mode).toBe("compare");
    expect(j.result.users).toBe(20);
    expect(j.result.rows).toHaveLength(20);
    expect(j.original).toBe("users.csv");
    expect(j.failed).toBe(false);
    expect(r.out).not.toMatch(COORDS);
  }, 120_000);

  it("--fail-above exits 3 when too many homes are exposed, and 0 when within the limit", async () => {
    const strict = await cli("leaktest", users, "--fail-above", "0", "--tz", "Asia/Kolkata");
    expect(strict.code).toBe(LEAK_EXIT);
    expect(strict.out).toMatch(/FAILED: \d+% of homes exposed, above the limit of 0%/);
    const loose = await cli("leaktest", users, "--fail-above", "100", "--tz", "Asia/Kolkata");
    expect(loose.code).toBe(0);
    expect(loose.out).toMatch(/Passed: \d+% of homes exposed, within the limit of 100%/);
    const json = await cli("leaktest", users, "--fail-above", "0", "--json", "--tz", "Asia/Kolkata");
    expect(json.code).toBe(LEAK_EXIT);
    expect(JSON.parse(json.out).failed).toBe(true);
  });

  it("rejects a bad limit, a missing original and a broken file", async () => {
    expect((await cli("leaktest", users, "--fail-above", "150")).code).toBe(2);
    expect((await cli("leaktest", users, "--fail-above", "lots")).code).toBe(2);
    const missing = await cli("leaktest", users, "--original", join(dir, "nope.csv"));
    expect(missing.code).toBe(2);
    expect(missing.err).toMatch(/Can't find the file/);
    const junk = join(dir, "junk.csv");
    writeFileSync(junk, "hello,world\n1,2\n");
    expect((await cli("leaktest", junk)).code).toBe(1);
  });

  it("is listed in the help", async () => {
    expect((await cli("--help")).out).toMatch(/whereleak leaktest <file> \[--original <file>\]/);
  });
});
