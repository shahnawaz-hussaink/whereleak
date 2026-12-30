import { analyse } from "../analyse/analyse";
import { distance } from "../geo";
import { dayKey } from "../time";
import type { Dataset, LatLng, ParseResult } from "../types";
import { CLOSE_M, FOUND_M, runAttacks, type AttackResult } from "./attacks";

export interface TargetPlaces {
  home?: LatLng | null;
  work?: LatLng | null;
}

export interface PlaceExposure {
  attacks: AttackResult[];
  /** The best (smallest) error any attack achieved, metres; null if none produced a guess. */
  bestErrorM: number | null;
  /** Worst verdict across attacks: found > close > missed > nothing. */
  verdict: AttackResult["verdict"];
}

export interface UserEvaluation {
  userId: string | null;
  home: PlaceExposure | null;
  work: PlaceExposure | null;
  /** The same attacks on the original file, for comparison. */
  before: { home: PlaceExposure | null; work: PlaceExposure | null };
  usefulness: Usefulness;
}

export interface Usefulness {
  /** Share of fixes kept. */
  fixesKept: number;
  /** Share of days that still have data. */
  daysKept: number;
  /** Share of total travelled distance still in the file. */
  distanceKept: number;
  /** Rough worst-case positional error from rounding, metres. */
  precisionErrorM: number;
  timeBlurMinutes: number;
  /** 0-1 heuristic; see docs. Not a guarantee of anything. */
  score: number;
}

export interface Evaluation {
  users: UserEvaluation[];
  /** 0-1: how far the best attack's guess is from home, capped at 1 km. Heuristic. */
  privacyScore: number;
  usefulnessScore: number;
}

const ORDER: AttackResult["verdict"][] = ["found", "close", "missed", "nothing"];

function exposure(attacks: AttackResult[]): PlaceExposure {
  const errs = attacks.map((a) => a.errorM).filter((e): e is number => e !== null);
  const v = attacks.reduce<AttackResult["verdict"]>((w, a) => (ORDER.indexOf(a.verdict) < ORDER.indexOf(w) ? a.verdict : w), "nothing");
  return { attacks, bestErrorM: errs.length ? Math.min(...errs) : null, verdict: v };
}

function pathKm(d: Dataset): number {
  const f = d.fixes;
  let s = 0;
  for (let i = 1; i < f.n; i++) {
    const dt = (f.t[i]! - f.t[i - 1]!) / 3_600_000;
    const dm = distance(f.lat[i - 1]!, f.lng[i - 1]!, f.lat[i]!, f.lng[i]!);
    if (dt > 0 && dm / 1000 / dt <= 300) s += dm / 1000;
  }
  return s;
}

function days(d: Dataset): number {
  const s = new Set<string>();
  for (let i = 0; i < d.fixes.n; i++) s.add(dayKey(d.fixes.t[i]!, d.fixes.off[i]!));
  return s.size;
}

/**
 * Attack both the original and the cleaned file and compare. `targets`
 * defaults to what the engine found in the original (the best available
 * stand-in for the truth on a real person's file).
 */
export function evaluateCleaning(
  original: ParseResult,
  cleaned: ParseResult,
  opts: { targets?: Map<string | null, TargetPlaces>; precisionDecimals?: number | null; blurMinutes?: number } = {},
): Evaluation {
  const users: UserEvaluation[] = [];
  for (const o of original.datasets) {
    const c = cleaned.datasets.find((d) => d.userId === o.userId) ?? emptyDataset(o.userId);
    let t = opts.targets?.get(o.userId);
    if (!t) {
      const r = analyse(o);
      t = { home: r.home, work: r.work };
    }
    const oLabels = original.labels.filter((l) => l.userId === o.userId);
    const cLabels = cleaned.labels.filter((l) => l.userId === o.userId);
    const ex = (d: Dataset, labels: typeof oLabels, p: LatLng | null | undefined, kind: "home" | "work") =>
      p ? exposure(runAttacks(d, labels, p, kind)) : null;

    const oKm = pathKm(o);
    const oDays = days(o);
    const prec = opts.precisionDecimals ?? null;
    const usefulness: Usefulness = {
      fixesKept: o.fixes.n ? round2(c.fixes.n / o.fixes.n) : 0,
      daysKept: oDays ? round2(days(c) / oDays) : 0,
      distanceKept: oKm ? round2(Math.min(1, pathKm(c) / oKm)) : 0,
      precisionErrorM: prec === null ? 0 : Math.round((111_320 * 10 ** -prec) / Math.SQRT2),
      timeBlurMinutes: opts.blurMinutes ?? 0,
      score: 0,
    };
    const blurPenalty = 1 - Math.min(0.5, usefulness.timeBlurMinutes / 240);
    const precPenalty = 1 - Math.min(0.5, usefulness.precisionErrorM / 2000);
    usefulness.score = round2(
      (0.4 * usefulness.fixesKept + 0.3 * usefulness.daysKept + 0.3 * usefulness.distanceKept) * blurPenalty * precPenalty,
    );

    users.push({
      userId: o.userId,
      home: ex(c, cLabels, t.home, "home"),
      work: ex(c, cLabels, t.work, "work"),
      before: { home: ex(o, oLabels, t.home, "home"), work: ex(o, oLabels, t.work, "work") },
      usefulness,
    });
  }
  const homeErr = users.map((u) => (u.home ? (u.home.bestErrorM ?? 1000) : 1000));
  const privacyScore = homeErr.length ? round2(homeErr.reduce((a, e) => a + Math.min(1, e / 1000), 0) / homeErr.length) : 0;
  const usefulnessScore = users.length ? round2(users.reduce((a, u) => a + u.usefulness.score, 0) / users.length) : 0;
  return { users, privacyScore, usefulnessScore };
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

function emptyDataset(userId: string | null): Dataset {
  return {
    userId,
    fixes: { n: 0, t: new Float64Array(0), lat: new Float64Array(0), lng: new Float64Array(0), off: new Int16Array(0) },
    stays: [],
    moves: [],
  };
}

export { CLOSE_M, FOUND_M };
