/**
 * The GitHub Action: runs `whereleak leaktest` on the CI machine and fails
 * the step when too many users' homes can be found. Nothing is uploaded.
 * Reads inputs the way GitHub passes them (INPUT_<NAME> variables) and
 * writes outputs and a job summary to the files GitHub names.
 */
import { appendFileSync } from "node:fs";
import { LEAK_EXIT, run, type IO } from "./cli";
import type { LeakTestResult } from "@whereleak/engine";

type Env = Record<string, string | undefined>;

const input = (env: Env, name: string) => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();

/** Escape text for a workflow command (::error::), so a file name can't inject another command. */
export const escapeCommand = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

const pct = (x: number) => `${Math.round(x * 100)}%`;

function summary(file: string, original: string | null, limit: number, failed: boolean, r: LeakTestResult): string {
  const rows = [
    `| | Exposed | Share |`,
    `|---|---|---|`,
    `| Homes | ${r.home.exposed} of ${r.users} | **${pct(r.home.share)}** |`,
    `| Workplaces | ${r.work.exposed} of ${r.users} | ${pct(r.work.share)} |`,
  ];
  const how =
    r.mode === "compare"
      ? `A place counts as exposed when any of six attacks on \`${file}\` lands within ${r.foundM} m of where it is in \`${original}\`.`
      : `A place counts as exposed when it can be found with medium or high confidence. Add \`original\` to attack a masked file against the unmasked one.`;
  return [
    `### whereleak leak test: ${failed ? "failed" : "passed"}`,
    ``,
    `${pct(r.home.share)} of homes exposed; the limit is ${limit}%.`,
    ``,
    ...rows,
    ``,
    how,
    ``,
    `Measured on this runner; nothing was uploaded. Results show shares only, never coordinates. Not legal advice.`,
    ``,
  ].join("\n");
}

/** Returns the process exit code: 0 passed, 1 failed or errored. */
export async function runAction(env: Env, io: IO): Promise<number> {
  const file = input(env, "file");
  const original = input(env, "original");
  const limitText = input(env, "fail-above") || "5";
  const tz = input(env, "timezone") || "UTC";
  if (!file) {
    io.out("::error title=whereleak::The 'file' input is required.\n");
    return 1;
  }
  // "--opt=value" and "--" before the file: an input starting with "-" stays a value, never an option.
  const args = ["leaktest", "--json", `--fail-above=${limitText}`, `--tz=${tz}`];
  if (original) args.push(`--original=${original}`);
  args.push("--", file);
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s) });
  if (code !== 0 && code !== LEAK_EXIT) {
    io.out(`::error title=whereleak::${escapeCommand(err.trim() || "The leak test could not run.")}\n`);
    return 1;
  }
  const j = JSON.parse(out) as { failed: boolean; failAbove: number; result: LeakTestResult };
  const r = j.result;
  io.out(`whereleak: ${r.users} users; homes exposed ${pct(r.home.share)}, workplaces ${pct(r.work.share)}; limit ${j.failAbove}%.\n`);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(
      env.GITHUB_OUTPUT,
      [`users=${r.users}`, `home-share=${(r.home.share * 100).toFixed(1)}`, `work-share=${(r.work.share * 100).toFixed(1)}`, `failed=${j.failed}`, ""].join("\n"),
    );
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(file, original || null, j.failAbove, j.failed, r));
  if (j.failed) {
    io.out(`::error title=whereleak::${escapeCommand(`${pct(r.home.share)} of homes in ${file} can be found, above the limit of ${j.failAbove}%.`)}\n`);
    return 1;
  }
  return 0;
}
