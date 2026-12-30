/**
 * The sample audit report for outreach (scripts/sample-report.ts): fixed seed
 * so it is the same on every run, made from invented data and labelled so,
 * compare mode, no coordinates or user ids, no "anonymous"/"compliant" claims,
 * a working CLI, and a checked-in copy that is not stale.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { ATTACK_IDS, CLOSE_M, FOUND_M, en } from "@whereleak/engine";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sampleReport } from "../scripts/sample-report";
import { FIX } from "./helpers";

const run = promisify(execFile);
const API = join(import.meta.dirname, "..");
const ROOT = join(API, "..", "..");
const TSX = join(ROOT, "node_modules", ".bin", "tsx");
const CHECKED_IN = join(ROOT, "docs", "launch", "sample-report.html");
const NOW = Date.UTC(2027, 4, 13, 9, 30, 12, 345);
const NOTE_START = '<p class="note"><strong>Sample report, made from invented data.</strong>';
/** "Report sample · 2027-05-13 09:30 UTC · " — the only part that depends on `now`. */
const STAMP = /(<p>Report sample · )\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC( · )/g;
const normalise = (html: string) => html.replace(STAMP, "$1<time>$2");
const count = (s: string, sub: string) => s.split(sub).length - 1;

const csv = readFileSync(join(FIX, "sample-company-20-users.csv"), "utf8");
const rows = csv.trim().split("\n").slice(1).map((l) => l.split(","));

let html = "";
beforeAll(() => {
  html = sampleReport(NOW);
});

describe("sampleReport: determinism and seeds", () => {
  it("gives byte-identical HTML for the same seed and the same now", () => {
    expect(sampleReport(NOW)).toBe(html);
    expect(sampleReport(NOW, 20_270_513)).toBe(html);
  });

  it("changes only the timestamp when now changes", () => {
    const other = sampleReport(Date.UTC(1999, 11, 31, 23, 59, 59, 999));
    expect(other).not.toBe(html);
    expect(other).toContain("<p>Report sample · 1999-12-31 23:59 UTC · 20 users · ");
    expect(html).toContain("<p>Report sample · 2027-05-13 09:30 UTC · 20 users · ");
    expect(normalise(other)).toBe(normalise(html));
  });

  it("prints now=0 as the epoch, not a missing date", () => {
    expect(sampleReport(0)).toContain("<p>Report sample · 1970-01-01 00:00 UTC · ");
  });

  // Checked beforehand: seed 0 gives Homes 7 of 20, the default seed Homes 2 of 20.
  it("can give a different result with a different seed", () => {
    const zero = sampleReport(NOW, 0);
    expect(normalise(zero)).not.toBe(normalise(html));
    expect(zero).toMatch(/<tr><td>Homes<\/td><td>\d+ of 20<\/td>/);
  });

  it("accepts seed 0, negative and non-finite seeds and still makes a full report", () => {
    for (const seed of [0, -1, -20_270_513, Number.NaN, Number.POSITIVE_INFINITY]) {
      const h = sampleReport(NOW, seed);
      expect(h, `seed ${seed}`).toContain(" · 20 users · masked data attacked against the original</p>");
      expect(count(h, "<h1>Location leak test</h1>\n" + NOTE_START), `seed ${seed}`).toBe(1);
      expect(h, `seed ${seed}`).not.toMatch(/NaN|undefined|Infinity/);
    }
  });

  it("treats seeds as unsigned 32-bit integers (0, 2^32, NaN and 1.5 -> 1 alias)", () => {
    // seededRandom does `seed >>> 0`; documented here so nobody expects 2^32 or 1.5 to be new seeds.
    expect(sampleReport(NOW, 2 ** 32)).toBe(sampleReport(NOW, 0));
    expect(sampleReport(NOW, 1.5)).toBe(sampleReport(NOW, 1));
  });
});

describe("sampleReport: content", () => {
  it("is a complete HTML page", () => {
    expect(html.startsWith("<!doctype html>\n")).toBe(true);
    expect(html.endsWith("</body></html>\n")).toBe(true);
    expect(html).toContain("<title>whereleak leak test sample</title>");
  });

  it("has the invented-data note exactly once, right after the only h1", () => {
    expect(count(html, "<h1")).toBe(1);
    expect(count(html, "<h1>Location leak test</h1>")).toBe(1);
    expect(count(html, "Sample report, made from invented data")).toBe(1);
    expect(count(html, "invented")).toBe(2); // "invented data" and "invented people", both in the note
    const h1 = html.indexOf("<h1>Location leak test</h1>");
    expect(html.slice(h1)).toMatch(/^<h1>Location leak test<\/h1>\n<p class="note"><strong>Sample report, made from invented data\.<\/strong>[^<]*<\/p>\n<p>Report sample · /);
    expect(html).toContain("The 20 users are invented people whose places are public landmarks, not real customers.");
  });

  it("is compare mode with 20 users", () => {
    expect(html).toContain(" · 20 users · masked data attacked against the original</p>");
    expect(html).not.toContain("one dataset");
    expect(html).toContain(`<th>Narrowed to ${CLOSE_M} m</th>`);
    expect(html).toContain("Six attacks then tried to find them again in the masked data.");
  });

  it("has Homes and Workplaces rows out of 20, with a close column", () => {
    for (const label of ["Homes", "Workplaces"]) {
      const m = html.match(new RegExp(`<tr><td>${label}</td><td>(\\d+) of 20</td><td><strong>(\\d+)%</strong></td><td>(\\d+)</td></tr>`));
      expect(m, label).not.toBeNull();
      const [exposed, share, close] = [Number(m![1]), Number(m![2]), Number(m![3])];
      expect(exposed).toBeLessThanOrEqual(20);
      expect(share).toBe(Math.round((exposed / 20) * 100));
      expect(close).toBeLessThanOrEqual(20);
    }
  });

  it("lists all six attacks, each once, with a count out of at most 20", () => {
    expect(ATTACK_IDS).toHaveLength(6);
    expect(html).toContain(`<h2>Homes found by each attack</h2>`);
    expect(html).toContain(`<th>Homes within ${FOUND_M} m</th>`);
    const table = html.slice(html.indexOf("<h2>Homes found by each attack</h2>"), html.indexOf("<h2>Method</h2>"));
    expect(count(table, "<tr><td>")).toBe(6);
    for (const id of ATTACK_IDS) {
      const name = en.attackName[id].replace(/'/g, "&#39;");
      expect(count(html, `<td>${name}</td>`), id).toBe(1);
      expect(table, id).toMatch(new RegExp(`<tr><td>${name}</td><td>(1?\\d|20)</td></tr>`));
    }
  });

  it("says no users were removed with the default seed (no removed-users line)", () => {
    expect(html).not.toContain("had no data left");
  });
});

describe("sampleReport: privacy and claims", () => {
  it("has no coordinate-like numbers", () => {
    expect(html.match(/\d{1,3}\.\d{4,}/g)).toBeNull();
    expect(html.match(/\d\.\d{3,}/g)).toBeNull(); // not even 3-decimal (110 m) values
    expect(html.match(/\d{8,}/g)).toBeNull(); // nor E7 integers
  });

  it("contains none of the fixture's coordinates, in full or shortened, nor its user ids", () => {
    expect(rows.length).toBeGreaterThan(20_000);
    const step = Math.floor(rows.length / 400);
    const sample = rows.filter((_, i) => i % step === 0);
    const needles = new Set<string>();
    for (const [, , lat, lng] of sample) {
      for (const c of [lat!, lng!]) {
        needles.add(c);
        needles.add(Number(c).toFixed(4));
        needles.add(Number(c).toFixed(3));
        needles.add(String(Math.round(Number(c) * 1e7)));
      }
    }
    expect(needles.size).toBeGreaterThan(400);
    for (const n of needles) expect(html, n).not.toContain(n);
    const ids = new Set(rows.map((r) => r[0]!));
    expect(ids.size).toBe(20);
    for (const id of ids) expect(html, id).not.toContain(id);
    expect(html).not.toContain("sample-company-20-users");
  });

  it("never claims the data is anonymous or compliant", () => {
    expect(html).not.toMatch(/anonym/i);
    expect(html).not.toMatch(/\bcompliant\b/i);
    expect(html).not.toMatch(/\b(?:is|are|now|fully|safe|guaranteed)\s+(?:anonymous|anonymi[sz]ed|compliant|private|safe)\b/i);
    // The only mention of compliance is the disclaimer that it is not certified.
    expect(html.match(/complian/gi)).toHaveLength(1);
    expect(html).toContain("doesn't certify compliance with the DPDP Act or any other law");
    expect(html).toContain("a low number is good news, not a guarantee");
  });
});

describe("sampleReport: a masked copy that drops a user entirely", () => {
  afterAll(() => {
    vi.doUnmock("@whereleak/engine");
    vi.resetModules();
  });

  it("counts the removed user, keeps 20 users and still has one note after the h1", async () => {
    const gone = rows[0]![0]!;
    vi.resetModules();
    vi.doMock("@whereleak/engine", async (importOriginal) => {
      const engine = await importOriginal<typeof import("@whereleak/engine")>();
      return {
        ...engine,
        cleanString: (...args: Parameters<typeof engine.cleanString>) => {
          const r = engine.cleanString(...args);
          const kept = r.output.split("\n").filter((l) => !l.startsWith(gone + ","));
          return { ...r, output: kept.join("\n") };
        },
      };
    });
    const mod = await import("../scripts/sample-report");
    const h = mod.sampleReport(NOW);
    expect(h).toContain(" · 20 users · masked data attacked against the original</p>");
    expect(h).toContain("<p>1 user had no data left in the masked data and count as not exposed.</p>");
    expect(count(h, "<h1>Location leak test</h1>\n" + NOTE_START)).toBe(1);
    expect(h).toMatch(/<tr><td>Homes<\/td><td>\d+ of 20<\/td>/);
    expect(h).not.toContain(gone);
  });
});

describe("sample-report CLI", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "whereleak-sample-report-"));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("writes the report to --out and leaves the checked-in copy alone", async () => {
    const out = join(dir, "report.html");
    const before = statSync(CHECKED_IN).mtimeMs;
    const { stdout } = await run(TSX, ["scripts/sample-report.ts", "--out", out], { cwd: API });
    expect(stdout).toBe(`Sample report written to ${out}\n`);
    const written = readFileSync(out, "utf8");
    expect(written.match(STAMP)).toHaveLength(1);
    expect(normalise(written)).toBe(normalise(html));
    expect(statSync(CHECKED_IN).mtimeMs).toBe(before);
  }, 60_000);

  // `pnpm --filter @whereleak/api report:sample -- --out <file>` (the usage in the
  // script's header) runs `tsx scripts/sample-report.ts -- --out <file>` under pnpm 11.
  it("accepts the documented `-- --out <file>` form that pnpm passes through", async () => {
    const out = join(dir, "report-dashdash.html");
    const before = statSync(CHECKED_IN).mtimeMs;
    const { stdout } = await run(TSX, ["scripts/sample-report.ts", "--", "--out", out], { cwd: API }).catch((e: { stderr?: string }) => {
      throw new Error(`CLI failed: ${String(e.stderr).split("\n").find((l) => l.includes("Error")) ?? e}`);
    });
    expect(stdout).toBe(`Sample report written to ${out}\n`);
    expect(normalise(readFileSync(out, "utf8"))).toBe(normalise(html));
    expect(statSync(CHECKED_IN).mtimeMs).toBe(before);
  }, 60_000);
});

describe("checked-in docs/launch/sample-report.html", () => {
  it("matches sampleReport() apart from the timestamp, so it is not stale", () => {
    const file = readFileSync(CHECKED_IN, "utf8");
    expect(file.match(STAMP)).toHaveLength(1);
    expect(html.match(STAMP)).toHaveLength(1);
    expect(normalise(file)).toBe(normalise(html));
  });
});
