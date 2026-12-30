import type { Report } from "../analyse/report";
import { formatIso } from "../time";
import { THEY, WEEKDAYS, cap, caveatText, clock, confidenceWord, warningText, type Subject } from "./en";

export interface Finding {
  id: "home" | "work" | "labels" | "routine" | "busiest" | "nights_away" | "furthest" | "predictability";
  title: string;
  /** The guess, stated as a guess. */
  statement: string;
  evidence: string[];
  caveats: string[];
  confidence?: string;
}

/** Turn a report into plain-English findings, in the order a stranger would learn them. */
export function describeReport(r: Report, s: Subject = THEY): Finding[] {
  const out: Finding[] = [];
  const day = (t: number) => formatIso(t, 0).slice(0, 10);

  if (r.labels.length > 0) {
    out.push({
      id: "labels",
      title: "The file names places outright",
      statement: `The file itself labels ${r.labels.length} place${r.labels.length === 1 ? "" : "s"} as ${[...new Set(r.labels.map((l) => l.label))].join(", ")}. This is not a guess: anyone with the file can read it.`,
      evidence: [],
      caveats: [],
    });
  }

  if (r.home) {
    const e = r.home.evidence;
    out.push({
      id: "home",
      title: "Likely home",
      statement: `${cap(s.they)} probably live within about ${r.home.radiusM} m of this spot.`,
      evidence: [
        `${e.count} of ${e.outOf} nights with data were spent here (${Math.round(e.share * 100)}% of night-time hours, 10 pm to 6 am).`,
        `Usually arrives around ${clock(e.typicalArrive)} and leaves around ${clock(e.typicalLeave)}.`,
        `Seen from ${day(e.firstSeen)} to ${day(e.lastSeen)}.`,
      ],
      caveats: r.home.caveats.map((c) => caveatText[c](s)),
      confidence: confidenceWord[r.home.confidence],
    });
  } else {
    out.push({
      id: "home",
      title: "Likely home",
      statement: "No place had enough nights (at least 3) to guess a home.",
      evidence: [],
      caveats: [],
    });
  }

  if (r.work) {
    const e = r.work.evidence;
    out.push({
      id: "work",
      title: "Likely work or study",
      statement: `${cap(s.they)} probably work or study within about ${r.work.radiusM} m of this spot.`,
      evidence: [
        `Seen here on ${e.count} weekdays between 10 am and 6 pm (${Math.round(e.share * 100)}% of those hours).`,
        `Usually arrives around ${clock(e.typicalArrive)} and leaves around ${clock(e.typicalLeave)}.`,
      ],
      caveats: r.work.caveats.map((c) => caveatText[c](s)),
      confidence: confidenceWord[r.work.confidence],
    });
  }

  if (!r.work && r.routine === "works_from_home") {
    out.push({
      id: "work",
      title: "Likely work or study",
      statement: `${cap(s.they)} probably work from home: most weekday daytime is spent at the likely home, and no other place is visited regularly.`,
      evidence: [],
      caveats: [],
    });
  }

  if (r.trips && r.trips.homeToWork + r.trips.workToHome > 0) {
    const t = r.trips;
    out.push({
      id: "routine",
      title: "Daily routine",
      statement: `${cap(s.they)} probably leave home around ${clock(t.typicalLeaveHome)} and leave work around ${clock(t.typicalLeaveWork)}.`,
      evidence: [
        `${t.homeToWork} trips from likely home to likely work, ${t.workToHome} back.`,
        t.typicalDurationMin !== null ? `A typical trip takes about ${t.typicalDurationMin} minutes.` : "",
      ].filter(Boolean),
      caveats: [],
    });
  }

  if (r.busiestDay) {
    const b = r.busiestDay;
    out.push({
      id: "busiest",
      title: "Busiest day",
      statement: `${WEEKDAYS[b.weekday]}s look busiest: about ${b.typicalKm} km of travel on a typical ${WEEKDAYS[b.weekday]}.`,
      evidence: [`The single busiest day was ${b.date}, with about ${b.km} km.`],
      caveats: [],
    });
  }

  out.push({
    id: "nights_away",
    title: "Nights away",
    statement:
      r.nightsAway.count === 0
        ? `No nights away from the likely home were found.`
        : `${cap(s.they)} spent about ${r.nightsAway.count} night${r.nightsAway.count === 1 ? "" : "s"} away from the likely home.`,
    evidence: [
      `Out of ${r.nightsAway.nightsWithData} nights with enough data.`,
      ...r.nightsAway.nights.slice(0, 5).map((n) => `Night of ${n.night}: about ${n.kmFromHome} km from home.`),
    ],
    caveats: [],
  });

  if (r.furthest) {
    out.push({
      id: "furthest",
      title: "Furthest point",
      statement: `The furthest point is about ${r.furthest.kmFromHome} km from ${r.furthest.fromHome ? "the likely home" : "the first recorded point"}, on ${r.furthest.day}.`,
      evidence: [],
      caveats: [],
    });
  }

  const p = r.predictability;
  if ("accuracy" in p) {
    out.push({
      id: "predictability",
      title: "How predictable",
      statement: `Guessing "${s.their} usual place for this hour of the week" was right ${Math.round(p.accuracy * 100)}% of the time.`,
      evidence: [
        `Tested on ${p.testDays} days held back from the ${p.trainDays} days used to learn the pattern (${p.testHours} hours).`,
        `Always guessing the single most common place would be right ${Math.round(p.baseline * 100)}% of the time.`,
      ],
      caveats: [],
    });
  } else {
    out.push({
      id: "predictability",
      title: "How predictable",
      statement: "Not enough days to test this fairly (needs at least 14).",
      evidence: [],
      caveats: [],
    });
  }
  return out;
}

export function describeWarnings(r: Report): string[] {
  return r.warnings.map((w) => warningText[w.code](w.values ?? {}));
}
