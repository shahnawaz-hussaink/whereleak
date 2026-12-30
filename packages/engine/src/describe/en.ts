/**
 * English wording. Every guess is phrased as a guess ("likely", "probably").
 * A Hindi catalogue can implement the same interface (see hi.ts).
 */
import type { CaveatCode } from "../analyse/report";
import type { AttackId, Verdict } from "../attack/attacks";
import type { Confidence, WarningCode } from "../types";

export interface Subject {
  /** "they" for the invented example, "you" for the person's own file. */
  they: string;
  their: string;
  /** "spend" vs "spends" etc.: verb agreement for they/you is the same in English. */
}

export const THEY: Subject = { they: "they", their: "their" };
export const YOU: Subject = { they: "you", their: "your" };

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function clock(mins: number | null): string {
  if (mins === null) return "unknown";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${ap}` : `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}

export const confidenceWord: Record<Confidence, string> = {
  high: "high confidence",
  medium: "medium confidence",
  low: "low confidence: treat as a weak guess",
};

export const caveatText: Record<CaveatCode, (s: Subject) => string> = {
  gaps_may_stretch: () => "Some of these nights include recording gaps of 3 hours or more, so a stay may look longer than it was.",
  few_nights: () => "Based on only a few nights.",
  few_days: () => "Based on only a few days.",
  shared_with_home: (s) => `${cap(s.they)} spend more weekday daytime at home than here, so this may be an occasional place, not a workplace.`,
  irregular: () => "Another place comes close, so this guess could be the wrong one of two.",
  night_shift_possible: (s) => `${cap(s.their)} routine looks inverted (busy at night, resting by day). This may be night-shift work, which makes these guesses less certain.`,
};

export const warningText: Record<WarningCode, (v: Record<string, string | number>) => string> = {
  time_zone_assumed: (v) => `The file has no time zone for some records, so ${v.zone} was assumed. Times of day may be off if that's wrong.`,
  file_truncated: () => "The file seems to end early (it may be cut off). What was readable has been used.",
  records_skipped: (v) => `${v.count} records were skipped because they were broken or incomplete.`,
  long_gaps: (v) => `About ${v.percent}% of the period has no recordings for 3 hours or more at a time. Findings may be stretched over the gaps.`,
  little_data: (v) => `Only ${v.days} days of data, so findings are weak.`,
  multiple_users: (v) => `This file holds ${v.count} different people.`,
};

export const attackName: Record<AttackId, string> = {
  rerun_finder: "Run the home finder again",
  hole_edge: "Look for the edge of the removed circle",
  night_edges: "Last point before and first point after each night",
  rim_projection: "Extend vanishing trips by the default circle size",
  trip_ends: "Where trips most often start and stop",
  labels_left: "Labels and place IDs still in the file",
};

export const verdictText: Record<Verdict, (m: number | null) => string> = {
  found: (m) => `Still found, about ${m} m away`,
  close: (m) => `Narrowed to about ${m} m: a few streets`,
  missed: (m) => `Guess is ${m !== null ? (m / 1000).toFixed(1) + " km" : "far"} off`,
  nothing: () => "Found nothing",
};

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export { cap };
