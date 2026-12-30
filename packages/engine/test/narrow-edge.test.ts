/**
 * Edge and failure cases for narrowDown (src/attack/narrow.ts). Every fix here
 * is hand-built at a public landmark in Delhi or London; none of it describes
 * a real person.
 */
import { describe, expect, it } from "vitest";
import { NARROW_MAX_DRAWN, NARROW_RADIUS_M, distance, narrowDown, type Dataset } from "../src/index";

const INDIA_GATE = { lat: 28.612912, lng: 77.22951 };
const RED_FORT = { lat: 28.656159, lng: 77.24102 };
const QUTUB = { lat: 28.524428, lng: 77.185456 };

const H = 3_600_000;
const MIN = 60_000;
const DAY0 = Date.UTC(2024, 0, 1);

interface Fix {
  lat: number;
  lng: number;
  /** Epoch ms (UTC). */
  t: number;
  /** UTC offset in minutes. */
  off: number;
}

/** UTC epoch ms for a local wall-clock time on day `day` at offset `off`. */
const local = (day: number, hour: number, minute: number, off: number) => DAY0 + day * 24 * H + hour * H + minute * MIN - off * MIN;

function ds(fixes: Fix[]): Dataset {
  const n = fixes.length;
  return {
    userId: null,
    fixes: {
      n,
      t: Float64Array.from(fixes, (f) => f.t),
      lat: Float64Array.from(fixes, (f) => f.lat),
      lng: Float64Array.from(fixes, (f) => f.lng),
      off: Int16Array.from(fixes, (f) => f.off),
    },
    stays: [],
    moves: [],
  };
}

/** Small deterministic jitter (metres-ish) so points are not all identical. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const jitter = (p: { lat: number; lng: number }, r: () => number, deg = 0.0005) => ({ lat: p.lat + (r() - 0.5) * deg, lng: p.lng + (r() - 0.5) * deg });

const ids = (n: ReturnType<typeof narrowDown>) => n!.steps.map((s) => s.id);
const step = (n: ReturnType<typeof narrowDown>, id: string) => n!.steps.find((s) => s.id === id)!;

describe("narrowDown edge cases", () => {
  it("a single night fix: every step has that one point and the spot is the fix itself", () => {
    const n = narrowDown(ds([{ ...INDIA_GATE, t: local(0, 23, 0, 330), off: 330 }]))!;
    expect(n).not.toBeNull();
    expect(n.usedNight).toBe(true);
    expect(ids(n)).toEqual(["all", "night", "busiest", "spot"]);
    expect(n.steps.map((s) => s.count)).toEqual([1, 1, 1, 1]);
    expect(n.steps.map((s) => s.spreadM)).toEqual([0, 0, 0, 0]);
    expect(n.spot.lat).toBeCloseTo(INDIA_GATE.lat, 9);
    expect(n.spot.lng).toBeCloseTo(INDIA_GATE.lng, 9);
    expect(step(n, "spot").area).toEqual({ ...n.spot, radiusM: 0 });
  });

  it("a single daytime fix: falls back to every point, still ends on that fix", () => {
    const n = narrowDown(ds([{ ...QUTUB, t: local(0, 12, 0, 0), off: 0 }]))!;
    expect(n.usedNight).toBe(false);
    expect(ids(n)).toEqual(["all", "busiest", "spot"]);
    expect(n.steps.map((s) => s.count)).toEqual([1, 1, 1]);
    expect(distance(n.spot.lat, n.spot.lng, QUTUB.lat, QUTUB.lng)).toBeLessThan(0.01);
  });

  it("all fixes at exactly the same spot: spreads are 0 and every night point is in the busiest circle", () => {
    const fixes = Array.from({ length: 500 }, (_, i) => ({ ...RED_FORT, t: local(i % 30, i % 24, 0, 330), off: 330 }));
    const n = narrowDown(ds(fixes))!;
    expect(n.steps.every((s) => s.spreadM === 0)).toBe(true);
    expect(step(n, "busiest").count).toBe(step(n, "night").count);
    expect(n.spot.lat).toBeCloseTo(RED_FORT.lat, 9);
    expect(n.spot.lng).toBeCloseTo(RED_FORT.lng, 9);
  });

  it("night is judged by each fix's own offset (23:00 IST is 17:30 UTC, and counts as night)", () => {
    const t = Date.UTC(2024, 0, 1, 17, 30);
    // Same instant: night in India (+330 -> 23:00), but not in London (0 -> 17:30).
    const india = narrowDown(ds([{ ...INDIA_GATE, t, off: 330 }]))!;
    const london = narrowDown(ds([{ ...INDIA_GATE, t, off: 0 }]))!;
    expect(india.usedNight).toBe(true);
    expect(london.usedNight).toBe(false);
    // Negative offset: 03:00 local in New York (-300) is 08:00 UTC.
    const ny = narrowDown(ds([{ ...INDIA_GATE, t: Date.UTC(2024, 0, 1, 8, 0), off: -300 }]))!;
    expect(ny.usedNight).toBe(true);
  });

  it("mixed offsets in one file: only the fixes that are local night are counted as night", () => {
    // 10 fixes at 23:00 IST (17:30 UTC) at India Gate, 10 fixes at 17:30 London time at Qutub (same UTC instant).
    const fixes: Fix[] = [];
    for (let i = 0; i < 10; i++) fixes.push({ ...INDIA_GATE, t: Date.UTC(2024, 0, 1 + i, 17, 30), off: 330 });
    for (let i = 0; i < 10; i++) fixes.push({ ...QUTUB, t: Date.UTC(2024, 0, 1 + i, 17, 30), off: 0 });
    const n = narrowDown(ds(fixes))!;
    expect(step(n, "all").count).toBe(20);
    expect(step(n, "night").count).toBe(10);
    expect(distance(n.spot.lat, n.spot.lng, INDIA_GATE.lat, INDIA_GATE.lng)).toBeLessThan(1);
  });

  it("night window boundaries: 22:00 and 05:59 are night, 21:59 and 06:00 are not", () => {
    const at = (h: number, m: number) => narrowDown(ds([{ ...INDIA_GATE, t: local(0, h, m, 330), off: 330 }]))!.usedNight;
    expect(at(22, 0)).toBe(true);
    expect(at(0, 0)).toBe(true);
    expect(at(5, 59)).toBe(true);
    expect(at(21, 59)).toBe(false);
    expect(at(6, 0)).toBe(false);
  });

  it("night fixes win the busiest spot even when daytime fixes elsewhere outnumber them", () => {
    const r = rng(1);
    const fixes: Fix[] = [];
    for (let i = 0; i < 40; i++) fixes.push({ ...jitter(RED_FORT, r), t: local(i, 2, 0, 330), off: 330 });
    for (let i = 0; i < 400; i++) fixes.push({ ...jitter(QUTUB, r), t: local(i % 40, 13, i % 60, 330), off: 330 });
    const n = narrowDown(ds(fixes))!;
    expect(n.usedNight).toBe(true);
    expect(step(n, "night").count).toBe(40);
    expect(distance(n.spot.lat, n.spot.lng, RED_FORT.lat, RED_FORT.lng)).toBeLessThan(150);
  });

  it("returns null for an empty dataset", () => {
    expect(narrowDown(ds([]))).toBeNull();
  });

  it("200k fixes: finishes quickly, caps drawn points, counts stay consistent", () => {
    const r = rng(42);
    const N = 200_000;
    const fixes: Fix[] = new Array(N);
    for (let i = 0; i < N; i++) {
      const night = i % 3 === 0;
      const base = night ? INDIA_GATE : i % 2 ? RED_FORT : QUTUB;
      fixes[i] = { ...jitter(base, r, night ? 0.002 : 0.02), t: local(Math.floor(i / 500), night ? 1 : 14, i % 60, 330), off: 330 };
    }
    const d = ds(fixes);
    const t0 = performance.now();
    const n = narrowDown(d)!;
    const ms = performance.now() - t0;
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(3000);
    expect(ids(n)).toEqual(["all", "night", "busiest", "spot"]);
    const [all, night, busiest, spot] = n.steps;
    expect(all!.count).toBe(N);
    expect(night!.count).toBe(Math.ceil(N / 3));
    expect(busiest!.count).toBeGreaterThan(0);
    expect(busiest!.count).toBeLessThanOrEqual(night!.count);
    expect(night!.count).toBeLessThanOrEqual(all!.count);
    expect(spot!.count).toBe(1);
    expect(all!.points).toEqual([]);
    for (const s of n.steps) expect(s.points.length, s.id).toBeLessThanOrEqual(NARROW_MAX_DRAWN);
    expect(night!.points.length).toBe(NARROW_MAX_DRAWN);
    for (const p of busiest!.points) expect(distance(p.lat, p.lng, n.spot.lat, n.spot.lng)).toBeLessThanOrEqual(NARROW_RADIUS_M);
    expect(distance(n.spot.lat, n.spot.lng, INDIA_GATE.lat, INDIA_GATE.lng)).toBeLessThan(150);
    for (const s of n.steps) expect(Number.isFinite(s.spreadM), s.id).toBe(true);
  });

  it("200k fixes all at one spot with no night: finishes quickly and the busiest count is every fix", () => {
    const N = 200_000;
    const fixes: Fix[] = Array.from({ length: N }, (_, i) => ({ ...INDIA_GATE, t: local(Math.floor(i / 1000), 12, 0, 0), off: 0 }));
    const t0 = performance.now();
    const n = narrowDown(ds(fixes))!;
    const ms = performance.now() - t0;
    expect(ms, `took ${ms.toFixed(0)} ms`).toBeLessThan(5000);
    expect(n.usedNight).toBe(false);
    expect(step(n, "all").count).toBe(N);
    expect(step(n, "busiest").count).toBe(N);
    expect(step(n, "busiest").points.length).toBe(NARROW_MAX_DRAWN);
  });

  it("counts are consistent (busiest <= night <= all) across many random small datasets", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = rng(seed);
      const len = 1 + Math.floor(r() * 300);
      const fixes: Fix[] = Array.from({ length: len }, () => {
        const off = [-480, -300, 0, 60, 330, 345, 540][Math.floor(r() * 7)]!;
        const base = [INDIA_GATE, RED_FORT, QUTUB][Math.floor(r() * 3)]!;
        return { ...jitter(base, r, 0.01), t: DAY0 + Math.floor(r() * 30 * 24 * H), off };
      });
      const n = narrowDown(ds(fixes))!;
      expect(n, `seed ${seed}`).not.toBeNull();
      const all = step(n, "all");
      const busiest = step(n, "busiest");
      const mid = n.usedNight ? step(n, "night") : all;
      expect(all.count, `seed ${seed}`).toBe(len);
      expect(busiest.count, `seed ${seed}`).toBeGreaterThan(0);
      expect(busiest.count, `seed ${seed}`).toBeLessThanOrEqual(mid.count);
      expect(mid.count, `seed ${seed}`).toBeLessThanOrEqual(all.count);
      expect(step(n, "spot").count).toBe(1);
    }
  });
});
