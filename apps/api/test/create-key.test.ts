/**
 * scripts/create-key.ts, run the way the docs show it
 * (`pnpm --filter @whereleak/api key:create -- --email … --plan …`). pnpm 11
 * passes the "--" through to the script, which used to make parseArgs throw.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Store } from "../src/db";
import { hashKey } from "../src/keys";

const run = promisify(execFile);
const API = join(import.meta.dirname, "..");
const TSX = join(API, "..", "..", "node_modules", ".bin", "tsx");

describe("key:create script", () => {
  let dir = "";
  let env: NodeJS.ProcessEnv = {};
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "whereleak-create-key-"));
    env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("RAZORPAY_")));
    env.DATABASE_PATH = join(dir, "keys.db");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  for (const [name, args] of [
    ["with pnpm's passed-through --", ["--", "--email", "Ops@Example.com", "--plan", "check"]],
    ["without --", ["--email", "ops2@example.com", "--plan", "business", "--days", "7"]],
  ] as const) {
    it(`issues a working key ${name}`, async () => {
      const { stdout } = await run(TSX, ["scripts/create-key.ts", ...args], { cwd: API, env });
      const key = /API key \(shown once\): (wl_[\w-]+)/.exec(stdout)?.[1];
      expect(key).toBeDefined();
      const store = new Store(env.DATABASE_PATH!);
      try {
        expect(store.dump()).toContain(hashKey(key!));
        expect(store.dump()).not.toContain(key!);
      } finally {
        store.close();
      }
    }, 60_000);
  }

  it("refuses a missing plan with usage text and exit code 2", async () => {
    const err = await run(TSX, ["scripts/create-key.ts", "--", "--email", "ops@example.com"], { cwd: API, env }).catch((e: { code?: number; stderr?: string }) => e);
    expect((err as { code?: number }).code).toBe(2);
    expect((err as { stderr?: string }).stderr).toContain("Usage: key:create");
  }, 60_000);
});
