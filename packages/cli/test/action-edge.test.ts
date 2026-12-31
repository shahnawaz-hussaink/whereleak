/**
 * Edge and failure cases for the GitHub Action wrapper.
 */
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { runAction } from "../src/action";
import { run } from "../src/cli";

const FIX = join(import.meta.dirname, "..", "..", "sample", "fixtures");
const dir = mkdtempSync(join(tmpdir(), "whereleak-action-edge-"));
const users = join(dir, "users.csv");
const masked = join(dir, "users.masked.csv");

beforeAll(async () => {
  copyFileSync(join(FIX, "sample-company-20-users.csv"), users);
  expect(await run(["clean", users, "-o", masked, "--tz", "Asia/Kolkata"], { out: () => {}, err: () => {} })).toBe(0);
}, 120_000);

let n = 0;
/** Runs the action. `files: false` leaves GITHUB_OUTPUT and GITHUB_STEP_SUMMARY unset. */
async function action(inputs: Record<string, string>, opts: { files?: boolean; env?: Record<string, string> } = {}) {
  const env: Record<string, string> = { ...opts.env };
  let outFile: string | undefined;
  let sumFile: string | undefined;
  if (opts.files !== false) {
    outFile = join(dir, `out-${++n}`);
    sumFile = join(dir, `sum-${n}`);
    writeFileSync(outFile, "");
    writeFileSync(sumFile, "");
    env.GITHUB_OUTPUT = outFile;
    env.GITHUB_STEP_SUMMARY = sumFile;
  }
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  let log = "";
  const code = await runAction(env, { out: (s) => (log += s), err: (s) => (log += s) });
  const outputs = outFile
    ? Object.fromEntries(
        readFileSync(outFile, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => l.split("=") as [string, string]),
      )
    : {};
  return { code, log, outputs, summary: sumFile ? readFileSync(sumFile, "utf8") : "" };
}

const errors = (log: string) => log.split("\n").filter((l) => l.startsWith("::error"));

describe("GitHub Action inputs", () => {
  it("trims whitespace around every input", async () => {
    const r = await action({ file: `  ${users}\t`, "fail-above": " 100 ", timezone: "  Asia/Kolkata \n" });
    expect(r.code).toBe(0);
    expect(r.outputs.users).toBe("20");
    expect(r.summary).toMatch(/the limit is 100%/);
    expect(errors(r.log)).toHaveLength(0);
  });

  it("trims whitespace around the original input (compare mode)", async () => {
    const r = await action({ file: masked, original: `\n ${users} `, "fail-above": "100", timezone: "Asia/Kolkata" });
    expect(r.code).toBe(0);
    expect(r.summary).toMatch(/six attacks/);
  }, 120_000);

  it("a whitespace-only file input counts as missing", async () => {
    const r = await action({ file: "   \n" });
    expect(r.code).toBe(1);
    expect(r.log).toMatch(/The 'file' input is required/);
  });

  it("a whitespace-only original or timezone falls back to the default", async () => {
    const r = await action({ file: users, original: "  ", timezone: " ", "fail-above": "100" });
    expect(r.code).toBe(0);
    expect(r.summary).toMatch(/Add `original`/);
  });

  it("an invalid timezone is one error annotation and exit code 1", async () => {
    const r = await action({ file: users, timezone: "Mars/Base" });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
    expect(r.log).toMatch(/::error title=whereleak::Unknown time zone "Mars\/Base"/);
    expect(r.outputs).toEqual({});
    expect(r.summary).toBe("");
  });

  it("an original that points to a missing file is one error annotation and exit code 1", async () => {
    const r = await action({ file: users, original: join(dir, "missing-original.csv"), timezone: "Asia/Kolkata" });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
    expect(r.log).toMatch(/::error title=whereleak::Can't find the file .*missing-original\.csv/);
    expect(r.outputs).toEqual({});
  });

  it("an original that points to a directory is an error", async () => {
    const r = await action({ file: users, original: dir, timezone: "Asia/Kolkata" });
    expect(r.code).toBe(1);
    expect(r.log).toMatch(/Can't find the file/);
  });

  it("refuses limits outside 0 to 100", async () => {
    for (const v of ["101", "NaN", "5%", "1e9"]) {
      const r = await action({ file: users, "fail-above": v, timezone: "Asia/Kolkata" });
      expect(r.code, v).toBe(1);
      expect(r.log, v).toMatch(/--fail-above must be a number from 0 to 100/);
    }
  });

  it("a negative limit is refused with one error annotation", async () => {
    const r = await action({ file: users, "fail-above": "-1", timezone: "Asia/Kolkata" });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
    expect(r.log).toMatch(/fail-above/);
  });

  it("a relative file or original path that starts with '-' is read as a file, not as an option", async () => {
    copyFileSync(users, join(dir, "-users.csv"));
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      const asFile = await action({ file: "-users.csv", "fail-above": "100", timezone: "Asia/Kolkata" });
      expect(asFile.log).not.toMatch(/Unknown option/);
      expect(asFile.code).toBe(0);
      expect(asFile.outputs.users).toBe("20");
      const asOriginal = await action({ file: "users.csv", original: "-users.csv", "fail-above": "100", timezone: "Asia/Kolkata" });
      expect(asOriginal.log).not.toMatch(/ambiguous/);
      expect(asOriginal.code).toBe(0);
    } finally {
      process.chdir(cwd);
    }
  }, 120_000);

  it("limits of exactly 0 and 100 are accepted", async () => {
    expect((await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" })).code).toBe(0);
    const zero = await action({ file: users, "fail-above": "0", timezone: "Asia/Kolkata" });
    expect(zero.outputs.failed).toBe(zero.code === 1 ? "true" : "false");
  });

  it("a file that isn't location data is an error annotation, not a crash", async () => {
    const junk = join(dir, "junk.csv");
    writeFileSync(junk, "hello,world\n1,2\n");
    const r = await action({ file: junk, timezone: "UTC" });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
  });

  it("a file name with '%' and newlines is escaped in the error annotation", async () => {
    const r = await action({ file: join(dir, "100%\r\nfake.csv") });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
    expect(r.log).toMatch(/100%25%0D%0Afake\.csv/);
  });
});

describe("GitHub Action without GitHub's files", () => {
  it("works when GITHUB_OUTPUT and GITHUB_STEP_SUMMARY are unset", async () => {
    const r = await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" }, { files: false });
    expect(r.code).toBe(0);
    expect(r.log).toMatch(/^whereleak: 20 users; homes exposed \d+%, workplaces \d+%; limit 100%\.\n$/);
  });

  it("still fails above the limit when GITHUB_OUTPUT is unset", async () => {
    // The uncleaned file, so homes are always exposed: a cleaned copy is random and sometimes exposes 0%.
    const r = await action({ file: users, "fail-above": "0", timezone: "Asia/Kolkata" }, { files: false });
    expect(r.code).toBe(1);
    expect(errors(r.log)).toHaveLength(1);
  }, 120_000);

  it("writes the summary when only GITHUB_OUTPUT is unset", async () => {
    const sum = join(dir, "only-summary.md");
    writeFileSync(sum, "");
    const r = await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" }, { files: false, env: { GITHUB_STEP_SUMMARY: sum } });
    expect(r.code).toBe(0);
    expect(readFileSync(sum, "utf8")).toMatch(/whereleak leak test: passed/);
  });

  it("treats an empty GITHUB_OUTPUT as unset (no throw, exit 0)", async () => {
    const r = await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" }, { files: false, env: { GITHUB_OUTPUT: "", GITHUB_STEP_SUMMARY: "" } });
    expect(r.code).toBe(0);
    expect(errors(r.log)).toHaveLength(0);
  });

  it("a GITHUB_OUTPUT in a missing folder makes runAction reject (action-main turns it into an annotation)", async () => {
    const bad = join(dir, "no-such-dir", "out");
    await expect(
      runAction({ INPUT_FILE: users, "INPUT_FAIL-ABOVE": "100", INPUT_TIMEZONE: "Asia/Kolkata", GITHUB_OUTPUT: bad }, { out: () => {}, err: () => {} }),
    ).rejects.toThrow();
    expect(existsSync(bad)).toBe(false);
  });

  it("appends to an existing GITHUB_OUTPUT instead of replacing it", async () => {
    const out = join(dir, "existing-output");
    writeFileSync(out, "earlier=1\n");
    const r = await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" }, { files: false, env: { GITHUB_OUTPUT: out } });
    expect(r.code).toBe(0);
    const text = readFileSync(out, "utf8");
    expect(text.startsWith("earlier=1\n")).toBe(true);
    expect(text).toMatch(/\nusers=20\n/);
  });
});
