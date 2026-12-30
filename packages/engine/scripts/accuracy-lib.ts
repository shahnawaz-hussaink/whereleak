/**
 * Accuracy harness: invented people with known homes and workplaces, run
 * through the real file formats and the real parser, then scored.
 */
import { REGULAR_PERSONAS, WRITERS, crowd, type Persona, type Person, type SampleFormat } from "@whereleak/sample";
import { analyse } from "../src/analyse/analyse";
import { distance } from "../src/geo";
import { parseString } from "../src/parse";

export const HIT_M = 150;

export interface PersonScore {
  id: string;
  persona: Persona;
  format: SampleFormat;
  homeErrorM: number | null;
  workErrorM: number | null;
  /** Truth has no work, engine guessed one anyway. */
  falseWork: boolean;
  workConfidence: string | null;
  homeConfidence: string | null;
  ms: number;
}

const FORMATS = Object.keys(WRITERS) as SampleFormat[];

export function scorePerson(p: Person, format: SampleFormat): PersonScore {
  const t0 = performance.now();
  const text = WRITERS[format](p);
  const parsed = parseString(text, { timeZone: p.zone });
  const r = analyse(parsed.datasets[0]!);
  const ms = performance.now() - t0;
  const err = (a: { lat: number; lng: number } | null, b: { lat: number; lng: number } | null) =>
    a && b ? Math.round(distance(a.lat, a.lng, b.lat, b.lng)) : null;
  return {
    id: p.id,
    persona: p.persona,
    format,
    homeErrorM: err(r.home, p.truth.home),
    workErrorM: err(r.work, p.truth.work),
    falseWork: p.truth.work === null && r.work !== null,
    homeConfidence: r.home?.confidence ?? null,
    workConfidence: r.work?.confidence ?? null,
    ms,
  };
}

export function runCrowd(perPersona: number, seed = 1): PersonScore[] {
  const people = crowd(perPersona, seed);
  return people.map((p, i) => scorePerson(p, FORMATS[i % FORMATS.length]!));
}

export interface Summary {
  persona: Persona | "regular (target)";
  people: number;
  homeHit: number;
  workHit: number;
  /** Home guessed but more than 150 m off. */
  homeWrong: number;
  /** Work guessed but more than 150 m off (or guessed when there is none). */
  workWrong: number;
  noHome: number;
}

export function summarise(scores: PersonScore[]): Summary[] {
  const group = (name: Summary["persona"], xs: PersonScore[]): Summary => ({
    persona: name,
    people: xs.length,
    homeHit: xs.filter((s) => s.homeErrorM !== null && s.homeErrorM <= HIT_M).length / xs.length,
    workHit:
      xs.filter((s) => (s.persona === "remote" ? s.workErrorM === null && !s.falseWork : s.workErrorM !== null && s.workErrorM <= HIT_M)).length /
      xs.length,
    homeWrong: xs.filter((s) => s.homeErrorM !== null && s.homeErrorM > HIT_M).length,
    workWrong: xs.filter((s) => s.falseWork || (s.workErrorM !== null && s.workErrorM > HIT_M)).length,
    noHome: xs.filter((s) => s.homeErrorM === null).length,
  });
  const personas = [...new Set(scores.map((s) => s.persona))];
  return [
    ...personas.map((p) => group(p, scores.filter((s) => s.persona === p))),
    group("regular (target)", scores.filter((s) => REGULAR_PERSONAS.includes(s.persona))),
  ];
}
