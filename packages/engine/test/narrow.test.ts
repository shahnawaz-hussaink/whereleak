import { WRITERS, simulate } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { NARROW_MAX_DRAWN, NARROW_RADIUS_M, distance, narrowDown, parseString } from "../src/index";

const person = simulate({ seed: 7, persona: "office", days: 42 });
const d = parseString(WRITERS["google-records"](person), { timeZone: person.zone }).datasets[0]!;

describe("narrowDown", () => {
  const n = narrowDown(d)!;

  it("goes from every point to night points to the busiest spot to one spot", () => {
    expect(n.usedNight).toBe(true);
    expect(n.steps.map((s) => s.id)).toEqual(["all", "night", "busiest", "spot"]);
    const [all, night, busiest, spot] = n.steps;
    expect(all!.count).toBe(d.fixes.n);
    expect(night!.count).toBeLessThan(all!.count);
    expect(busiest!.count).toBeLessThanOrEqual(night!.count);
    expect(busiest!.count).toBeGreaterThan(0);
    expect(spot!.count).toBe(1);
  });

  it("the area shrinks at every step", () => {
    const spreads = n.steps.map((s) => s.spreadM);
    for (let i = 1; i < spreads.length; i++) expect(spreads[i]!, `step ${i}`).toBeLessThanOrEqual(spreads[i - 1]!);
    expect(n.steps[0]!.spreadM).toBeGreaterThan(2000);
  });

  it("ends within 150 m of the invented person's real home", () => {
    expect(distance(n.spot.lat, n.spot.lng, person.truth.home.lat, person.truth.home.lng)).toBeLessThanOrEqual(150);
    expect(n.steps[2]!.area).toEqual({ ...n.spot, radiusM: NARROW_RADIUS_M });
  });

  it("caps the points sent for drawing and every busiest-spot point is inside the circle", () => {
    for (const s of n.steps) expect(s.points.length).toBeLessThanOrEqual(NARROW_MAX_DRAWN);
    for (const p of n.steps[2]!.points) expect(distance(p.lat, p.lng, n.spot.lat, n.spot.lng)).toBeLessThanOrEqual(NARROW_RADIUS_M);
  });

  it("uses every point when none were recorded at night, and returns null for an empty file", () => {
    const day = { ...d.fixes };
    // Shift every fix to midday local time.
    const t = Float64Array.from(day.t as ArrayLike<number>, (x, i) => {
      const local = x + day.off[i]! * 60_000;
      const midnight = Math.floor(local / 86_400_000) * 86_400_000;
      return midnight + 12 * 3_600_000 - day.off[i]! * 60_000;
    });
    const noon = narrowDown({ ...d, fixes: { ...day, t } as typeof d.fixes })!;
    expect(noon.usedNight).toBe(false);
    expect(noon.steps.map((s) => s.id)).toEqual(["all", "busiest", "spot"]);
    expect(narrowDown({ ...d, fixes: { ...d.fixes, n: 0 } })).toBeNull();
  });
});
