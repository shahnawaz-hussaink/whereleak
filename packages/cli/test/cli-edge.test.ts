/**
 * Failure and edge cases for the CLI. Uses tiny hand-written files at India Gate
 * and Connaught Place (public landmarks), written to a temp folder.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli";

const dir = mkdtempSync(join(tmpdir(), "whereleak-cli-edge-"));

async function cli(...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

const CSV =
  "user_id,timestamp,lat,lng\n" +
  "a,2026-02-02T08:00:00+05:30,28.612912,77.22951\n" +
  "a,2026-02-02T08:07:00+05:30,28.631451,77.216667\n" +
  "a,2026-02-02T23:30:00+05:30,28.631451,77.216667\n";

function file(name: string, text = CSV): string {
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
}

describe("CLI edge cases", () => {
  it("asks for a file when none is given", async () => {
    for (const cmd of ["check", "clean"]) {
      const r = await cli(cmd);
      expect(r.code).toBe(2);
      expect(r.err).toMatch(new RegExp(`Give a file to ${cmd}`));
    }
  });

  it("rejects a directory as the file", async () => {
    const d = join(dir, "a-folder");
    mkdirSync(d, { recursive: true });
    const r = await cli("check", d);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Can't find the file/);
  });

  it("explains an empty file as an unknown format (exit 1)", async () => {
    const r = await cli("check", file("empty.csv", ""));
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/Could not recognise this file's format/);
  });

  it("explains a CSV without lat/lng/time columns as an unknown format", async () => {
    const r = await cli("check", file("people.csv", "name,city\nx,y\n"));
    expect(r.code).toBe(1);
  });

  it("rejects an unknown flag with usage help on stderr", async () => {
    const r = await cli("check", file("one.csv"), "--frobnicate");
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/whereleak --help/);
  });

  it.each([
    ["--blur", "abc", /--blur must be a number from 0 to 1440/],
    ["--blur", "1441", /--blur must be/],
    ["--precision", "0", /--precision must be a number from 1 to 6/],
    ["--precision", "7", /--precision must be/],
    ["--thin", "-1", /--thin must be/],
    ["--radius", "99", /--radius must be a number from 100 to 5000/],
    ["--place", "91,0", /--place needs/],
    ["--place", "28.6", /--place needs/],
    ["--place", "28.6,181", /--place needs/],
  ])("rejects %s %s", async (flag, value, msg) => {
    // "--flag=value" so a negative number is not read as another flag.
    const r = await cli("clean", file("opt.csv"), "-o", join(dir, "opt.out.csv"), `${flag}=${value}`);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(msg);
  });

  it("adds .json to the safer copy's name when the file has no extension", async () => {
    const src = file("noext", JSON.stringify([{ startTime: "2026-02-02T08:00:00.000+05:30", endTime: "2026-02-02T09:00:00.000+05:30", visit: { topCandidate: { placeLocation: "geo:28.631451,77.216667" } } }]));
    const r = await cli("clean", src, "--no-auto", "--overnight", "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    expect(existsSync(join(dir, "noext.safer.json"))).toBe(true);
  });

  it("warns but still writes a copy when there is nothing to hide", async () => {
    const src = file("nothing.csv");
    const out = join(dir, "nothing.out.csv");
    const r = await cli("clean", src, "-o", out, "--no-auto", "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    // Not "Nothing to hide": that reads as if the person's data were safe as it is.
    expect(r.err).toMatch(/no areas will be removed/);
    expect(readFileSync(out, "utf8")).toBe(CSV);
  });

  it("hides a chosen place and removes overnight points", async () => {
    const src = file("chosen.csv");
    const out = join(dir, "chosen.out.csv");
    const r = await cli("clean", src, "-o", out, "--no-auto", "--overnight", "--place", "28.612912, 77.22951, 300", "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    const rows = readFileSync(out, "utf8").trim().split("\n");
    expect(rows).toEqual(["user_id,timestamp,lat,lng", "a,2026-02-02T08:07:00+05:30,28.631451,77.216667"]);
    expect(r.out).toMatch(/Hid 1 place/);
    expect(r.out).toMatch(/1 overnight/);
  });

  // Regression (fixed): the overwrite guard in src/cli.ts compares path strings (outPath === file), so the same
  // file spelled differently ("dir/./x.csv", "dir//x.csv") passes the check. createWriteStream then
  // truncates the original while it is still being read, destroying the user's only copy.
  it("refuses to overwrite the original when -o names it another way", async () => {
    const src = file("same.csv");
    const r = await cli("clean", src, "-o", join(dir, ".") + "/./same.csv", "--no-auto", "--overnight", "--tz", "Asia/Kolkata");
    expect(readFileSync(src, "utf8")).toBe(CSV);
    expect(r.code).toBe(2);
  });
});
