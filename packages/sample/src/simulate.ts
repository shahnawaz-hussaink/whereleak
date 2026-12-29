import { CITIES, type City, type Landmark } from "./landmarks";
import { between, fakePlaceId, gauss, jitter, metres, offset, pick, rng, wallToUtc, zoneOffset, type Rng } from "./util";

export type Persona = "office" | "student" | "hybrid" | "remote" | "night_shift" | "traveller" | "sparse" | "london";

/** Personas the 95% accuracy target is measured on. The others are reported, not targeted. */
export const REGULAR_PERSONAS: Persona[] = ["office", "student", "hybrid", "traveller", "sparse", "london"];

export interface Place extends Landmark {
  id: string;
  kind: "home" | "work" | "other" | "hotel" | "client";
}

export interface SimStay {
  place: Place;
  start: number; // UTC ms
  end: number;
  off: number; // minutes
  /** Where the file says they were, if Google snapped the visit to the wrong nearby place. */
  shown?: { lat: number; lng: number };
}

export interface SimMove {
  from: Place;
  to: Place;
  start: number;
  end: number;
  off: number;
  mode: "walking" | "in_passenger_vehicle" | "flying";
}

export interface SimFix {
  t: number;
  off: number;
  lat: number;
  lng: number;
  acc: number;
}

export interface Truth {
  home: { lat: number; lng: number; name: string };
  work: { lat: number; lng: number; name: string } | null;
  /** Nights (named by the evening's local date) spent away from home. */
  nightsAway: string[];
}

export interface Person {
  id: string;
  persona: Persona;
  city: string;
  zone: string;
  truth: Truth;
  stays: SimStay[];
  moves: SimMove[];
  fixes: SimFix[];
}

export interface SimOptions {
  seed: number;
  persona: Persona;
  /** First local day (Monday recommended). Default 2026-02-02, which puts London's DST change inside 8 weeks. */
  startDate?: string;
  days?: number;
}

const MIN = 60_000;
const HOUR = 3_600_000;

/** Agenda item: be at `place` until local wall time `until` (ms, wall read as UTC). */
interface Step {
  place: Place;
  until: number;
}

function placeOf(l: Landmark, kind: Place["kind"]): Place {
  return { ...l, id: fakePlaceId(l.name), kind };
}

/** Pick distinct landmarks at least `minM` apart. */
function pickApart(r: Rng, from: Landmark[], n: number, minM: number): Landmark[] {
  for (let attempt = 0; attempt < 200; attempt++) {
    const shuffled = [...from].sort(() => r() - 0.5);
    const out: Landmark[] = [];
    for (const l of shuffled) {
      if (out.every((o) => metres(o.lat, o.lng, l.lat, l.lng) >= minM)) out.push(l);
      if (out.length === n) return out;
    }
  }
  throw new Error("Not enough landmarks far enough apart");
}

export function simulate(opts: SimOptions): Person {
  const r = rng(opts.seed * 7919 + 17);
  const persona = opts.persona;
  const city: City =
    persona === "london" ? CITIES.find((c) => c.id === "london")! : pick(r, CITIES.filter((c) => c.id !== "london"));
  const zone = city.zone;
  const [homeL, workL, o1, o2] = pickApart(r, city.landmarks, 4, 2000);
  const home = placeOf(homeL!, "home");
  const work = placeOf(workL!, "work");
  const others = [placeOf(o1!, "other"), placeOf(o2!, "other")];
  const away = pick(r, CITIES.filter((c) => c.id !== city.id && c.zone === zone));
  const [hotelL, clientL] = pickApart(r, away?.landmarks ?? city.landmarks, 2, 2000);
  const hotel = placeOf(hotelL!, "hotel");
  const client = placeOf(clientL!, "client");

  const days = opts.days ?? 56;
  const start = Date.parse((opts.startDate ?? "2026-02-02") + "T00:00:00Z"); // local wall midnight, read as UTC
  const at = (day: number, h: number, sd = 0) => start + day * 24 * HOUR + (h + (sd ? gauss(r) * sd : 0)) * HOUR;

  // Business trips for the traveller: 3 trips of 2-3 nights (Mon-Wed/Thu).
  const tripDays = new Set<number>();
  if (persona === "traveller") {
    for (const w of [1, 4, 6]) {
      const n = 2 + Math.floor(r() * 2);
      for (let k = 0; k < n; k++) tripDays.add(w * 7 + k);
    }
  }

  // A week's holiday in another city for some people (not night shifts; London has no same-zone city here).
  const holidayDays = new Set<number>();
  if (persona !== "night_shift" && away && r() < 0.3) for (let k = 21; k < 28; k++) holidayDays.add(k);
  const [holidayL] = pickApart(r, away?.landmarks ?? city.landmarks, 1, 0);
  const holiday = placeOf(holidayL!, "hotel");

  const agenda: Step[] = [];
  const nightsAway: string[] = [];
  /** Some Friday/Saturday nights at a friend's or partner's place. */
  const maybeNightOut = (day: number) => {
    const wd = day % 7;
    if ((wd === 4 || wd === 5) && r() < 0.12 && !tripDays.has(day + 1) && !holidayDays.has(day + 1)) {
      agenda.push({ place: others[1]!, until: at(day + 1, 10, 0.5) });
      nightsAway.push(isoDay(start + day * 24 * HOUR));
    }
  };
  const outing = (day: number, place: Place, fromH: number, hours: number) => {
    agenda.push({ place: home, until: at(day, fromH, 0.5) });
    agenda.push({ place, until: at(day, fromH + hours, 0.3) });
  };

  for (let day = 0; day < days; day++) {
    const weekday = day % 7; // start is a Monday
    const weekend = weekday >= 5;

    if (persona === "night_shift") {
      // Works Mon-Fri nights 22:00-06:00; sleeps at home by day.
      if (r() < 0.4) outing(day, pick(r, others), 16, 1);
      if (!weekend) {
        agenda.push({ place: home, until: at(day, 21.25, 0.15) });
        agenda.push({ place: work, until: at(day + 1, 6.25, 0.15) });
      } else if (r() < 0.5) outing(day, pick(r, others), 19, 2);
      continue;
    }

    if (holidayDays.has(day)) {
      if (!holidayDays.has(day - 1)) agenda.push({ place: home, until: at(day, 9, 0.5) });
      if (holidayDays.has(day + 1)) {
        agenda.push({ place: holiday, until: at(day + 1, 10, 0.5) });
        nightsAway.push(isoDay(start + day * 24 * HOUR));
      } else agenda.push({ place: holiday, until: at(day, 14, 0.5) });
      continue;
    }

    if (tripDays.has(day)) {
      const first = !tripDays.has(day - 1);
      if (first) agenda.push({ place: home, until: at(day, 6.5, 0.3) });
      else agenda.push({ place: hotel, until: at(day, 8.75, 0.3) });
      agenda.push({ place: client, until: at(day, 18, 0.5) });
      // Stay over if the trip continues tomorrow; otherwise fly home this evening.
      if (tripDays.has(day + 1)) {
        agenda.push({ place: hotel, until: at(day + 1, 8.75, 0.3) });
        nightsAway.push(isoDay(start + day * 24 * HOUR));
      }
      continue;
    }

    const homeDay = persona === "remote" || (persona === "hybrid" && (weekday === 1 || weekday === 3));
    if (weekend || homeDay) {
      if (homeDay && !weekend && r() < 0.3) outing(day, pick(r, others), 10.5, 2.5);
      if (weekend && r() < 0.6) outing(day, pick(r, others), 11 + r() * 3, 2 + r() * 2);
      if (weekend && r() < 0.3) outing(day, pick(r, others), 19, 2);
      maybeNightOut(day);
      continue;
    }

    // Weekday commuters: office, student, traveller (non-trip days), sparse, london.
    const isStudent = persona === "student";
    agenda.push({ place: home, until: at(day, isStudent ? 8.25 : 8.6, 0.35) });
    agenda.push({ place: work, until: at(day, isStudent ? 15.5 : 18.1, 0.6) });
    if (r() < 0.3) agenda.push({ place: pick(r, others), until: at(day, isStudent ? 17 : 19.4, 0.3) });
    maybeNightOut(day);
  }
  agenda.push({ place: home, until: at(days, 0) });

  return build(r, opts.seed, persona, city.id, zone, agenda, { home, work: persona === "remote" ? null : work, nightsAway }, persona === "sparse");
}

function isoDay(wall: number): string {
  return new Date(wall).toISOString().slice(0, 10);
}

/** Turn the agenda into stays, moves and noisy GPS fixes. */
function build(
  r: Rng,
  seed: number,
  persona: Persona,
  city: string,
  zone: string,
  agenda: Step[],
  t: { home: Place; work: Place | null; nightsAway: string[] },
  sparse: boolean,
): Person {
  const stays: SimStay[] = [];
  const moves: SimMove[] = [];
  let cur = agenda[0]!.place;
  let arrived = wallToUtc(zone, agenda[0]!.until - 8 * HOUR);
  for (let i = 0; i < agenda.length; i++) {
    const step = agenda[i]!;
    if (step.place !== cur) {
      // Travel from cur to step.place, leaving now.
      const dM = metres(cur.lat, cur.lng, step.place.lat, step.place.lng);
      const flying = dM > 150_000;
      const durMs = flying ? 2.5 * HOUR : Math.max(10 * MIN, (dM / (22_000 / 60)) * MIN * between(r, 0.85, 1.3));
      const leave = arrived;
      const reach = leave + durMs;
      moves.push({ from: cur, to: step.place, start: leave, end: reach, off: zoneOffset(zone, leave), mode: flying ? "flying" : dM < 1500 ? "walking" : "in_passenger_vehicle" });
      cur = step.place;
      arrived = reach;
    }
    const until = wallToUtc(zone, step.until);
    if (until > arrived + 5 * MIN) {
      const last = stays[stays.length - 1];
      if (last && last.place === cur && arrived - last.end < MIN) last.end = until;
      else {
        // About 5% of visits get snapped by Google to the wrong place 200-600 m away.
        const wrong = r() < 0.05;
        const a = r() * 2 * Math.PI;
        const d = between(r, 200, 600);
        stays.push({
          place: cur,
          start: arrived,
          end: until,
          off: zoneOffset(zone, arrived),
          ...(wrong ? { shown: offset(cur.lat, cur.lng, Math.cos(a) * d, Math.sin(a) * d) } : {}),
        });
      }
      arrived = until;
    }
  }

  const fixes = sampleFixes(r, stays, moves, zone, sparse);

  // Missing days (phone off, app paused): remove fixes, stays and moves on them.
  const missingDays = new Set<string>();
  const first = stays[0]?.start ?? 0;
  const last = stays[stays.length - 1]?.end ?? 0;
  for (let d = first; d < last; d += 24 * HOUR) if (r() < (sparse ? 0.3 : 0.03)) missingDays.add(localDay(d, zone));
  const keep = (tt: number) => !missingDays.has(localDay(tt, zone));

  return {
    id: `invented-${persona}-${seed}`,
    persona,
    city,
    zone,
    truth: {
      home: { lat: t.home.lat, lng: t.home.lng, name: t.home.name },
      work: t.work ? { lat: t.work.lat, lng: t.work.lng, name: t.work.name } : null,
      nightsAway: t.nightsAway,
    },
    stays: stays.filter((s) => keep(s.start)),
    moves: moves.filter((m) => keep(m.start)),
    fixes: fixes.filter((f) => keep(f.t)),
  };
}

function localDay(t: number, zone: string): string {
  return new Date(t + zoneOffset(zone, t) * MIN).toISOString().slice(0, 10);
}

function sampleFixes(r: Rng, stays: SimStay[], moves: SimMove[], zone: string, sparse: boolean): SimFix[] {
  const out: SimFix[] = [];
  const push = (t: number, p: { lat: number; lng: number }, sigma: number) => {
    let j = jitter(r, p, sigma);
    // About 1% of fixes are wild jumps of 1-5 km (bad Wi-Fi or cell positioning).
    if (r() < 0.01) {
      const a = r() * 2 * Math.PI;
      const d = between(r, 1000, 5000);
      j = offset(j.lat, j.lng, Math.cos(a) * d, Math.sin(a) * d);
    }
    out.push({ t: Math.round(t), off: zoneOffset(zone, t), lat: j.lat, lng: j.lng, acc: Math.round(sigma * between(r, 1, 2)) });
  };
  for (const s of stays) {
    let t = s.start;
    while (t <= s.end) {
      // Indoors at home, positions drift more.
      push(t, s.place, s.place.kind === "home" ? 35 : 18);
      const localH = new Date(t + zoneOffset(zone, t) * MIN).getUTCHours();
      const night = localH >= 23 || localH < 6;
      let step = sparse ? between(r, 60, 180) * MIN : night ? between(r, 30, 90) * MIN : between(r, 8, 20) * MIN;
      // Occasional recording gaps of 2-6 hours.
      if (r() < 0.02) step += between(r, 2, 6) * HOUR;
      // Phone left still overnight: sometimes nothing until morning.
      if (night && r() < 0.15) step += between(r, 3, 5) * HOUR;
      t += step;
    }
    if (out.length && out[out.length - 1]!.t < s.end) push(s.end, s.place, 18);
  }
  for (const m of moves) {
    if (m.mode === "flying") continue; // no fixes in the air
    const step = (sparse ? 20 : between(r, 1, 2)) * MIN;
    for (let t = m.start + step; t < m.end; t += step) {
      const f = (t - m.start) / (m.end - m.start);
      push(t, { lat: m.from.lat + (m.to.lat - m.from.lat) * f, lng: m.from.lng + (m.to.lng - m.from.lng) * f }, 12);
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** A mixed crowd of invented people, `n` per persona. */
export function crowd(
  perPersona: number,
  seed = 1,
  personas: Persona[] = ["office", "student", "hybrid", "remote", "night_shift", "traveller", "sparse", "london"],
  days = 56,
): Person[] {
  const out: Person[] = [];
  let s = seed;
  for (const p of personas) for (let i = 0; i < perPersona; i++) out.push(simulate({ seed: s++, persona: p, days }));
  return out;
}
