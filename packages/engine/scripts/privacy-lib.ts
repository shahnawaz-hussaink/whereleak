/**
 * Privacy harness: clean invented people's files with a given set of
 * options, attack the result, and count what each attack still finds.
 */
import { WRITERS, simulate, type Persona, type SampleFormat } from "@whereleak/sample";
import { analyseAll } from "../src/analyse/analyse";
import type { AttackId, Verdict } from "../src/attack/attacks";
import { evaluateCleaning } from "../src/attack/evaluate";
import { cleanString } from "../src/clean/cleaner";
import { planHoles, suggestPlaces, type CleanOptions } from "../src/clean/plan";
import { parseString } from "../src/parse";
import { seededRandom } from "../src/random";

export type Config = Omit<CleanOptions, "places" | "timeZone">;

export interface PrivacyRow {
  attack: AttackId;
  found: number;
  close: number;
  missed: number;
  nothing: number;
  medianErrorM: number | null;
}

export interface PrivacyResult {
  people: number;
  /** Share of people whose home some attack still found within 150 m. */
  homeFoundByAny: number;
  /** Within 500 m. */
  homeCloseByAny: number;
  before: { homeFoundByAny: number };
  rows: PrivacyRow[];
  usefulness: { fixesKept: number; daysKept: number; distanceKept: number; score: number };
}

const FORMATS: SampleFormat[] = ["google-android", "google-ios", "google-records", "google-semantic", "gpx", "csv"];

export function runPrivacy(n: number, config: Config, opts: { seed?: number; persona?: Persona } = {}): PrivacyResult {
  const tally = new Map<AttackId, { v: Record<Verdict, number>; errs: number[] }>();
  let foundAny = 0;
  let closeAny = 0;
  let beforeFound = 0;
  const use = { fixesKept: 0, daysKept: 0, distanceKept: 0, score: 0 };
  for (let i = 0; i < n; i++) {
    const seed = (opts.seed ?? 1) + i;
    const p = simulate({ seed, persona: opts.persona ?? "office" });
    const fmt = FORMATS[i % FORMATS.length]!;
    const text = WRITERS[fmt](p);
    const orig = parseString(text, { timeZone: p.zone });
    const places = suggestPlaces(analyseAll(orig));
    const holes = planHoles(places, seededRandom(seed * 31), config.shiftFraction ?? 0.6, config.radiusJitter ?? 0.6);
    const { output } = cleanString(text, holes, { ...config, places, timeZone: p.zone });
    const cleaned = parseString(output, { timeZone: p.zone });
    const ev = evaluateCleaning(orig, cleaned, {
      targets: new Map([[null, { home: p.truth.home, work: p.truth.work }]]),
      precisionDecimals: config.precisionDecimals ?? null,
      blurMinutes: config.blurMinutes ?? 0,
    });
    const u = ev.users[0]!;
    if (u.home!.verdict === "found") foundAny++;
    if (u.home!.verdict === "found" || u.home!.verdict === "close") closeAny++;
    if (u.before.home!.verdict === "found") beforeFound++;
    for (const a of u.home!.attacks) {
      const t = tally.get(a.id) ?? { v: { found: 0, close: 0, missed: 0, nothing: 0 }, errs: [] };
      t.v[a.verdict]++;
      if (a.errorM !== null) t.errs.push(a.errorM);
      tally.set(a.id, t);
    }
    use.fixesKept += u.usefulness.fixesKept / n;
    use.daysKept += u.usefulness.daysKept / n;
    use.distanceKept += u.usefulness.distanceKept / n;
    use.score += u.usefulness.score / n;
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    people: n,
    homeFoundByAny: r2(foundAny / n),
    homeCloseByAny: r2(closeAny / n),
    before: { homeFoundByAny: r2(beforeFound / n) },
    rows: [...tally].map(([attack, t]) => {
      const s = [...t.errs].sort((a, b) => a - b);
      return { attack, ...t.v, medianErrorM: s.length ? s[s.length >> 1]! : null };
    }),
    usefulness: { fixesKept: r2(use.fixesKept), daysKept: r2(use.daysKept), distanceKept: r2(use.distanceKept), score: r2(use.score) },
  };
}

export const CONFIGS: Record<string, Config> = {
  "hole only, fixed size": { radiusJitter: 0 },
  "hole (default)": {},
  "hole + overnight": { removeOvernight: true },
  "hole + overnight + 60 min blur + 3 decimals": { removeOvernight: true, blurMinutes: 60, precisionDecimals: 3 },
};
