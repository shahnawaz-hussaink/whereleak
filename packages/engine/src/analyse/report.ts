import type { Confidence, FileLabel, LatLng, Warning } from "../types";

export type CaveatCode =
  | "gaps_may_stretch" // some supporting nights span recording gaps of 3 h+
  | "few_nights"
  | "few_days"
  | "shared_with_home" // work-time spent mostly at home: may work from home
  | "irregular" // the place wins but not by much
  | "night_shift_possible"; // more weekday-daytime at "home" than nights: routine may be inverted

export interface PlaceFinding extends LatLng {
  /** How far the guess may be off, metres. */
  radiusM: number;
  confidence: Confidence;
  /** 0-1, how strongly the evidence points here. */
  score: number;
  evidence: {
    /** Nights (home) or weekdays (work) with at least 2 h / 1 h there. */
    count: number;
    /** Of all nights / weekdays with any data. */
    outOf: number;
    /** Share of night-time or work-time hours observed at this place. */
    share: number;
    hours: number;
    firstSeen: number;
    lastSeen: number;
    /** Typical local arrival and departure, minutes after midnight. */
    typicalArrive: number | null;
    typicalLeave: number | null;
    gappyNights: number;
  };
  caveats: CaveatCode[];
}

export interface Trips {
  homeToWork: number;
  workToHome: number;
  /** Median local minute-of-day they leave home on weekday commutes. */
  typicalLeaveHome: number | null;
  typicalLeaveWork: number | null;
  typicalDurationMin: number | null;
}

export interface BusiestDay {
  /** 0 = Monday. */
  weekday: number;
  /** Median km travelled on that weekday. */
  typicalKm: number;
  date: string;
  km: number;
  kmByWeekday: number[];
}

export interface NightAway extends LatLng {
  night: string;
  kmFromHome: number;
}

export interface Predictability {
  /** Share of held-out hours where "usual place for this hour of week" was right. */
  accuracy: number;
  /** Always guessing the single most common place. */
  baseline: number;
  trainDays: number;
  testDays: number;
  testHours: number;
}

export interface Report {
  userId: string | null;
  summary: {
    days: number;
    firstDay: string | null;
    lastDay: string | null;
    fixes: number;
    stays: number;
    places: number;
    /** Share of the covered period that sits in recording gaps of 3 h+. */
    gapShare: number;
  };
  home: PlaceFinding | null;
  work: PlaceFinding | null;
  /** A routine pattern that changes how the findings should be read. */
  routine: "night_shift" | "works_from_home" | null;
  /** Labels the file itself contains, such as Google's "HOME". These are not guesses. */
  labels: FileLabel[];
  trips: Trips | null;
  busiestDay: BusiestDay | null;
  nightsAway: { count: number; nightsWithData: number; nights: NightAway[] };
  furthest: (LatLng & { kmFromHome: number; day: string; fromHome: boolean }) | null;
  predictability: Predictability | { insufficient: "too_few_days" | "too_few_hours" };
  warnings: Warning[];
}
