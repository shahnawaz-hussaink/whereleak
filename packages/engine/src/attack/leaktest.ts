import { analyse } from "../analyse/analyse";
import type { PlaceFinding } from "../analyse/report";
import { dayKey } from "../time";
import type { Confidence, Dataset, ParseResult } from "../types";
import { ATTACK_IDS, CLOSE_M, FOUND_M, runAttacks, type AttackId, type Verdict } from "./attacks";

/**
 * A company's leak test: across many users, how often can a stranger find
 * where each one lives or works? Results carry counts and shares only, never
 * a coordinate, so they can be stored and shared.
 *
 * - "single" mode (one file): a place counts as exposed when whereleak finds
 *   it with medium or high confidence. Nothing checks it against the truth.
 * - "compare" mode (original and masked): the places found in the original
 *   are the targets; each of the six attacks runs on the masked copy, and a
 *   place counts as exposed when any attack lands within 150 m of it.
 */
export type LeakMode = "single" | "compare";
export type PlaceKind = "home" | "work";

export interface LeakPlace {
  /** Single mode: the confidence of the finding, if any. */
  confidence: Confidence | null;
  /** Compare mode: the worst verdict across attacks on the masked copy. */
  verdict: Verdict | null;
  /** Compare mode: the closest any attack got, metres (rounded to 10 m); null if none guessed. */
  bestErrorM: number | null;
  exposed: boolean;
}

export interface LeakUser {
  userId: string | null;
  fixes: number;
  days: number;
  /** Compare mode: the user is in the original but has no data left in the masked copy. */
  removed: boolean;
  /** null: there was no such place to look for (single mode: none found; compare mode: none in the original). */
  home: LeakPlace | null;
  work: LeakPlace | null;
}

export interface LeakTotals {
  /** Users for whom there was a place to look for. */
  eligible: number;
  /** Of those, how many were exposed (found within 150 m, or found with medium/high confidence). */
  exposed: number;
  /** Compare mode: narrowed to within 500 m but not 150 m. */
  close: number;
  /** exposed / users, 0-1 (users with no such place count as not exposed). */
  share: number;
}

export interface LeakTestResult {
  mode: LeakMode;
  users: number;
  home: LeakTotals;
  work: LeakTotals;
  /** Compare mode: homes each attack found within 150 m. */
  byAttack: Record<AttackId, number> | null;
  /** Compare mode: users with no data left in the masked copy. */
  removedUsers: number;
  foundM: number;
  closeM: number;
  rows: LeakUser[];
}

const EXPOSED_CONFIDENCE: Confidence[] = ["high", "medium"];
const ORDER: Verdict[] = ["found", "close", "missed", "nothing"];

function days(d: Dataset): number {
  const s = new Set<string>();
  for (let i = 0; i < d.fixes.n; i++) s.add(dayKey(d.fixes.t[i]!, d.fixes.off[i]!));
  return s.size;
}

const single = (p: PlaceFinding | null): LeakPlace | null =>
  p ? { confidence: p.confidence, verdict: null, bestErrorM: null, exposed: EXPOSED_CONFIDENCE.includes(p.confidence) } : null;

function totals(rows: LeakUser[], kind: PlaceKind): LeakTotals {
  const places = rows.map((r) => r[kind]).filter((p): p is LeakPlace => p !== null);
  const exposed = places.filter((p) => p.exposed).length;
  return {
    eligible: places.length,
    exposed,
    close: places.filter((p) => p.verdict === "close").length,
    share: rows.length ? exposed / rows.length : 0,
  };
}

/** Run the leak test. Pass `original` for compare mode. */
export function leakTest(masked: ParseResult, original?: ParseResult): LeakTestResult {
  const rows: LeakUser[] = [];
  const byAttack = original ? (Object.fromEntries(ATTACK_IDS.map((id) => [id, 0])) as Record<AttackId, number>) : null;

  if (!original) {
    for (const d of masked.datasets) {
      const r = analyse(d, masked.labels.filter((l) => l.userId === d.userId));
      rows.push({ userId: d.userId, fixes: d.fixes.n, days: days(d), removed: false, home: single(r.home), work: single(r.work) });
    }
  } else {
    for (const o of original.datasets) {
      const target = analyse(o, original.labels.filter((l) => l.userId === o.userId));
      const m = masked.datasets.find((d) => d.userId === o.userId) ?? null;
      const labels = masked.labels.filter((l) => l.userId === o.userId);
      const removed = !m || m.fixes.n === 0;
      const place = (p: PlaceFinding | null, kind: PlaceKind): LeakPlace | null => {
        if (!p) return null;
        if (removed) return { confidence: null, verdict: "nothing", bestErrorM: null, exposed: false };
        const attacks = runAttacks(m, labels, p, kind);
        const errs = attacks.map((a) => a.errorM).filter((e): e is number => e !== null);
        const verdict = attacks.reduce<Verdict>((w, a) => (ORDER.indexOf(a.verdict) < ORDER.indexOf(w) ? a.verdict : w), "nothing");
        if (kind === "home" && byAttack) for (const a of attacks) if (a.verdict === "found") byAttack[a.id]++;
        return { confidence: null, verdict, bestErrorM: errs.length ? Math.round(Math.min(...errs) / 10) * 10 : null, exposed: verdict === "found" };
      };
      rows.push({
        userId: o.userId,
        fixes: m?.fixes.n ?? 0,
        days: m ? days(m) : 0,
        removed,
        home: place(target.home, "home"),
        work: place(target.work, "work"),
      });
    }
  }

  return {
    mode: original ? "compare" : "single",
    users: rows.length,
    home: totals(rows, "home"),
    work: totals(rows, "work"),
    byAttack,
    removedUsers: rows.filter((r) => r.removed).length,
    foundM: FOUND_M,
    closeM: CLOSE_M,
    rows,
  };
}

/** The result without per-user rows: what the API stores. */
export function leakSummary(r: LeakTestResult): Omit<LeakTestResult, "rows"> {
  return { mode: r.mode, users: r.users, home: r.home, work: r.work, byAttack: r.byAttack, removedUsers: r.removedUsers, foundM: r.foundM, closeM: r.closeM };
}
