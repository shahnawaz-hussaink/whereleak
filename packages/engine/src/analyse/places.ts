import { Grid, distance } from "../geo";
import { HOUR, dayKey, localParts, nightKey } from "../time";
import type { Stay } from "../types";

/** A place: stays grouped within ~300 m, with time spent there by local hour. */
export interface Place {
  id: number;
  lat: number;
  lng: number;
  stayIdx: number[];
  totalMs: number;
  /** ms spent in each hour of the week (0 = Mon 00h … 167 = Sun 23h). */
  hourOfWeekMs: Float64Array;
  /** ms per night (named by evening date) inside 22:00-06:00. */
  nights: Map<string, number>;
  /** ms per weekday date inside 10:00-18:00. */
  workDays: Map<string, number>;
  nightMs: number;
  workMs: number;
  /** Weighted sums for the centre of night-time and work-time presence. */
  nightCentre: { lat: number; lng: number; w: number };
  workCentre: { lat: number; lng: number; w: number };
  firstSeen: number;
  lastSeen: number;
  /** Nights whose stay spans a recording gap of 3 h or more. */
  gappyNights: Set<string>;
}

export const NIGHT_START_H = 22;
export const NIGHT_END_H = 6;
export const WORK_START_H = 10;
export const WORK_END_H = 18;
const GAP_WARN_MS = 3 * HOUR;

export function isNightHour(h: number): boolean {
  return h >= NIGHT_START_H || h < NIGHT_END_H;
}

/** Group stays into places. Long stays seed places first so short noisy stops don't. */
export function clusterStays(stays: Stay[], radiusM = 300): Place[] {
  if (stays.length === 0) return [];
  const order = stays.map((_, i) => i).sort((a, b) => stays[b]!.end - stays[b]!.start - (stays[a]!.end - stays[a]!.start));
  const grid = new Grid<Place>(radiusM, stays[0]!.lat);
  const places: Place[] = [];
  const sums = new Map<Place, { lat: number; lng: number; w: number }>();

  for (const i of order) {
    const s = stays[i]!;
    let best: Place | null = null;
    let bestD = Infinity;
    for (const p of grid.near(s.lat, s.lng)) {
      const d = distance(p.lat, p.lng, s.lat, s.lng);
      if (d <= radiusM && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    // Cap weight so one week-long stay can't drag the centre.
    const w = Math.min(s.end - s.start, 12 * HOUR) + 60_000;
    if (!best) {
      best = newPlace(places.length, s.lat, s.lng);
      places.push(best);
      grid.add(s.lat, s.lng, best);
      sums.set(best, { lat: 0, lng: 0, w: 0 });
    }
    const sum = sums.get(best)!;
    sum.lat += s.lat * w;
    sum.lng += s.lng * w;
    sum.w += w;
    // Centre moves only within its grid neighbourhood; good enough at 300 m.
    best.lat = sum.lat / sum.w;
    best.lng = sum.lng / sum.w;
    best.stayIdx.push(i);
  }

  for (const p of places) for (const i of p.stayIdx) accumulate(p, stays[i]!);
  return places;
}

function newPlace(id: number, lat: number, lng: number): Place {
  return {
    id,
    lat,
    lng,
    stayIdx: [],
    totalMs: 0,
    hourOfWeekMs: new Float64Array(168),
    nights: new Map(),
    workDays: new Map(),
    nightMs: 0,
    workMs: 0,
    nightCentre: { lat: 0, lng: 0, w: 0 },
    workCentre: { lat: 0, lng: 0, w: 0 },
    firstSeen: Infinity,
    lastSeen: -Infinity,
    gappyNights: new Set(),
  };
}

/** Walk a stay hour by hour in local time and add its time to the place's tallies. */
function accumulate(p: Place, s: Stay): void {
  p.totalMs += s.end - s.start;
  p.firstSeen = Math.min(p.firstSeen, s.start);
  p.lastSeen = Math.max(p.lastSeen, s.end);
  const gappy = (s.maxGapMs ?? 0) >= GAP_WARN_MS;
  let t = s.start;
  while (t < s.end) {
    const local = localParts(t, s.off);
    const intoHour = (((t + s.off * 60_000) % HOUR) + HOUR) % HOUR;
    const segEnd = Math.min(s.end, t - intoHour + HOUR);
    const ms = segEnd - t;
    p.hourOfWeekMs[local.weekday * 24 + local.hour]! += ms;
    if (isNightHour(local.hour)) {
      const nk = nightKey(t, s.off);
      p.nights.set(nk, (p.nights.get(nk) ?? 0) + ms);
      p.nightMs += ms;
      p.nightCentre.lat += s.lat * ms;
      p.nightCentre.lng += s.lng * ms;
      p.nightCentre.w += ms;
      if (gappy) p.gappyNights.add(nk);
    }
    if (local.weekday < 5 && local.hour >= WORK_START_H && local.hour < WORK_END_H) {
      const dk = dayKey(t, s.off);
      p.workDays.set(dk, (p.workDays.get(dk) ?? 0) + ms);
      p.workMs += ms;
      p.workCentre.lat += s.lat * ms;
      p.workCentre.lng += s.lng * ms;
      p.workCentre.w += ms;
    }
    t = segEnd;
  }
}

/** Nights where at least `minMs` was spent at the place. */
export function countedNights(p: Place, minMs = 2 * HOUR): string[] {
  return [...p.nights].filter(([, ms]) => ms >= minMs).map(([k]) => k);
}

export function countedWorkDays(p: Place, minMs = HOUR): string[] {
  return [...p.workDays].filter(([, ms]) => ms >= minMs).map(([k]) => k);
}
