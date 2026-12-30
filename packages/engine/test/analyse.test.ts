import { simulate, toAndroid, toRecords } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { HIT_M, runCrowd, summarise } from "../scripts/accuracy-lib";
import { analyse, describeReport, parseString, en } from "../src/index";
import type { Dataset, Stay } from "../src/types";

const H = 3_600_000;

/** Build a dataset from hand-written stays (local offset +05:30). */
function dataset(stays: Omit<Stay, "off" | "source">[]): Dataset {
  const s = stays.map((x) => ({ ...x, off: 330, source: "file" as const }));
  const fix = s.flatMap((x) => [
    [x.start, x.lat, x.lng],
    [x.end, x.lat, x.lng],
  ]);
  return {
    userId: null,
    stays: s,
    moves: [],
    fixes: {
      n: fix.length,
      t: Float64Array.from(fix.map((f) => f[0]!)),
      lat: Float64Array.from(fix.map((f) => f[1]!)),
      lng: Float64Array.from(fix.map((f) => f[2]!)),
      off: Int16Array.from(fix.map(() => 330)),
    },
  };
}

const HOME = { lat: 28.612912, lng: 77.22951 }; // India Gate (invented home)
const WORK = { lat: 28.631451, lng: 77.216667 }; // Connaught Place
// 2026-02-02 00:00 IST, a Monday
const MON = Date.UTC(2026, 1, 1, 18, 30);

describe("accuracy on invented people", () => {
  const scores = runCrowd(15, 900);
  const rows = summarise(scores);

  it(`finds home and work within ${HIT_M} m for at least 95% of regular personas`, () => {
    const target = rows.at(-1)!;
    expect(target.people).toBe(90);
    expect(target.homeHit).toBeGreaterThanOrEqual(0.95);
    expect(target.workHit).toBeGreaterThanOrEqual(0.95);
  });

  it("reports its false guesses instead of hiding them", () => {
    for (const r of rows) {
      expect(r.homeWrong + r.noHome).toBe(Math.round((1 - r.homeHit) * r.people));
    }
  });

  it("does not invent a workplace for remote workers", () => {
    const remote = scores.filter((s) => s.persona === "remote");
    expect(remote.filter((s) => s.falseWork)).toEqual([]);
  });

  it("marks night-shift routines as low confidence", () => {
    const night = scores.filter((s) => s.persona === "night_shift");
    expect(night.every((s) => s.homeConfidence === "low")).toBe(true);
  });
});

describe("rules", () => {
  it("needs at least 3 nights to guess a home", () => {
    const two = dataset([0, 1].map((d) => ({ ...HOME, start: MON + d * 24 * H + 22 * H, end: MON + d * 24 * H + 31 * H })));
    expect(analyse(two).home).toBeNull();
    const three = dataset([0, 1, 2].map((d) => ({ ...HOME, start: MON + d * 24 * H + 22 * H, end: MON + d * 24 * H + 31 * H })));
    expect(analyse(three).home).not.toBeNull();
  });

  it("counts a stay crossing midnight as one night, named by its evening", () => {
    const d = dataset([0, 1, 2].map((k) => ({ ...HOME, start: MON + k * 24 * H + 23 * H, end: MON + k * 24 * H + 30 * H })));
    const r = analyse(d);
    expect(r.home!.evidence.count).toBe(3);
    expect(r.home!.evidence.typicalArrive).toBe(23 * 60);
    expect(r.home!.evidence.typicalLeave).toBe(6 * 60);
  });

  it("needs 2+ weekdays and refuses a work guess at home", () => {
    const nights = [0, 1, 2, 3].map((k) => ({ ...HOME, start: MON + k * 24 * H - 4 * H, end: MON + k * 24 * H + 9 * H }));
    const oneDay = dataset([...nights, { ...WORK, start: MON + 10 * H, end: MON + 17 * H }]);
    expect(analyse(oneDay).work).toBeNull();
    const twoDays = dataset([...nights, { ...WORK, start: MON + 10 * H, end: MON + 17 * H }, { ...WORK, start: MON + 34 * H, end: MON + 41 * H }]);
    expect(analyse(twoDays).work).not.toBeNull();
  });

  it("warns when supporting nights span long recording gaps", () => {
    // Sparse raw fixes (Records.json): stays are derived from points hours apart.
    const p = simulate({ seed: 3, persona: "sparse" });
    const r = analyse(parseString(toRecords(p), { timeZone: p.zone }).datasets[0]!);
    expect(r.home).not.toBeNull();
    expect(r.home!.caveats).toContain("gaps_may_stretch");
    expect(r.home!.evidence.gappyNights).toBeGreaterThan(0);
  });

  it("tests predictability on held-out days only", () => {
    const p = simulate({ seed: 8, persona: "office" });
    const r = analyse(parseString(toAndroid(p)).datasets[0]!);
    const pr = r.predictability;
    expect("accuracy" in pr).toBe(true);
    if (!("accuracy" in pr)) return;
    expect(pr.testDays).toBeGreaterThan(10);
    expect(pr.trainDays + pr.testDays).toBe(r.summary.days);
    expect(pr.accuracy).toBeGreaterThan(pr.baseline);
    expect(pr.accuracy).toBeLessThan(1);
  });

  it("finds nights away for a traveller", () => {
    const p = simulate({ seed: 2, persona: "traveller" });
    const r = analyse(parseString(toAndroid(p)).datasets[0]!);
    expect(r.nightsAway.count).toBeGreaterThanOrEqual(p.truth.nightsAway.length - 2);
    expect(r.nightsAway.count).toBeLessThanOrEqual(p.truth.nightsAway.length + 2);
  });

  it("refuses to guess with too little data", () => {
    const p = simulate({ seed: 8, persona: "office", days: 5 });
    const r = analyse(parseString(toAndroid(p)).datasets[0]!);
    expect(r.predictability).toEqual({ insufficient: "too_few_days" });
    expect(r.warnings.map((w) => w.code)).toContain("little_data");
  });
});

describe("wording", () => {
  const p = simulate({ seed: 8, persona: "office" });
  const parsed = parseString(toAndroid(p));
  const findings = describeReport({ ...analyse(parsed.datasets[0]!), labels: parsed.labels });
  const all = findings.flatMap((f) => [f.title, f.statement, ...f.evidence, ...f.caveats]).join("\n");

  it("phrases guesses as guesses", () => {
    expect(findings.find((f) => f.id === "home")!.statement).toMatch(/probably/);
    expect(findings.find((f) => f.id === "work")!.statement).toMatch(/probably/);
  });

  it("never calls anything anonymous", () => {
    expect(all.toLowerCase()).not.toContain("anonym");
  });

  it("uses 'they' for the invented example and 'you' for someone's own file", () => {
    expect(findings.find((f) => f.id === "home")!.statement).toMatch(/^They /);
    const mine = describeReport(analyse(parsed.datasets[0]!), en.YOU);
    expect(mine.find((f) => f.id === "home")!.statement).toMatch(/^You /);
  });

  it("says when the file names places outright", () => {
    expect(findings[0]!.id).toBe("labels");
  });
});
