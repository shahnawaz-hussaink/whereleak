import { distance } from "../geo";
import { DAY, HOUR, MINUTE, dayKey, localParts } from "../time";
import type { Confidence, Dataset, FileLabel, ParseResult, Stay, Warning } from "../types";
import { clusterStays, countedNights, countedWorkDays, type Place } from "./places";
import type { BusiestDay, CaveatCode, NightAway, PlaceFinding, Predictability, Report, Trips } from "./report";
import { staysFor } from "./stays";

export interface AnalyseOptions {
  clusterRadiusM?: number;
  /** Held-out share for the predictability test: every Nth day is held out. */
  holdOutEvery?: number;
}

/** Analyse every person in a parsed file. */
export function analyseAll(r: ParseResult, opts: AnalyseOptions = {}): Report[] {
  return r.datasets.map((d) =>
    analyse(
      d,
      r.labels.filter((l) => l.userId === d.userId),
      r.warnings,
      opts,
    ),
  );
}

export function analyse(d: Dataset, labels: FileLabel[] = [], baseWarnings: Warning[] = [], opts: AnalyseOptions = {}): Report {
  const stays = staysFor(d);
  const places = clusterStays(stays, opts.clusterRadiusM ?? 300);
  const placeOfStay = new Int32Array(stays.length).fill(-1);
  for (const p of places) for (const i of p.stayIdx) placeOfStay[i] = p.id;

  const summary = summarise(d, stays.length, places.length);
  const warnings: Warning[] = [...baseWarnings];
  if (summary.gapShare > 0.3) warnings.push({ code: "long_gaps", values: { percent: Math.round(summary.gapShare * 100) } });
  if (summary.days < 7) warnings.push({ code: "little_data", values: { days: summary.days } });

  const found = findHome(places, stays);
  const { homePlace, inverted } = found;
  let home = found.home;
  // When the routine looks inverted (night shifts), the night place is likely work.
  const { work, workPlace, worksFromHome } = inverted
    ? { work: placeFinding(inverted, stays, "work", places, "low", ["night_shift_possible"]), workPlace: inverted, worksFromHome: false }
    : findWork(places, stays, homePlace);
  if (home && inverted) home = { ...home, caveats: [...new Set<CaveatCode>([...home.caveats, "night_shift_possible"])] };

  return {
    userId: d.userId,
    summary,
    home,
    work,
    routine: inverted ? "night_shift" : worksFromHome ? "works_from_home" : null,
    labels,
    trips: homePlace && workPlace ? trips(stays, placeOfStay, homePlace.id, workPlace.id) : null,
    busiestDay: busiest(d),
    nightsAway: nightsAway(places, homePlace),
    furthest: furthest(d, home),
    predictability: predictability(stays, placeOfStay, d, opts.holdOutEvery ?? 4),
    warnings,
  };
}

// ---------------------------------------------------------------------------

function summarise(d: Dataset, stays: number, places: number): Report["summary"] {
  const f = d.fixes;
  const days = new Set<string>();
  let gapMs = 0;
  for (let i = 0; i < f.n; i++) {
    days.add(dayKey(f.t[i]!, f.off[i]!));
    if (i > 0) {
      const g = f.t[i]! - f.t[i - 1]!;
      if (g >= 3 * HOUR) gapMs += g;
    }
  }
  const span = f.n > 1 ? f.t[f.n - 1]! - f.t[0]! : 0;
  const sorted = [...days].sort();
  return {
    days: days.size,
    firstDay: sorted[0] ?? null,
    lastDay: sorted[sorted.length - 1] ?? null,
    fixes: f.n,
    stays,
    places,
    gapShare: span > 0 ? gapMs / span : 0,
  };
}

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** Median clock time where values may wrap past midnight (evening arrivals). */
function medianClock(mins: number[], wrapBefore: number): number | null {
  const m = median(mins.map((x) => (x < wrapBefore ? x + 1440 : x)));
  return m === null ? null : Math.round(m) % 1440;
}

function minuteOfDay(t: number, off: number): number {
  return localParts(t, off).minuteOfDay;
}

function confidenceFor(count: number, share: number, high: [number, number], medium: [number, number]): Confidence {
  if (count >= high[0] && share >= high[1]) return "high";
  if (count >= medium[0] && share >= medium[1]) return "medium";
  return "low";
}

function lower(c: Confidence): Confidence {
  return c === "high" ? "medium" : "low";
}

function placeFinding(
  p: Place,
  stays: Stay[],
  kind: "home" | "work",
  places: Place[],
  confidence: Confidence,
  caveats: CaveatCode[],
): PlaceFinding {
  const isHome = kind === "home";
  const c = isHome ? p.nightCentre : p.workCentre;
  const centre = c.w > 0 ? { lat: c.lat / c.w, lng: c.lng / c.w } : { lat: p.lat, lng: p.lng };
  const counted = isHome ? countedNights(p) : countedWorkDays(p);
  const allKeys = new Set<string>();
  for (const q of places) for (const k of (isHome ? q.nights : q.workDays).keys()) allKeys.add(k);
  const total = places.reduce((s, q) => s + (isHome ? q.nightMs : q.workMs), 0);
  const ms = isHome ? p.nightMs : p.workMs;
  const share = total > 0 ? ms / total : 0;

  // Spread of supporting stays gives an honest radius.
  let sq = 0;
  let sw = 0;
  const arrive: number[] = [];
  const leave: number[] = [];
  for (const i of p.stayIdx) {
    const s = stays[i]!;
    const w = s.end - s.start;
    sq += distance(centre.lat, centre.lng, s.lat, s.lng) ** 2 * w;
    sw += w;
    if (isHome) {
      if (w >= 5 * HOUR) {
        arrive.push(minuteOfDay(s.start, s.off));
        leave.push(minuteOfDay(s.end, s.endOff ?? s.off));
      }
    } else if (localParts(s.start, s.off).weekday < 5 && w >= HOUR) {
      arrive.push(minuteOfDay(s.start, s.off));
      leave.push(minuteOfDay(s.end, s.endOff ?? s.off));
    }
  }
  const rms = sw > 0 ? Math.sqrt(sq / sw) : 0;
  return {
    ...centre,
    radiusM: Math.round(Math.min(300, Math.max(50, rms * 2))),
    confidence,
    score: Math.round(share * Math.min(1, counted.length / 10) * 100) / 100,
    evidence: {
      count: counted.length,
      outOf: allKeys.size,
      share: Math.round(share * 100) / 100,
      hours: Math.round(ms / HOUR),
      firstSeen: p.firstSeen,
      lastSeen: p.lastSeen,
      typicalArrive: isHome ? medianClock(arrive, 12 * 60) : medianClock(arrive, 0),
      typicalLeave: isHome ? medianClock(leave, 0) : medianClock(leave, 0),
      gappyNights: isHome ? p.gappyNights.size : 0,
    },
    caveats,
  };
}

function findHome(places: Place[], stays: Stay[]): { home: PlaceFinding | null; homePlace: Place | null; inverted: Place | null } {
  const candidates = places.filter((p) => countedNights(p).length >= 3).sort((a, b) => b.nightMs - a.nightMs);
  let best = candidates[0];
  if (!best) return { home: null, homePlace: null, inverted: null };

  // Night-shift check: people sleep at home on their nights off, whichever
  // nights those are. A "home" never used on two evenings of the week, while
  // used on the other five, looks like a night workplace.
  let inverted: Place | null = null;
  const nights = countedNights(best);
  const byEvening = new Array<number>(7).fill(0);
  for (const k of nights) byEvening[(new Date(k + "T00:00:00Z").getUTCDay() + 6) % 7]!++;
  const asc = [...byEvening].sort((a, b) => a - b);
  const rare = asc[0]! + asc[1]!;
  const usual = asc.slice(2).reduce((a, b) => a + b, 0);
  if (nights.length >= 5 && rare <= 0.1 * usual) {
    const alt = places
      .filter((p) => p !== best && distance(p.lat, p.lng, best!.lat, best!.lng) > 300)
      .sort((a, b) => b.totalMs - a.totalMs)[0];
    if (alt && alt.totalMs > best.totalMs) {
      inverted = best;
      best = alt;
    }
  }

  const counted = countedNights(best).length;
  const total = places.reduce((s, q) => s + q.nightMs, 0);
  const share = total > 0 ? best.nightMs / total : 0;
  let confidence = confidenceFor(counted, share, [10, 0.6], [5, 0.4]);
  const caveats: CaveatCode[] = [];
  if (best.gappyNights.size > 0) caveats.push("gaps_may_stretch");
  if (best.gappyNights.size > counted / 2) confidence = lower(confidence);
  if (counted < 5) caveats.push("few_nights");
  const second = candidates.find((p) => p !== best);
  if (second && second.nightMs > 0.6 * best.nightMs) {
    caveats.push("irregular");
    confidence = lower(confidence);
  }
  if (inverted) confidence = "low";
  return { home: placeFinding(best, stays, "home", places, confidence, caveats), homePlace: best, inverted };
}

function findWork(
  places: Place[],
  stays: Stay[],
  home: Place | null,
): { work: PlaceFinding | null; workPlace: Place | null; worksFromHome: boolean } {
  const candidates = places
    .filter((p) => p !== home && countedWorkDays(p).length >= 2)
    .filter((p) => !home || distance(p.lat, p.lng, home.lat, home.lng) > 300)
    .sort((a, b) => b.workMs - a.workMs);
  const best = candidates[0];
  const homeDays = home ? countedWorkDays(home).length : 0;
  if (!best) return { work: null, workPlace: null, worksFromHome: homeDays >= 4 };
  const counted = countedWorkDays(best).length;
  const weekdaysWithData = new Set<string>();
  for (const q of places) for (const k of q.workDays.keys()) weekdaysWithData.add(k);
  // Mostly at home on weekday daytime, and this place only now and then:
  // more likely an occasional spot (a café) than a workplace.
  if (home && home.workMs > best.workMs && counted < 0.4 * weekdaysWithData.size) {
    return { work: null, workPlace: null, worksFromHome: true };
  }
  const total = places.reduce((s, q) => s + q.workMs, 0);
  const share = total > 0 ? best.workMs / total : 0;
  let confidence = confidenceFor(counted, share, [10, 0.5], [4, 0.3]);
  const caveats: CaveatCode[] = [];
  if (counted < 4) caveats.push("few_days");
  if (home && home.workMs > best.workMs) {
    caveats.push("shared_with_home");
    confidence = "low";
  }
  const second = candidates[1];
  if (second && second.workMs > 0.6 * best.workMs) {
    caveats.push("irregular");
    confidence = lower(confidence);
  }
  return { work: placeFinding(best, stays, "work", places, confidence, caveats), workPlace: best, worksFromHome: false };
}

function trips(stays: Stay[], placeOf: Int32Array, homeId: number, workId: number): Trips {
  let homeToWork = 0;
  let workToHome = 0;
  const leaveHome: number[] = [];
  const leaveWork: number[] = [];
  const dur: number[] = [];
  for (let i = 1; i < stays.length; i++) {
    const a = stays[i - 1]!;
    const b = stays[i]!;
    const gap = b.start - a.end;
    if (gap < 0 || gap > 3 * HOUR) continue;
    const pa = placeOf[i - 1];
    const pb = placeOf[i];
    const weekday = localParts(a.end, a.off).weekday < 5;
    if (pa === homeId && pb === workId) {
      homeToWork++;
      if (weekday) leaveHome.push(minuteOfDay(a.end, a.off));
      dur.push(gap / MINUTE);
    } else if (pa === workId && pb === homeId) {
      workToHome++;
      if (weekday) leaveWork.push(minuteOfDay(a.end, a.off));
      dur.push(gap / MINUTE);
    }
  }
  const m = median(dur);
  return {
    homeToWork,
    workToHome,
    typicalLeaveHome: medianClock(leaveHome, 0),
    typicalLeaveWork: medianClock(leaveWork, 0),
    typicalDurationMin: m === null ? null : Math.round(m),
  };
}

function busiest(d: Dataset): BusiestDay | null {
  const f = d.fixes;
  if (f.n < 2) return null;
  const km = new Map<string, number>();
  for (let i = 0; i < f.n; i++) {
    const k = dayKey(f.t[i]!, f.off[i]!);
    if (!km.has(k)) km.set(k, 0);
    if (i === 0) continue;
    const dt = (f.t[i]! - f.t[i - 1]!) / HOUR;
    const dm = distance(f.lat[i - 1]!, f.lng[i - 1]!, f.lat[i]!, f.lng[i]!);
    // Ignore jumps faster than 300 km/h (GPS glitches, flights).
    if (dt > 0 && dm / 1000 / dt <= 300) km.set(k, km.get(k)! + dm / 1000);
  }
  // Median per weekday, so one long holiday drive doesn't make "Sunday" look busy.
  const perDay: number[][] = Array.from({ length: 7 }, () => []);
  let bestDate = "";
  let bestKm = -1;
  for (const [k, v] of km) {
    const wd = (new Date(k + "T00:00:00Z").getUTCDay() + 6) % 7;
    perDay[wd]!.push(v);
    if (v > bestKm) {
      bestKm = v;
      bestDate = k;
    }
  }
  const avg = perDay.map((xs) => median(xs) ?? 0);
  let wd = 0;
  for (let i = 1; i < 7; i++) if (avg[i]! > avg[wd]!) wd = i;
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { weekday: wd, typicalKm: r1(avg[wd]!), date: bestDate, km: r1(bestKm), kmByWeekday: avg.map(r1) };
}

function nightsAway(places: Place[], home: Place | null): Report["nightsAway"] {
  const byNight = new Map<string, { place: Place; ms: number; total: number }>();
  for (const p of places) {
    for (const [k, ms] of p.nights) {
      const cur = byNight.get(k);
      if (!cur) byNight.set(k, { place: p, ms, total: ms });
      else {
        cur.total += ms;
        if (ms > cur.ms) {
          cur.place = p;
          cur.ms = ms;
        }
      }
    }
  }
  const nights: NightAway[] = [];
  let withData = 0;
  for (const [k, v] of [...byNight].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (v.total < 3 * HOUR) continue;
    withData++;
    if (!home || v.place === home || v.ms < 3 * HOUR) continue;
    const km = distance(v.place.lat, v.place.lng, home.lat, home.lng) / 1000;
    if (km < 1) continue;
    nights.push({ night: k, lat: v.place.lat, lng: v.place.lng, kmFromHome: Math.round(km * 10) / 10 });
  }
  return { count: nights.length, nightsWithData: withData, nights };
}

function furthest(d: Dataset, home: PlaceFinding | null): Report["furthest"] {
  const f = d.fixes;
  if (f.n === 0) return null;
  const ref = home ?? { lat: f.lat[0]!, lng: f.lng[0]! };
  let best = 0;
  let bi = 0;
  for (let i = 0; i < f.n; i++) {
    const m = distance(ref.lat, ref.lng, f.lat[i]!, f.lng[i]!);
    if (m > best) {
      best = m;
      bi = i;
    }
  }
  return {
    lat: f.lat[bi]!,
    lng: f.lng[bi]!,
    kmFromHome: Math.round(best / 100) / 10,
    day: dayKey(f.t[bi]!, f.off[bi]!),
    fromHome: home !== null,
  };
}

/**
 * How often "the usual place for this hour of the week" is right, measured
 * on days the model never saw (every Nth day is held out).
 */
function predictability(stays: Stay[], placeOf: Int32Array, d: Dataset, every: number): Report["predictability"] {
  const slots = new Map<number, { place: number; ms: number }>();
  for (let i = 0; i < stays.length; i++) {
    const s = stays[i]!;
    const pid = placeOf[i]!;
    let t = s.start;
    while (t < s.end) {
      const local = t + s.off * MINUTE;
      const slot = Math.floor(local / HOUR);
      const segEnd = Math.min(s.end, (slot + 1) * HOUR - s.off * MINUTE);
      const ms = segEnd - t;
      const cur = slots.get(slot);
      if (ms >= 30 * MINUTE && (!cur || ms > cur.ms)) slots.set(slot, { place: pid, ms });
      t = segEnd;
    }
  }
  const f = d.fixes;
  for (let i = 0; i < f.n; i++) {
    const slot = Math.floor((f.t[i]! + f.off[i]! * MINUTE) / HOUR);
    if (!slots.has(slot)) slots.set(slot, { place: -1, ms: 0 }); // on the move / somewhere brief
  }

  const days = [...new Set([...slots.keys()].map((s) => Math.floor(s / 24)))].sort((a, b) => a - b);
  if (days.length < 14) return { insufficient: "too_few_days" };
  const testDays = new Set(days.filter((_, i) => i % every === every - 1));

  const train = Array.from({ length: 168 }, () => new Map<number, number>());
  const overall = new Map<number, number>();
  const test: { how: number; place: number }[] = [];
  for (const [slot, v] of slots) {
    const day = Math.floor(slot / 24);
    // Epoch day 0 (1970-01-01) was a Thursday; Monday = 0.
    const how = ((((day + 3) % 7) + 7) % 7) * 24 + (((slot % 24) + 24) % 24);
    if (testDays.has(day)) test.push({ how, place: v.place });
    else {
      train[how]!.set(v.place, (train[how]!.get(v.place) ?? 0) + 1);
      overall.set(v.place, (overall.get(v.place) ?? 0) + 1);
    }
  }
  if (test.length < 48) return { insufficient: "too_few_hours" };
  const argmax = (m: Map<number, number>) => {
    let best = -2;
    let bc = -1;
    for (const [k, c] of m) if (c > bc) { best = k; bc = c; }
    return best;
  };
  const fallback = argmax(overall);
  let right = 0;
  let base = 0;
  for (const s of test) {
    const guess = train[s.how]!.size > 0 ? argmax(train[s.how]!) : fallback;
    if (guess === s.place) right++;
    if (fallback === s.place) base++;
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const p: Predictability = {
    accuracy: r2(right / test.length),
    baseline: r2(base / test.length),
    trainDays: days.length - testDays.size,
    testDays: testDays.size,
    testHours: test.length,
  };
  return p;
}

export const _internal = { median, medianClock, DAY };
