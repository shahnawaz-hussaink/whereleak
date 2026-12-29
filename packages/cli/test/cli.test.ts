import { parseString } from "@whereleak/engine";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../src/cli";

const FIX = join(import.meta.dirname, "..", "..", "sample", "fixtures");
const dir = mkdtempSync(join(tmpdir(), "whereleak-cli-"));

async function cli(...args: string[]) {
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => (out += s), err: (s) => (err += s) });
  return { code, out, err };
}

function copy(name: string): string {
  const to = join(dir, name);
  copyFileSync(join(FIX, name), to);
  return to;
}

describe("whereleak CLI", () => {
  it("prints help, and exits 2 with no command", async () => {
    expect((await cli("--help")).out).toMatch(/whereleak check <file>/);
    expect((await cli()).code).toBe(2);
    expect((await cli("--version")).out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("checks a file and phrases findings as guesses", async () => {
    const r = await cli("check", copy("sample-android-timeline-export.json"), "--tz", "Asia/Kolkata");
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Likely home \(high confidence\)/);
    expect(r.out).toMatch(/You probably live within about \d+ m/);
    expect(r.out).toMatch(/labels 2 places as HOME, WORK/);
    expect(r.out).toMatch(/guesses from patterns, not facts/);
    expect(r.out.toLowerCase()).not.toContain("anonym");
  });

  it("gives machine-readable output with --json", async () => {
    const r = await cli("check", copy("sample-takeout-records.json"), "--tz", "Asia/Kolkata", "--json");
    const j = JSON.parse(r.out);
    expect(j.format).toBe("google-records");
    expect(j.reports).toHaveLength(1);
    expect(j.reports[0].home.confidence).toBeDefined();
  });

  it("summarises a company CSV with many people", async () => {
    const r = await cli("check", copy("sample-company-20-users.csv"));
    expect(r.out).toMatch(/20 people in this file/);
    expect(r.out).toMatch(/Likely home found for \d+ \(\d+%\)/);
  });

  it("writes a safer copy in the same format and reports what's left", async () => {
    const src = copy("sample-iphone-location-history.json");
    const r = await cli("clean", src, "--tz", "Asia/Kolkata", "--overnight");
    expect(r.code).toBe(0);
    const out = src.replace(/\.json$/, ".safer.json");
    expect(existsSync(out)).toBe(true);
    const cleaned = parseString(readFileSync(out, "utf8"), { timeZone: "Asia/Kolkata" });
    expect(cleaned.format).toBe("google-ios");
    expect(cleaned.labels).toEqual([]);
    expect(r.out).toMatch(/What a stranger could still work out/);
    expect(r.out).toMatch(/safer, not anonymous/);
    expect(r.out).toMatch(/Usefulness kept: \d+% of points/);
  });

  it("accepts extra places and cleaning options", async () => {
    const src = copy("sample-track.gpx");
    const out = join(dir, "custom.gpx");
    const r = await cli("clean", src, "-o", out, "--no-auto", "--place", "17.3616,78.4747,800", "--blur", "15", "--precision", "3", "--thin", "60");
    expect(r.code).toBe(0);
    expect(readFileSync(out, "utf8")).toMatch(/<trkpt lat="\d+\.\d{3}" lon="\d+\.\d{3}">/);
  });

  it("refuses to overwrite the original", async () => {
    const src = copy("sample-one-user.csv");
    const r = await cli("clean", src, "-o", src);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/can't overwrite the original/);
  });

  it("explains bad input without a stack trace", async () => {
    const junk = join(dir, "notes.txt");
    writeFileSync(junk, "just some notes\n");
    const bad = await cli("check", junk);
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/Could not recognise this file's format/);
    expect((await cli("check", join(dir, "missing.json"))).code).toBe(2);
    expect((await cli("check", copy("sample-one-user.csv"), "--tz", "Mars/Olympus")).err).toMatch(/Unknown time zone/);
    expect((await cli("clean", copy("sample-one-user.csv"), "--place", "north")).err).toMatch(/--place needs/);
    expect((await cli("clean", copy("sample-one-user.csv"), "--radius", "5")).err).toMatch(/--radius must be/);
    expect((await cli("frobnicate", "x")).err).toMatch(/Unknown command/);
  });
});
