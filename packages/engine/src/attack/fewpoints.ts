import { distance } from "../geo";
import type { Random } from "../random";
import { localParts } from "../time";
import type { Dataset, LatLng } from "../types";
import { FOUND_M, densestCluster } from "./attacks";

/** Sizes the "how few points" slider steps through. */
export const FEW_POINTS_STEPS = [3, 5, 10, 20, 50, 100, 200, 500] as const;

export interface FewPointsStep {
  /** Random points the stranger was given. */
  points: number;
  trials: number;
  /** Median distance from the guess to the place, metres; null if no trial could guess. */
  medianErrorM: number | null;
  /** Share of trials whose guess landed within FOUND_M. */
  foundShare: number;
  /** One trial, for drawing: the points given and the guess made from them. */
  example: { points: LatLng[]; guess: LatLng | null };
}

/**
 * How few random points from a file give a place away? For each size, hand a
 * stranger that many fixes picked at random, many times over. They guess the
 * busiest 300 m spot among the night-time points (all points if none fall at
 * night). A crude attack on purpose: if it works, a careful one works better.
 */
export function howFewPoints(d: Dataset, target: LatLng, random: Random, steps: readonly number[] = FEW_POINTS_STEPS, trials = 25): FewPointsStep[] {
  const f = d.fixes;
  const out: FewPointsStep[] = [];
  for (const n of steps) {
    if (n > f.n) break;
    const errors: number[] = [];
    let found = 0;
    let example: FewPointsStep["example"] | null = null;
    for (let k = 0; k < trials; k++) {
      const idx = pick(f.n, n, random);
      const all: LatLng[] = [];
      const night: LatLng[] = [];
      for (const i of idx) {
        const p = { lat: f.lat[i]!, lng: f.lng[i]! };
        all.push(p);
        const h = localParts(f.t[i]!, f.off[i]!).hour;
        if (h >= 22 || h < 6) night.push(p);
      }
      const c = densestCluster(night.length > 0 ? night : all, 300);
      const guess = c ? c.centre : null;
      if (guess) {
        const e = distance(guess.lat, guess.lng, target.lat, target.lng);
        errors.push(e);
        if (e <= FOUND_M) found++;
      }
      example ??= { points: all, guess };
    }
    errors.sort((a, b) => a - b);
    out.push({
      points: n,
      trials,
      medianErrorM: errors.length ? Math.round(errors[Math.floor(errors.length / 2)]!) : null,
      foundShare: found / trials,
      example: example!,
    });
  }
  return out;
}

/** `n` distinct indices below `total`, uniformly at random. */
function pick(total: number, n: number, random: Random): number[] {
  const chosen = new Set<number>();
  while (chosen.size < n) chosen.add(Math.floor(random() * total));
  return [...chosen];
}
