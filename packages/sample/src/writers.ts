/**
 * Write invented people in the same shapes the real exports use. Field
 * names follow Google's iPhone / Android Timeline exports and Takeout.
 */
import type { Person, SimFix, SimMove, SimStay } from "./simulate";
import { isoWithOffset } from "./util";

const geo = (lat: number, lng: number) => `geo:${lat.toFixed(6)},${lng.toFixed(6)}`;
const deg = (lat: number, lng: number) => `${lat.toFixed(7)}°, ${lng.toFixed(7)}°`;
const e7 = (v: number) => Math.round(v * 1e7);
const utc = (t: number) => new Date(t).toISOString();

type Item = { t: number; kind: "stay"; s: SimStay } | { t: number; kind: "move"; m: SimMove };

function timeline(p: Person): Item[] {
  return [
    ...p.stays.map((s) => ({ t: s.start, kind: "stay" as const, s })),
    ...p.moves.map((m) => ({ t: m.start, kind: "move" as const, m })),
  ].sort((a, b) => a.t - b.t);
}

/** Group fixes into windows of up to 2 hours, as the Timeline exports do. */
function windows(fixes: SimFix[]): SimFix[][] {
  const out: SimFix[][] = [];
  let cur: SimFix[] = [];
  for (const f of fixes) {
    if (cur.length && f.t - cur[0]!.t > 2 * 3_600_000) {
      out.push(cur);
      cur = [];
    }
    cur.push(f);
  }
  if (cur.length) out.push(cur);
  return out;
}

const SEM_IOS = { home: "Home", work: "Work", other: "Unknown", hotel: "Unknown", client: "Unknown" } as const;
const SEM_ANDROID = { home: "HOME", work: "WORK", other: "UNKNOWN", hotel: "UNKNOWN", client: "UNKNOWN" } as const;
const MODE_ANDROID = { walking: "WALKING", in_passenger_vehicle: "IN_PASSENGER_VEHICLE", flying: "FLYING" } as const;

/** iPhone: a top-level list; numbers as strings; "geo:lat,lng". */
export function toIos(p: Person): string {
  const segs: unknown[] = [];
  for (const it of timeline(p)) {
    if (it.kind === "stay") {
      const s = it.s;
      segs.push({
        endTime: isoWithOffset(s.end, s.off),
        startTime: isoWithOffset(s.start, s.off),
        visit: {
          hierarchyLevel: "0",
          topCandidate: { probability: "0.87", semanticType: SEM_IOS[s.place.kind], placeID: s.place.id, placeLocation: geo((s.shown ?? s.place).lat, (s.shown ?? s.place).lng) },
          probability: "0.92",
        },
      });
    } else {
      const m = it.m;
      segs.push({
        endTime: isoWithOffset(m.end, m.off),
        startTime: isoWithOffset(m.start, m.off),
        activity: {
          probability: "0.95",
          end: geo(m.to.lat, m.to.lng),
          topCandidate: { type: m.mode === "flying" ? "flying" : m.mode === "walking" ? "walking" : "in passenger vehicle", probability: "0.81" },
          distanceMeters: "0",
          start: geo(m.from.lat, m.from.lng),
        },
      });
    }
  }
  for (const w of windows(p.fixes)) {
    const s = w[0]!;
    const e = w[w.length - 1]!;
    segs.push({
      endTime: isoWithOffset(e.t, e.off),
      startTime: isoWithOffset(s.t, s.off),
      timelinePath: w.map((f) => ({ point: geo(f.lat, f.lng), durationMinutesOffsetFromStartTime: String(Math.round((f.t - s.t) / 60_000)) })),
    });
  }
  segs.sort((a, b) => ((a as { startTime: string }).startTime < (b as { startTime: string }).startTime ? -1 : 1));
  return JSON.stringify(segs, null, 2);
}

/** Android: semanticSegments, rawSignals (incl. Wi-Fi scans), userLocationProfile. */
export function toAndroid(p: Person): string {
  const semanticSegments: unknown[] = [];
  for (const it of timeline(p)) {
    if (it.kind === "stay") {
      const s = it.s;
      semanticSegments.push({
        startTime: isoWithOffset(s.start, s.off),
        endTime: isoWithOffset(s.end, s.off),
        startTimeTimezoneUtcOffsetMinutes: s.off,
        endTimeTimezoneUtcOffsetMinutes: s.off,
        visit: {
          hierarchyLevel: 0,
          probability: 0.9,
          topCandidate: { placeId: s.place.id, semanticType: SEM_ANDROID[s.place.kind], probability: 0.8, placeLocation: { latLng: deg((s.shown ?? s.place).lat, (s.shown ?? s.place).lng) } },
        },
      });
    } else {
      const m = it.m;
      semanticSegments.push({
        startTime: isoWithOffset(m.start, m.off),
        endTime: isoWithOffset(m.end, m.off),
        startTimeTimezoneUtcOffsetMinutes: m.off,
        endTimeTimezoneUtcOffsetMinutes: m.off,
        activity: {
          start: { latLng: deg(m.from.lat, m.from.lng) },
          end: { latLng: deg(m.to.lat, m.to.lng) },
          distanceMeters: 0,
          probability: 0.97,
          topCandidate: { type: MODE_ANDROID[m.mode], probability: 0.9 },
        },
      });
    }
  }
  for (const w of windows(p.fixes)) {
    const s = w[0]!;
    const e = w[w.length - 1]!;
    semanticSegments.push({
      startTime: isoWithOffset(s.t, s.off),
      endTime: isoWithOffset(e.t, e.off),
      timelinePath: w.map((f) => ({ point: deg(f.lat, f.lng), time: isoWithOffset(f.t, f.off) })),
    });
  }
  semanticSegments.sort((a, b) => ((a as { startTime: string }).startTime < (b as { startTime: string }).startTime ? -1 : 1));

  const rawSignals: unknown[] = [];
  p.fixes.forEach((f, i) => {
    if (i % 3 !== 0) return;
    rawSignals.push({
      position: { LatLng: deg(f.lat, f.lng), accuracyMeters: f.acc, altitudeMeters: 210, source: "WIFI", timestamp: isoWithOffset(f.t, f.off), speedMetersPerSecond: 0 },
    });
    if (i % 30 === 0) {
      rawSignals.push({
        wifiScan: { deliveryTime: isoWithOffset(f.t, f.off), devicesRecords: [{ mac: 100000000000 + i, rawRssi: -60 }] },
      });
    }
  });

  const work = p.stays.find((s) => s.place.kind === "work")?.place;
  const home = p.stays.find((s) => s.place.kind === "home")?.place;
  const userLocationProfile = {
    frequentPlaces: [
      ...(home ? [{ placeId: home.id, placeLocation: deg(home.lat, home.lng), label: "HOME" }] : []),
      ...(work ? [{ placeId: work.id, placeLocation: deg(work.lat, work.lng), label: "WORK" }] : []),
    ],
    persona: { travelModeAffinities: [{ mode: "IN_PASSENGER_VEHICLE", affinity: 0.6 }] },
  };
  return JSON.stringify({ semanticSegments, rawSignals, userLocationProfile }, null, 2);
}

/** Takeout Records.json: E7 integers, UTC timestamps, no local offset. */
export function toRecords(p: Person): string {
  return JSON.stringify(
    {
      locations: p.fixes.map((f) => ({
        latitudeE7: e7(f.lat),
        longitudeE7: e7(f.lng),
        accuracy: f.acc,
        source: "WIFI",
        deviceTag: 424242,
        timestamp: utc(f.t),
      })),
    },
    null,
    1,
  );
}

const SEM_TAKEOUT = { home: "TYPE_HOME", work: "TYPE_WORK", other: "TYPE_UNKNOWN", hotel: "TYPE_UNKNOWN", client: "TYPE_UNKNOWN" } as const;

/** Takeout Semantic Location History: placeVisit / activitySegment. */
export function toSemantic(p: Person): string {
  const timelineObjects = timeline(p).map((it) => {
    if (it.kind === "stay") {
      const s = it.s;
      return {
        placeVisit: {
          location: {
            latitudeE7: e7((s.shown ?? s.place).lat),
            longitudeE7: e7((s.shown ?? s.place).lng),
            placeId: s.place.id,
            address: `${s.place.name} (invented sample)`,
            name: s.place.name,
            semanticType: SEM_TAKEOUT[s.place.kind],
            sourceInfo: { deviceTag: 424242 },
            locationConfidence: 88.5,
          },
          duration: { startTimestamp: utc(s.start), endTimestamp: utc(s.end) },
          placeConfidence: "HIGH_CONFIDENCE",
          centerLatE7: e7((s.shown ?? s.place).lat),
          centerLngE7: e7((s.shown ?? s.place).lng),
          editConfirmationStatus: "NOT_CONFIRMED",
        },
      };
    }
    const m = it.m;
    const pts = p.fixes.filter((f) => f.t > m.start && f.t < m.end);
    return {
      activitySegment: {
        startLocation: { latitudeE7: e7(m.from.lat), longitudeE7: e7(m.from.lng) },
        endLocation: { latitudeE7: e7(m.to.lat), longitudeE7: e7(m.to.lng) },
        duration: { startTimestamp: utc(m.start), endTimestamp: utc(m.end) },
        activityType: MODE_ANDROID[m.mode],
        confidence: "HIGH",
        waypointPath: { waypoints: pts.filter((_, i) => i % 3 === 0).map((f) => ({ latE7: e7(f.lat), lngE7: e7(f.lng) })) },
        simplifiedRawPath: { points: pts.map((f) => ({ latE7: e7(f.lat), lngE7: e7(f.lng), accuracyMeters: f.acc, timestamp: utc(f.t) })) },
      },
    };
  });
  return JSON.stringify({ timelineObjects }, null, 2);
}

/** GPX 1.1 track, one segment per local day. Times are UTC, as GPX requires. */
export function toGpx(p: Person): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="whereleak sample generator (invented person)" xmlns="http://www.topografix.com/GPX/1/1">',
    "<trk><name>Invented person</name>",
  ];
  let day = "";
  for (const f of p.fixes) {
    const d = new Date(f.t + f.off * 60_000).toISOString().slice(0, 10);
    if (d !== day) {
      if (day) lines.push("</trkseg>");
      lines.push("<trkseg>");
      day = d;
    }
    lines.push(`<trkpt lat="${f.lat.toFixed(6)}" lon="${f.lng.toFixed(6)}"><ele>210</ele><time>${utc(f.t)}</time></trkpt>`);
  }
  if (day) lines.push("</trkseg>");
  lines.push("</trk>", "</gpx>");
  return lines.join("\n") + "\n";
}

/** CSV for companies: many people in one file, timestamps with local offset. */
export function toCsv(people: Person[]): string {
  const rows = ["user_id,timestamp,lat,lng"];
  for (const p of people) for (const f of p.fixes) rows.push(`${p.id},${isoWithOffset(f.t, f.off)},${f.lat.toFixed(6)},${f.lng.toFixed(6)}`);
  return rows.join("\n") + "\n";
}

export const WRITERS = {
  "google-ios": toIos,
  "google-android": toAndroid,
  "google-records": toRecords,
  "google-semantic": toSemantic,
  gpx: toGpx,
  csv: (p: Person) => toCsv([p]),
} as const;

export type SampleFormat = keyof typeof WRITERS;
