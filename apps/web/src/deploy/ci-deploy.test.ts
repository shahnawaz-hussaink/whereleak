/**
 * The deploy job in .github/workflows/ci.yml: when it may run, what it may
 * see, and what its shell does when Wrangler fails. The deploy step's own
 * script is run under the shell GitHub would use for it, with a fake `npx`
 * standing in for Wrangler, so nothing is deployed.
 */
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

// js-yaml isn't a direct dependency; reach it through @lhci/cli (a devDependency) -> @lhci/utils.
const fromCli = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
const yaml = createRequire(fromCli.resolve("@lhci/utils/package.json"))("js-yaml") as { load(s: string): unknown };

interface Step {
  name?: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  shell?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string[];
  if?: string;
  permissions?: unknown;
  concurrency?: { group: string; "cancel-in-progress": boolean };
  env?: Record<string, string>;
  defaults?: { run?: { shell?: string } };
  steps: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
  defaults?: { run?: { shell?: string } };
  jobs: Record<string, Job>;
}

const file = fileURLToPath(new URL("../../../../.github/workflows/ci.yml", import.meta.url));
const wf = yaml.load(readFileSync(file, "utf8")) as Workflow;
const deploy = wf.jobs.deploy!;
const deployStep = deploy.steps.find((s) => s.id === "deploy")!;

/** The shell GitHub runs a `run` step with on Linux: https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#defaultsrunshell */
function githubShell(step: Step, job: Job): string[] {
  const shell = step.shell ?? job.defaults?.run?.shell ?? wf.defaults?.run?.shell;
  if (shell === undefined) return ["bash", "-e"];
  if (shell === "bash") return ["bash", "--noprofile", "--norc", "-eo", "pipefail"];
  throw new Error(`untested shell ${shell}`);
}

const work = mkdtempSync(join(tmpdir(), "whereleak-ci-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));
let n = 0;

/** Run the deploy step's script as GitHub would, with `npx` replaced by a script that prints `out` and exits `code`. */
function runDeployStep(out: string, code: number, env: Record<string, string> = {}): Promise<{ code: number; output: string; log: string }> {
  return runStep(deployStep, "npx", out, code, env);
}

/** Run a step's script under GitHub's shell, with a fake `fake` command printing `out` and exiting `code`. */
function runStep(step: Step, fake: string, out: string, code: number, env: Record<string, string> = {}): Promise<{ code: number; output: string; log: string }> {
  const dir = join(work, `run-${n++}`);
  rmSync(dir, { recursive: true, force: true });
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, fake), `#!/bin/sh\nprintf '%s\\n' ${JSON.stringify(out)}\nexit ${code}\n`);
  chmodSync(join(bin, fake), 0o755);
  writeFileSync(join(dir, "step.sh"), step.run!);
  writeFileSync(join(dir, "out"), "");
  const [cmd, ...flags] = githubShell(step, deploy);
  return new Promise((ok) => {
    execFile(cmd!, [...flags, join(dir, "step.sh")], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: join(dir, "out"), SITE_URL: "", ...env } }, (err, stdout) => {
      ok({ code: err ? Number((err as { code?: number }).code ?? 1) : 0, output: readFileSync(join(dir, "out"), "utf8"), log: stdout });
    });
  });
}

describe("ci.yml deploy job", () => {
  it("runs only for a push to main, after every other job", () => {
    expect(Object.keys(wf.on).sort()).toEqual(["pull_request", "push"]);
    expect(deploy.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/main'");
    expect([...deploy.needs!].sort()).toEqual(Object.keys(wf.jobs).filter((j) => j !== "deploy").sort());
    for (const j of deploy.needs!) expect(wf.jobs[j], j).toBeDefined();
  });

  it("never runs two deploys at once and never cancels one half way", () => {
    expect(deploy.concurrency).toEqual({ group: "deploy-production", "cancel-in-progress": false });
  });

  it("keeps the workflow's read-only token", () => {
    expect(wf.permissions).toEqual({ contents: "read" });
    expect(deploy.permissions).toBeUndefined();
  });

  it("knows whether both Cloudflare secrets exist, without exposing them", () => {
    expect(deploy.env).toEqual({ HAS_CLOUDFLARE: "${{ secrets.CLOUDFLARE_API_TOKEN != '' && secrets.CLOUDFLARE_ACCOUNT_ID != '' }}" });
  });

  it("does only the skip notice without the secrets, and everything else only with them", () => {
    const [first, ...rest] = deploy.steps;
    expect(first!.if).toBe("env.HAS_CLOUDFLARE != 'true'");
    expect(first!.run).toMatch(/^echo "::notice /);
    expect(first!.run).not.toMatch(/secrets\.|\$\{\{|\$\{?CLOUDFLARE_/);
    for (const s of rest) expect(s.if, s.name ?? s.uses ?? s.run).toMatch(/^env\.HAS_CLOUDFLARE == 'true'( && .+)?$/);
  });

  it("gives the secrets only to the Wrangler step, as environment variables, and no script prints them", () => {
    for (const s of deploy.steps) {
      const text = JSON.stringify(s);
      if (s !== deployStep) expect(text, s.name ?? s.uses ?? s.run).not.toContain("secrets.");
      expect(s.run ?? "", s.name).not.toContain("secrets.");
      // Naming the secrets in a notice is fine; expanding them, tracing or dumping the environment isn't.
      expect(s.run ?? "", s.name).not.toMatch(/\$\{?CLOUDFLARE_|set -[a-z]*x|\bprintenv\b|^\s*env\s*$|\bexport -p\b/m);
    }
    expect(deployStep.env).toMatchObject({
      CLOUDFLARE_API_TOKEN: "${{ secrets.CLOUDFLARE_API_TOKEN }}",
      CLOUDFLARE_ACCOUNT_ID: "${{ secrets.CLOUDFLARE_ACCOUNT_ID }}",
      WRANGLER_SEND_METRICS: "false",
    });
  });

  it("builds with only the public VITE_ variables (anything VITE_ ends up in the site)", () => {
    const b = deploy.steps.find((s) => s.name === "Build the site")!;
    expect(b.env).toEqual({ VITE_CONTACT_EMAIL: "${{ vars.VITE_CONTACT_EMAIL }}", VITE_TILES_URL: "${{ vars.VITE_TILES_URL }}" });
  });

  it("pins Wrangler to an exact version", () => {
    expect(deployStep.run).toMatch(/npx --yes wrangler@\d+\.\d+\.\d+ deploy/);
  });

  it("checks the live headers only when there is an address, using the deploy step's output", () => {
    const c = deploy.steps.at(-1)!;
    expect(c.if).toBe("env.HAS_CLOUDFLARE == 'true' && steps.deploy.outputs.url != ''");
    // Through env, not pasted into the script, so the address can't become shell code.
    expect(c.env).toEqual({ URL: "${{ steps.deploy.outputs.url }}" });
    expect(c.run).toBe('node apps/web/scripts/check-headers.mjs "$URL"');
  });

  describe("the build step's script", () => {
    const build = () => deploy.steps.find((s) => s.name === "Build the site")!;

    // Map files are left out of the upload (.assetsignore), so a path on the site would deploy a broken street map.
    for (const tiles of ["/tiles/hyderabad.pmtiles", "/x"]) {
      it(`refuses a map address that is a path on this site (${tiles})`, async () => {
        const r = await runStep(build(), "pnpm", "built", 0, { VITE_TILES_URL: tiles });
        expect(r.code).not.toBe(0);
        expect(r.log).toContain("::error title=VITE_TILES_URL::");
        expect(r.log).not.toContain("built");
      });
    }

    for (const tiles of ["", "https://tiles.example.org/india.pmtiles"]) {
      it(`builds with ${tiles ? "an https map address" : "no map address"}`, async () => {
        const r = await runStep(build(), "pnpm", "built", 0, { VITE_TILES_URL: tiles });
        expect(r.code).toBe(0);
        expect(r.log).toContain("built");
      });
    }

    it("fails when the build fails", async () => {
      const r = await runStep(build(), "pnpm", "error", 1, { VITE_TILES_URL: "" });
      expect(r.code).not.toBe(0);
    });
  });

  describe("the deploy step's script, under GitHub's shell", () => {
    it("outputs the workers.dev address Wrangler prints", async () => {
      const r = await runDeployStep("Uploaded whereleak (3.1 sec)\nDeployed whereleak triggers (0.5 sec)\n  https://whereleak.someone.workers.dev\nCurrent Version ID: x", 0);
      expect(r.code).toBe(0);
      expect(r.output).toBe("url=https://whereleak.someone.workers.dev\n");
    });

    it("prefers SITE_URL when it is set", async () => {
      const r = await runDeployStep("  https://whereleak.someone.workers.dev", 0, { SITE_URL: "https://whereleak.example" });
      expect(r.code).toBe(0);
      expect(r.output).toBe("url=https://whereleak.example\n");
    });

    // `wrangler deploy 2>&1 | tee deploy.log` under GitHub's default `bash -e {0}` has no pipefail, so
    // without `set -o pipefail` (or `shell: bash`) the step takes tee's exit code and a failed deploy looks green.
    it("fails the step when Wrangler fails", async () => {
      const r = await runDeployStep("✘ [ERROR] Authentication error [code: 10000]", 1);
      expect(r.code).not.toBe(0);
      expect(r.output).toBe("");
    });

    // With SITE_URL set, a green step would point the header check at the old, still-live site, which passes.
    it("gives no address to check when Wrangler fails, even with SITE_URL set", async () => {
      const r = await runDeployStep("✘ [ERROR] Asset too large.", 1, { SITE_URL: "https://whereleak.example" });
      expect(r.code).not.toBe(0);
      expect(r.output).toBe("");
    });

    it("fails rather than skip the header check when Wrangler succeeds but prints no address and SITE_URL is unset", async () => {
      const r = await runDeployStep("Uploaded whereleak (3.1 sec)\nCurrent Version ID: x", 0);
      expect(r.code).not.toBe(0);
      expect(r.output).toBe("");
    });

    // Once the site has only its own domain ("workers_dev": false), Wrangler prints no workers.dev address.
    it("succeeds with SITE_URL when Wrangler prints only the custom domain", async () => {
      const r = await runDeployStep("Deployed whereleak triggers (0.5 sec)\n  whereleak.example (custom domain)\nCurrent Version ID: x", 0, { SITE_URL: "https://whereleak.example" });
      expect(r.code).toBe(0);
      expect(r.output).toBe("url=https://whereleak.example\n");
    });
  });
});
