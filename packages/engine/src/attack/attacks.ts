import { analyse } from "../analyse/analyse";
import { distance, metresPerDegree } from "../geo";
import { HOUR, MINUTE, localParts } from "../time";
import type { Dataset, FileLabel, LatLng } from "../types";

export const ATTACK_IDS = ["rerun_finder", "hole_edge", "night_edges", "rim_projection", "trip_ends", "labels_left"] as const;
export type AttackId = (typeof ATTACK_IDS)[number];

/** The radius an attacker would assume: whereleak's public default for homes. */
export const ASSUMED_HOLE_M = 500;

export type Verdict = "found" | "close" | "missed" | "nothing";

export interface AttackResult {
  id: AttackId;
  estimate: LatLng | null;
  /** Distance from the estimate to the real place, metres. */
  errorM: number | null;
  verdict: Verdict;
  /** How many observations the attack used. */
  evidence: number;
  /** What the attack looked at, for drawing a replay (at most MAX_CLUES points). */
  clues: LatLng[];
  /** The circle it believes hides the place, when it has one. */
  ring?: LatLng & { radiusM: number };
}

/** Clues kept per attack: enough to draw, small enough to send between threads. */
export const MAX_CLUES = 300;

function thin(pts: LatLng[]): LatLng[] {
  if (pts.length <= MAX_CLUES) return pts;
  const step = pts.length / MAX_CLUES;
  return Array.from({ length: MAX_CLUES }, (_, i) => pts[Math.floor(i * step)]!);
}

/** Within this distance a stranger has effectively found the place. */
export const FOUND_M = 150;
/** Within this distance they've narrowed it to a few streets. */
export const CLOSE_M = 500;

function verdict(est: LatLng | null, target: LatLng): Pick<AttackResult, "estimate" | "errorM" | "verdict"> {
  if (!est) return { estimate: null, errorM: null, verdict: "nothing" };
  const e = distance(est.lat, est.lng, target.lat, target.lng);
  return { estimate: est, errorM: Math.round(e), verdict: e <= FOUND_M ? "found" : e <= CLOSE_M ? "close" : "missed" };
}

/** Start and end of every run of fixes (a run breaks after 15 min of silence). */
export function tripEnds(d: Dataset): LatLng[] {
  const f = d.fixes;
  const out: LatLng[] = [];
  for (let i = 0; i < f.n; i++) {
    const startsRun = i === 0 || f.t[i]! - f.t[i - 1]! > 15 * MINUTE;
    const endsRun = i === f.n - 1 || f.t[i + 1]! - f.t[i]! > 15 * MINUTE;
    if (startsRun || endsRun) out.push({ lat: f.lat[i]!, lng: f.lng[i]! });
  }
  for (const m of d.moves) out.push(m.from, m.to);
  return out;
}

/**
 * Run several independent attacks against a dataset to see whether `target`
 * (the real home, say) can still be found. Each returns its best single guess.
 */
export function runAttacks(d: Dataset, labels: FileLabel[], target: LatLng, kind: "home" | "work" = "home"): AttackResult[] {
  const ends = tripEnds(d);
  return [
    rerunFinder(d, target, kind),
    holeEdge(d, ends, target),
    nightEdges(d, target),
    rimProjection(d, target),
    frequentTripEnds(ends, target),
    labelsLeft(d, labels, target),
  ];
}

/** 1. Run our own finder on the cleaned file. */
function rerunFinder(d: Dataset, target: LatLng, kind: "home" | "work"): AttackResult {
  const r = analyse(d);
  const f = kind === "home" ? r.home : r.work;
  return {
    id: "rerun_finder",
    ...verdict(f, target),
    evidence: f?.evidence.count ?? 0,
    clues: [],
    ...(f ? { ring: { lat: f.lat, lng: f.lng, radiusM: f.radiusM } } : {}),
  };
}

/**
 * 2. Hole edge: trips stop at the rim of a removed circle. Look for an empty
 * disk whose rim is lined with trip ends from many directions.
 */
function holeEdge(d: Dataset, ends: LatLng[], target: LatLng): AttackResult {
  const f = d.fixes;
  if (ends.length < 6 || f.n < 10) return { id: "hole_edge", ...verdict(null, target), evidence: 0, clues: [] };
  const ref = ends[0]!;
  const m = metresPerDegree(ref.lat);
  const X = (lng: number) => (lng - ref.lng) * m.lng;
  const Y = (lat: number) => (lat - ref.lat) * m.lat;

  // Occupied 25 m cells: where data exists at all.
  const occ = new Occupancy();
  for (let i = 0; i < f.n; i++) occ.add(X(f.lng[i]!), Y(f.lat[i]!));
  const E = ends.map((e) => [X(e.lng), Y(e.lat)] as [number, number]);

  // Seed regions: the densest 500 m cells of trip ends.
  const seeds = new Map<string, { x: number; y: number; n: number }>();
  for (const [x, y] of E) {
    const k = Math.floor(x / 500) + ":" + Math.floor(y / 500);
    const s = seeds.get(k) ?? { x: 0, y: 0, n: 0 };
    s.x += x;
    s.y += y;
    s.n++;
    seeds.set(k, s);
  }
  const top = [...seeds.values()].sort((a, b) => b.n - a.n).slice(0, 3);

  let best: { x: number; y: number; r: number; score: number } | null = null;
  for (const s of top) {
    const sx = s.x / s.n;
    const sy = s.y / s.n;
    const allLocal = E.filter(([x, y]) => Math.abs(x - sx) < 3000 && Math.abs(y - sy) < 3000);
    // Years of data can hold 100k+ trip ends here; an even sample of 5,000 finds the same rim,
    // and counts are scaled back up so the score means the same thing.
    const keep = Math.ceil(allLocal.length / 5000);
    const localEnds = keep > 1 ? allLocal.filter((_, i) => i % keep === 0) : allLocal;
    for (let gx = -1500; gx <= 1500; gx += 50) {
      for (let gy = -1500; gy <= 1500; gy += 50) {
        const cx = sx + gx;
        const cy = sy + gy;
        const r = occ.nearest(cx, cy, 2000);
        if (r < 150 || r > 2000) continue;
        let count = 0;
        let sectors = 0;
        for (const [x, y] of localEnds) {
          const dd = Math.hypot(x - cx, y - cy);
          if (dd >= r - 10 && dd <= r + 120) {
            count++;
            sectors |= 1 << Math.floor(((Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI)) * 8) % 8;
          }
        }
        let bits = 0;
        for (let b = sectors; b; b &= b - 1) bits++;
        const score = count * keep * (bits / 8);
        if (!best || score > best.score) best = { x: cx, y: cy, r, score };
      }
    }
  }
  if (!best || best.score < 3) return { id: "hole_edge", ...verdict(null, target), evidence: 0, clues: [] };
  const est = { lat: ref.lat + best.y / m.lat, lng: ref.lng + best.x / m.lng };
  const b = best;
  const rim = E.filter(([x, y]) => {
    const dd = Math.hypot(x - b.x, y - b.y);
    return dd >= b.r - 10 && dd <= b.r + 120;
  }).map(([x, y]) => ({ lat: ref.lat + y / m.lat, lng: ref.lng + x / m.lng }));
  return { id: "hole_edge", ...verdict(est, target), evidence: Math.round(best.score), clues: thin(rim), ring: { ...est, radiusM: Math.round(best.r) } };
}

/** Occupied 25 m cells, bucketed by 250 m, for fast "nearest data" questions. */
class Occupancy {
  private readonly buckets = new Map<number, number[]>();
  private readonly seen = new Set<number>();
  private static key = (bx: number, by: number) => (bx + 1e6) * 2e6 + (by + 1e6);

  add(x: number, y: number): void {
    const cx = Math.floor(x / 25);
    const cy = Math.floor(y / 25);
    const k = Occupancy.key(cx, cy);
    if (this.seen.has(k)) return;
    this.seen.add(k);
    const bk = Occupancy.key(Math.floor(cx / 10), Math.floor(cy / 10));
    const list = this.buckets.get(bk);
    const centre = [(cx + 0.5) * 25, (cy + 0.5) * 25];
    if (list) list.push(...centre);
    else this.buckets.set(bk, centre);
  }

  /** Distance to the nearest occupied cell centre, or Infinity if none within `maxM`. */
  nearest(x: number, y: number, maxM: number): number {
    const bx = Math.floor(x / 250);
    const by = Math.floor(y / 250);
    let best = Infinity;
    for (let k = 0; k * 250 <= maxM + 250; k++) {
      // Buckets in ring k are at least (k - 1) * 250 m away.
      if ((k - 1) * 250 > best) break;
      for (let dx = -k; dx <= k; dx++) {
        for (let dy = -k; dy <= k; dy += dx === -k || dx === k ? 1 : 2 * k || 1) {
          const list = this.buckets.get(Occupancy.key(bx + dx, by + dy));
          if (!list) continue;
          for (let i = 0; i < list.length; i += 2) {
            const d = Math.hypot(list[i]! - x, list[i + 1]! - y);
            if (d < best) best = d;
          }
        }
      }
    }
    return best <= maxM ? best : Infinity;
  }
}

/**
 * 3. Night edges: the last fix before a long overnight silence and the first
 * after it. Even with nights removed, these ring the place they slept.
 */
function nightEdges(d: Dataset, target: LatLng): AttackResult {
  const f = d.fixes;
  const pts: LatLng[] = [];
  for (let i = 1; i < f.n; i++) {
    const gap = f.t[i]! - f.t[i - 1]!;
    if (gap < 4 * HOUR || gap > 20 * HOUR) continue;
    // The silence must cover 02:00-04:00 local.
    let covers = false;
    for (let t = f.t[i - 1]!; t < f.t[i]!; t += 30 * MINUTE) {
      const h = localParts(t, f.off[i - 1]!).hour;
      if (h >= 2 && h < 4) {
        covers = true;
        break;
      }
    }
    if (!covers) continue;
    pts.push({ lat: f.lat[i - 1]!, lng: f.lng[i - 1]! }, { lat: f.lat[i]!, lng: f.lng[i]! });
  }
  const c = densestCluster(pts, 1000);
  return { id: "night_edges", ...verdict(c && c.n >= 3 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}

/**
 * 4. Rim projection: a trip that vanishes was heading somewhere. Extend its
 * last few hundred metres by the tool's public default radius, and see where
 * those projections pile up. Uses only runs followed (or preceded) by 2 h+
 * of silence, which is what a removed home looks like.
 */
function rimProjection(d: Dataset, target: LatLng): AttackResult {
  const f = d.fixes;
  const proj: LatLng[] = [];
  const project = (end: number, towards: number) => {
    // `towards` is a fix 100+ m back along the trip.
    const m = metresPerDegree(f.lat[end]!);
    const dx = (f.lng[end]! - f.lng[towards]!) * m.lng;
    const dy = (f.lat[end]! - f.lat[towards]!) * m.lat;
    const len = Math.hypot(dx, dy);
    if (len < 100 || len > 3000) return;
    proj.push({
      lat: f.lat[end]! + ((dy / len) * ASSUMED_HOLE_M) / m.lat,
      lng: f.lng[end]! + ((dx / len) * ASSUMED_HOLE_M) / m.lng,
    });
  };
  const back = (i: number, dir: 1 | -1) => {
    for (let k = i + dir, steps = 0; k >= 0 && k < f.n && steps < 30; k += dir, steps++) {
      if (Math.abs(f.t[k]! - f.t[i]!) > 30 * MINUTE) return -1;
      if (distance(f.lat[i]!, f.lng[i]!, f.lat[k]!, f.lng[k]!) >= 100) return k;
    }
    return -1;
  };
  for (let i = 0; i < f.n; i++) {
    const silentAfter = i === f.n - 1 || f.t[i + 1]! - f.t[i]! >= 2 * HOUR;
    const silentBefore = i === 0 || f.t[i]! - f.t[i - 1]! >= 2 * HOUR;
    if (silentAfter) {
      const k = back(i, -1);
      if (k >= 0) project(i, k);
    }
    if (silentBefore) {
      const k = back(i, 1);
      if (k >= 0) project(i, k);
    }
  }
  const c = densestCluster(proj, 400);
  return { id: "rim_projection", ...verdict(c && c.n >= 3 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}

/** 5. The most common place where runs of data begin or end. */
function frequentTripEnds(ends: LatLng[], target: LatLng): AttackResult {
  const c = densestCluster(ends, 200);
  return { id: "trip_ends", ...verdict(c && c.n >= 4 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}

/** 6. Labels and place IDs left in the file: a place ID can be looked up directly. */
function labelsLeft(d: Dataset, labels: FileLabel[], target: LatLng): AttackResult {
  let best: LatLng | null = null;
  let bestD = Infinity;
  let n = 0;
  const seen: LatLng[] = [];
  const consider = (p: LatLng) => {
    n++;
    seen.push({ lat: p.lat, lng: p.lng });
    const dd = distance(p.lat, p.lng, target.lat, target.lng);
    if (dd < bestD) {
      bestD = dd;
      best = p;
    }
  };
  for (const l of labels) if (/home/i.test(l.label) || /work|office/i.test(l.label)) consider(l);
  for (const s of d.stays) if (s.placeId || (s.label && /home|work/i.test(s.label))) consider(s);
  return { id: "labels_left", ...verdict(best, target), evidence: n, clues: thin(seen) };
}

/**
 * Greedy densest cluster: the seed point with the most others within
 * `radiusM`. Points are bucketed in a grid of `radiusM` cells, so each seed
 * only looks at its 3x3 neighbourhood (distances are local flat-earth, which
 * is exact enough at these scales).
 */
export function densestCluster(pts: LatLng[], radiusM: number): { centre: LatLng; n: number; members: LatLng[] } | null {
  if (pts.length === 0) return null;
  const m = metresPerDegree(pts[0]!.lat);
  const cell = (p: LatLng) => [Math.floor((p.lng * m.lng) / radiusM), Math.floor((p.lat * m.lat) / radiusM)] as const;
  const grid = new Map<string, LatLng[]>();
  for (const p of pts) {
    const [cx, cy] = cell(p);
    const k = cx + ":" + cy;
    const list = grid.get(k);
    if (list) list.push(p);
    else grid.set(k, [p]);
  }
  const r2 = radiusM * radiusM;
  const near = (s: LatLng, out?: LatLng[]): number => {
    const [cx, cy] = cell(s);
    let n = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(cx + dx + ":" + (cy + dy));
        if (!list) continue;
        for (const p of list) {
          const ex = (p.lng - s.lng) * m.lng;
          const ey = (p.lat - s.lat) * m.lat;
          if (ex * ex + ey * ey <= r2) {
            n++;
            out?.push(p);
          }
        }
      }
    }
    return n;
  };
  const sample = pts.length > 2000 ? pts.filter((_, i) => i % Math.ceil(pts.length / 2000) === 0) : pts;
  let best = sample[0]!;
  let bestN = 0;
  for (const s of sample) {
    const n = near(s);
    if (n > bestN) {
      bestN = n;
      best = s;
    }
  }
  const members: LatLng[] = [];
  near(best, members);
  const centre = {
    lat: members.reduce((a, p) => a + p.lat, 0) / members.length,
    lng: members.reduce((a, p) => a + p.lng, 0) / members.length,
  };
  return { centre, n: members.length, members };
}
