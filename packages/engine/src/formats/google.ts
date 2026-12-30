import { MINUTE } from "../time";
import { isSensitiveLabel, num } from "./coords";
import type { ParseSink } from "./sink";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

// ---------------------------------------------------------------------------
// Shared: the semantic segment shape used by both iPhone and Android exports.
// ---------------------------------------------------------------------------

function readSegment(el: unknown, sink: ParseSink, android: boolean): void {
  sink.stats.elements++;
  if (!isObj(el)) return sink.skip("unknown_element");
  const hintStart = android ? num(el.startTimeTimezoneUtcOffsetMinutes) : null;
  const hintEnd = android ? num(el.endTimeTimezoneUtcOffsetMinutes) : null;
  const start = sink.time(el.startTime, hintStart);
  const end = sink.time(el.endTime, hintEnd ?? hintStart) ?? start;

  if (isObj(el.visit)) {
    if (!start || !end) return sink.skip("missing_time");
    const top = isObj(el.visit.topCandidate) ? el.visit.topCandidate : {};
    const p = sink.coord(top.placeLocation);
    if (!p) return;
    const label = str(top.semanticType);
    const placeId = str(top.placeID) ?? str(top.placeId);
    sink.stay(null, {
      ...p,
      start: start.t,
      end: Math.max(start.t, end.t),
      off: start.off,
      ...(end.off !== start.off ? { endOff: end.off } : {}),
      source: "file",
      ...(placeId ? { placeId } : {}),
      ...(label ? { label } : {}),
    });
    if (isSensitiveLabel(label)) sink.addLabel({ ...p, label, userId: null, ...(placeId ? { placeId } : {}) });
    return;
  }

  if (isObj(el.activity)) {
    if (!start || !end) return sink.skip("missing_time");
    const from = sink.coord(el.activity.start);
    const to = from ? sink.coord(el.activity.end) : null;
    if (!from || !to) return;
    const top = isObj(el.activity.topCandidate) ? el.activity.topCandidate : {};
    const distanceM = num(el.activity.distanceMeters);
    const mode = str(top.type);
    sink.move(null, {
      start: start.t,
      end: Math.max(start.t, end.t),
      off: start.off,
      from,
      to,
      ...(distanceM !== null ? { distanceM } : {}),
      ...(mode ? { mode } : {}),
    });
    return;
  }

  if (Array.isArray(el.timelinePath)) {
    for (const pt of el.timelinePath) {
      if (!isObj(pt)) {
        sink.skip("unknown_element");
        continue;
      }
      let when: { t: number; off: number } | null = null;
      if (pt.time != null) when = sink.time(pt.time, hintStart);
      else if (start) {
        const mins = num(pt.durationMinutesOffsetFromStartTime);
        if (mins !== null) when = { t: start.t + mins * MINUTE, off: start.off };
      }
      if (!when) {
        sink.skip("missing_time");
        continue;
      }
      const p = sink.coord(pt.point);
      if (p) sink.fix(null, when.t, when.off, p);
    }
    return;
  }

  // Memories (trip summaries) carry no coordinates of their own.
  if (isObj(el.timelineMemory)) return;
  sink.skip("unknown_element");
}

/** iPhone export: a top-level list of segments. */
export function readIos(_key: string | null, el: unknown, sink: ParseSink): void {
  readSegment(el, sink, false);
}

/** Android export: { semanticSegments, rawSignals, userLocationProfile }. */
export function readAndroid(key: string | null, el: unknown, sink: ParseSink): void {
  if (key === "semanticSegments") return readSegment(el, sink, true);
  if (key === "rawSignals") {
    sink.stats.hasRawSignals = true;
    sink.stats.elements++;
    if (!isObj(el)) return sink.skip("unknown_element");
    if (!isObj(el.position)) return; // wifiScan / activityRecord: no fix of their own
    const when = sink.time(el.position.timestamp);
    if (!when) return sink.skip("missing_time");
    const p = sink.coord(el.position.LatLng ?? el.position.latLng);
    if (p) sink.fix(null, when.t, when.off, p);
    return;
  }
  if (key === "userLocationProfile") {
    sink.stats.hasProfile = true;
    if (!isObj(el) || !Array.isArray(el.frequentPlaces)) return;
    for (const fp of el.frequentPlaces) {
      if (!isObj(fp)) continue;
      const label = str(fp.label);
      const p = sink.coord(fp.placeLocation);
      if (!p || !isSensitiveLabel(label)) continue;
      const placeId = str(fp.placeId);
      sink.addLabel({ ...p, label, userId: null, ...(placeId ? { placeId } : {}) });
    }
  }
}

/** Takeout Records.json: { locations: [...] }. */
export function readRecords(key: string | null, el: unknown, sink: ParseSink): void {
  if (key !== "locations") return;
  sink.stats.elements++;
  if (!isObj(el)) return sink.skip("unknown_element");
  const when = sink.time(el.timestamp ?? el.timestampMs);
  if (!when) return sink.skip("missing_time");
  const p = sink.coord(el);
  if (p) sink.fix(null, when.t, when.off, p);
}

/** Takeout Semantic Location History: { timelineObjects: [...] }. */
export function readSemantic(key: string | null, el: unknown, sink: ParseSink): void {
  if (key !== "timelineObjects") return;
  sink.stats.elements++;
  if (!isObj(el)) return sink.skip("unknown_element");
  if (isObj(el.placeVisit)) {
    const v = el.placeVisit;
    const d = isObj(v.duration) ? v.duration : {};
    const start = sink.time(d.startTimestamp ?? d.startTimestampMs);
    const end = sink.time(d.endTimestamp ?? d.endTimestampMs) ?? start;
    if (!start || !end) return sink.skip("missing_time");
    const loc = isObj(v.location) ? v.location : {};
    const p = sink.coord(loc.latitudeE7 != null ? loc : { latE7: v.centerLatE7, lngE7: v.centerLngE7 });
    if (!p) return;
    const label = str(loc.semanticType);
    const placeId = str(loc.placeId);
    sink.stay(null, {
      ...p,
      start: start.t,
      end: Math.max(start.t, end.t),
      off: start.off,
      ...(end.off !== start.off ? { endOff: end.off } : {}),
      source: "file",
      ...(placeId ? { placeId } : {}),
      ...(label ? { label } : {}),
    });
    if (isSensitiveLabel(label)) sink.addLabel({ ...p, label, userId: null, ...(placeId ? { placeId } : {}) });
    return;
  }
  if (isObj(el.activitySegment)) {
    const a = el.activitySegment;
    const d = isObj(a.duration) ? a.duration : {};
    const start = sink.time(d.startTimestamp ?? d.startTimestampMs);
    const end = sink.time(d.endTimestamp ?? d.endTimestampMs) ?? start;
    if (!start || !end) return sink.skip("missing_time");
    const from = sink.coord(a.startLocation);
    const to = from ? sink.coord(a.endLocation) : null;
    if (!from || !to) return;
    const distanceM = num(a.distance);
    const mode = str(a.activityType);
    sink.move(null, {
      start: start.t,
      end: Math.max(start.t, end.t),
      off: start.off,
      from,
      to,
      ...(distanceM !== null ? { distanceM } : {}),
      ...(mode ? { mode } : {}),
    });
    const raw = isObj(a.simplifiedRawPath) && Array.isArray(a.simplifiedRawPath.points) ? a.simplifiedRawPath.points : [];
    for (const pt of raw) {
      if (!isObj(pt)) continue;
      const when = sink.time(pt.timestamp ?? pt.timestampMs);
      if (!when) {
        sink.skip("missing_time");
        continue;
      }
      const q = sink.coord(pt);
      if (q) sink.fix(null, when.t, when.off, q);
    }
    return;
  }
  sink.skip("unknown_element");
}
