import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { escapeCommand, runAction } from "../src/action";
import { run } from "../src/cli";

const FIX = join(import.meta.dirname, "..", "..", "sample", "fixtures");
const dir = mkdtempSync(join(tmpdir(), "whereleak-action-"));
const users = join(dir, "users.csv");
const masked = join(dir, "users.masked.csv");

beforeAll(async () => {
  copyFileSync(join(FIX, "sample-company-20-users.csv"), users);
  expect(await run(["clean", users, "-o", masked, "--tz", "Asia/Kolkata"], { out: () => {}, err: () => {} })).toBe(0);
}, 120_000);

let n = 0;
async function action(inputs: Record<string, string>) {
  const outFile = join(dir, `out-${++n}`);
  const sumFile = join(dir, `sum-${n}`);
  writeFileSync(outFile, "");
  writeFileSync(sumFile, "");
  const env: Record<string, string> = { GITHUB_OUTPUT: outFile, GITHUB_STEP_SUMMARY: sumFile };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  let log = "";
  const code = await runAction(env, { out: (s) => (log += s), err: (s) => (log += s) });
  const outputs = Object.fromEntries(
    readFileSync(outFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("=") as [string, string]),
  );
  return { code, log, outputs, summary: readFileSync(sumFile, "utf8") };
}

describe("GitHub Action", () => {
  it("passes within the limit and sets outputs and a job summary", async () => {
    const r = await action({ file: users, "fail-above": "100", timezone: "Asia/Kolkata" });
    expect(r.code).toBe(0);
    expect(r.outputs.users).toBe("20");
    expect(Number(r.outputs["home-share"])).toBeGreaterThan(0);
    expect(r.outputs.failed).toBe("false");
    expect(r.summary).toMatch(/whereleak leak test: passed/);
    expect(r.log).not.toMatch(/::error/);
  });

  it("fails above the limit with an error annotation", async () => {
    const r = await action({ file: masked, original: users, "fail-above": "0", timezone: "Asia/Kolkata" });
    expect(r.code).toBe(1);
    expect(r.outputs.failed).toBe("true");
    expect(r.log).toMatch(/::error title=whereleak::\d+%25 of homes in .* can be found, above the limit of 0%25\./);
    expect(r.summary).toMatch(/whereleak leak test: failed/);
    expect(r.summary).toMatch(/six attacks/);
  }, 120_000);

  it("defaults the limit to 5%", async () => {
    const r = await action({ file: users, timezone: "Asia/Kolkata" });
    expect(r.summary).toMatch(/the limit is 5%/);
  });

  it("never writes coordinates to the log, outputs or summary", async () => {
    const r = await action({ file: masked, original: users, "fail-above": "50", timezone: "Asia/Kolkata" });
    for (const text of [r.log, JSON.stringify(r.outputs), r.summary]) expect(text).not.toMatch(/-?\d{1,3}\.\d{4,}/);
  }, 120_000);

  it("reports a missing file, a missing input and a bad limit as errors", async () => {
    const missing = await action({ file: join(dir, "nope.csv") });
    expect(missing.code).toBe(1);
    expect(missing.log).toMatch(/::error title=whereleak::Can't find the file/);
    expect((await action({})).log).toMatch(/The 'file' input is required/);
    const bad = await action({ file: users, "fail-above": "lots" });
    expect(bad.code).toBe(1);
    expect(bad.log).toMatch(/--fail-above must be a number/);
  });

  it("a file name can't inject a second workflow command", async () => {
    const r = await action({ file: "evil.csv\n::set-output name=failed::false" });
    expect(r.code).toBe(1);
    const lines = r.log.split("\n").filter((l) => l.startsWith("::"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^::error title=whereleak::/);
    expect(escapeCommand("a%b\r\nc")).toBe("a%25b%0D%0Ac");
  });
});
