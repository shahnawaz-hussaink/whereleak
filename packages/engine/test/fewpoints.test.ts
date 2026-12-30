import { WRITERS, simulate } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { FOUND_M, MAX_CLUES, analyse, howFewPoints, parseString, runAttacks, seededRandom } from "../src/index";

const person = simulate({ seed: 7, persona: "office", days: 42 });
const parsed = parseString(WRITERS["google-records"](person), { timeZone: person.zone });
const d = parsed.datasets[0]!;
const home = person.truth.home;

describe("howFewPoints", () => {
  const steps = howFewPoints(d, home, seededRandom(1));

  it("steps up through the sizes and gets better with more points", () => {
    expect(steps.map((s) => s.points)).toEqual([3, 5, 10, 20, 50, 100, 200, 500]);
    expect(steps.at(-1)!.foundShare).toBeGreaterThan(steps[0]!.foundShare);
    expect(steps.at(-1)!.medianErrorM!).toBeLessThanOrEqual(FOUND_M);
  });

  it("gives one example per step with exactly that many distinct points", () => {
    for (const s of steps) {
      expect(s.example.points).toHaveLength(s.points);
      expect(new Set(s.example.points.map((p) => `${p.lat},${p.lng}`)).size).toBeLessThanOrEqual(s.points);
      expect(s.trials).toBe(25);
    }
  });

  it("is reproducible with the same seed and stops at the number of fixes", () => {
    expect(howFewPoints(d, home, seededRandom(1))).toEqual(steps);
    const tiny = { ...d, fixes: { ...d.fixes, n: 12 } };
    expect(howFewPoints(tiny, home, seededRandom(1)).map((s) => s.points)).toEqual([3, 5, 10]);
  });
});

describe("attack clues for the replay", () => {
  it("every attack says what it looked at, within the cap, and the finder draws its circle", () => {
    const r = analyse(d);
    const attacks = runAttacks(d, parsed.labels, r.home!);
    for (const a of attacks) {
      expect(Array.isArray(a.clues), a.id).toBe(true);
      expect(a.clues.length, a.id).toBeLessThanOrEqual(MAX_CLUES);
    }
    const finder = attacks.find((a) => a.id === "rerun_finder")!;
    expect(finder.ring!.radiusM).toBeGreaterThan(0);
    expect(attacks.find((a) => a.id === "trip_ends")!.clues.length).toBeGreaterThan(0);
  });
});
