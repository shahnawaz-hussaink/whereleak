import { describe, expect, it } from "vitest";
import { CITIES, WRITERS, simulate, toCsv } from "../src/index";
import { metres } from "../src/util";

describe("simulate", () => {
  it("is deterministic for a seed", () => {
    expect(simulate({ seed: 7, persona: "office" })).toEqual(simulate({ seed: 7, persona: "office" }));
  });

  it("places home and work at public landmarks at least 2 km apart", () => {
    const p = simulate({ seed: 3, persona: "office" });
    const all = CITIES.flatMap((c) => c.landmarks);
    expect(all.some((l) => l.lat === p.truth.home.lat && l.lng === p.truth.home.lng)).toBe(true);
    expect(metres(p.truth.home.lat, p.truth.home.lng, p.truth.work!.lat, p.truth.work!.lng)).toBeGreaterThanOrEqual(2000);
  });

  it("can place a person in every city (4 landmarks at least 2 km apart)", () => {
    for (const c of CITIES) {
      const far = c.landmarks.filter((a) => c.landmarks.every((b) => a === b || metres(a.lat, a.lng, b.lat, b.lng) >= 2000));
      expect(c.landmarks.length, c.id).toBeGreaterThanOrEqual(4);
      expect(far.length, c.id).toBeGreaterThanOrEqual(2);
    }
    for (let seed = 1; seed <= 300; seed++) expect(() => simulate({ seed, persona: "traveller", days: 7 })).not.toThrow();
  });

  it("produces a coherent timeline: no overlapping stays, sorted fixes", () => {
    const p = simulate({ seed: 11, persona: "traveller" });
    for (let i = 1; i < p.stays.length; i++) expect(p.stays[i]!.start).toBeGreaterThanOrEqual(p.stays[i - 1]!.end);
    for (let i = 1; i < p.fixes.length; i++) expect(p.fixes[i]!.t).toBeGreaterThanOrEqual(p.fixes[i - 1]!.t);
    expect(p.fixes.length).toBeGreaterThan(2000);
  });

  it("records nights away for travellers and no workplace for remote workers", () => {
    expect(simulate({ seed: 5, persona: "traveller" }).truth.nightsAway.length).toBeGreaterThanOrEqual(3);
    expect(simulate({ seed: 5, persona: "remote" }).truth.work).toBeNull();
  });

  it("follows London's clock change inside the 8 weeks", () => {
    const offs = new Set(simulate({ seed: 9, persona: "london" }).fixes.map((f) => f.off));
    expect([...offs].sort()).toEqual([0, 60]);
  });

  it("writes every format as non-empty text that says nothing real", () => {
    const p = simulate({ seed: 1, persona: "office", days: 7 });
    for (const write of Object.values(WRITERS)) expect(write(p).length).toBeGreaterThan(1000);
    expect(toCsv([p]).split("\n")[0]).toBe("user_id,timestamp,lat,lng");
  });
});
