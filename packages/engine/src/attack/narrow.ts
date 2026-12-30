import { distance } from "../geo";
import { localParts } from "../time";
import type { Dataset, LatLng } from "../types";
import { densestCluster } from "./attacks";

/** Most points kept per step for drawing. */
export const NARROW_MAX_DRAWN = 3000;
/** Size of the "busiest spot" circle, metres. */
export const NARROW_RADIUS_M = 300;
/** Most night points the busiest-spot search looks at. */
const MAX_SEARCHED = 60_000;

export type NarrowStepId = "all" | "night" | "busiest" | "spot";

export interface NarrowStep {
  id: NarrowStepId;
  /** Points left in play at this step (before thinning for drawing). */
  count: number;
  /** Roughly how far across those points spread, metres (85% of them). */
  spreadM: number;
  /** Points to draw for this step (at most NARROW_MAX_DRAWN); empty for "all", which reuses the full cloud. */
  points: LatLng[];
  /** The circle the step settles on, if any. */
  area: (LatLng & { radiusM: number }) | null;
}

export interface Narrowing {
  steps: NarrowStep[];
  /** The one spot the stranger ends on. */
  spot: LatLng;
  /** Whether night-time points were used (false: the file had none, so every point was). */
  usedNight: boolean;
}

/**
 * How a stranger goes from a whole city to one spot, in four steps: every
 * point; only the ones recorded at night (10 pm to 6 am, local time); the
 * busiest 300 m spot among those; its centre. The same crude method as the
 * "how few points" slider, so a careful attacker does at least as well.
 */
export function narrowDown(d: Dataset): Narrowing | null {
  const f = d.fixes;
  if (f.n === 0) return null;
  const at = (i: number): LatLng => ({ lat: f.lat[i]!, lng: f.lng[i]! });
  const night: LatLng[] = [];
  for (let i = 0; i < f.n; i++) {
    const h = localParts(f.t[i]!, f.off[i]!).hour;
    if (h >= 22 || h < 6) night.push(at(i));
  }
  const usedNight = night.length > 0;
  // Only a sample of every point is needed, unless there are no night points to use instead.
  const all = usedNight ? Array.from({ length: Math.min(f.n, 5000) }, (_, k) => at(Math.floor((k * f.n) / Math.min(f.n, 5000)))) : Array.from({ length: f.n }, (_, i) => at(i));
  const pool = usedNight ? night : all;
  const c = densestCluster(stride(pool, MAX_SEARCHED), NARROW_RADIUS_M);
  if (!c) return null;
  const area = { ...c.centre, radiusM: NARROW_RADIUS_M };
  // Count the busiest spot over every pooled point, not only the searched sample.
  const inside = pool.filter((p) => distance(p.lat, p.lng, c.centre.lat, c.centre.lng) <= NARROW_RADIUS_M);
  const steps: NarrowStep[] = [{ id: "all", count: f.n, spreadM: spread(all), points: [], area: null }];
  if (usedNight) steps.push({ id: "night", count: night.length, spreadM: spread(night), points: stride(night, NARROW_MAX_DRAWN), area: null });
  steps.push({ id: "busiest", count: inside.length, spreadM: spread(inside), points: stride(inside, NARROW_MAX_DRAWN), area });
  steps.push({ id: "spot", count: 1, spreadM: 0, points: [], area: { ...c.centre, radiusM: 0 } });
  return { steps, spot: c.centre, usedNight };
}

/** Every k-th point, so at most `max` remain. */
function stride<T>(pts: T[], max: number): T[] {
  if (pts.length <= max) return pts;
  const step = pts.length / max;
  return Array.from({ length: max }, (_, i) => pts[Math.floor(i * step)]!);
}

/** Twice the distance from the median point within which 85% of points lie. */
function spread(pts: LatLng[]): number {
  const s = stride(pts, 5000);
  if (s.length < 2) return 0;
  const mid = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1]!;
  const lat = mid(s.map((p) => p.lat));
  const lng = mid(s.map((p) => p.lng));
  const d = s.map((p) => distance(p.lat, p.lng, lat, lng)).sort((a, b) => a - b);
  return Math.round(2 * d[Math.floor(d.length * 0.85)]!);
}
