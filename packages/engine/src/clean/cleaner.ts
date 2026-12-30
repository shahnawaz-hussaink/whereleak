import { num, parseCoord } from "../formats/coords";
import { CsvScanner, csvColumns, csvField, type CsvColumns } from "../formats/csv";
import { DETECT_BYTES, detectFormat } from "../formats/detect";
import { GpxScanner, escapeXml, type GpxEvent, type GpxPoint } from "../formats/gpx";
import { JsonElementScanner, type ScanEvent } from "../json/scanner";
import { FormatError } from "../parse";
import { DAY, MINUTE } from "../time";
import type { FormatId } from "../types";
import { CleanContext, isObj, type CleanStats } from "./context";
import type { CleanOptions, Hole } from "./plan";

type Obj = Record<string, unknown>;
type When = { t: number; off: number };

/** A visit or trip longer than this is a broken record, not a real one (as in ParseSink). */
const MAX_SPAN_MS = 31 * DAY;

/** The top-level arrays each object-rooted format is made of. Anything else is dropped. */
const KNOWN_ARRAYS: Partial<Record<FormatId, ReadonlySet<string>>> = {
  "google-android": new Set(["semanticSegments", "rawSignals"]),
  "google-records": new Set(["locations"]),
  "google-semantic": new Set(["timelineObjects"]),
};

/** GPX 1.1 order: waypoints, then routes, then tracks. */
const GPX_RANK = { wpt: 0, rtept: 1, trkpt: 2 } as const;

/**
 * Streams a file through the cleaning rules and writes a safer copy in the
 * same format. Push input chunks; collect the returned output strings.
 */
export class Cleaner {
  private readonly ctx: CleanContext;
  private format: FormatId | null;
  private head = "";
  private started = false;
  private json: JsonElementScanner | null = null;
  private gpx: GpxScanner | null = null;
  private csv: CsvScanner | null = null;
  private csvCols: CsvColumns | null = null;
  private csvHeader = false;
  // JSON writer state
  private wroteRoot = false;
  private firstTop = true;
  private firstElem = true;
  private droppingKey: string | null = null;
  private droppingAs: "androidExtras" | "unchecked" = "androidExtras";
  private openKeyArray = false;
  // GPX writer state
  private gpxContainer: "none" | "trk" | "rte" = "none";
  private gpxSegOpen = false;
  private gpxSegHasPoints = false;
  private gpxRank = 0;

  constructor(
    holes: Hole[],
    opts: CleanOptions,
    format?: FormatId,
    private readonly fileName?: string,
  ) {
    this.ctx = new CleanContext(holes, opts);
    this.format = format ?? null;
  }

  get stats(): CleanStats {
    return this.ctx.stats;
  }

  push(chunk: string): string {
    if (!this.started) {
      this.head += chunk;
      if (!this.format && this.head.length < DETECT_BYTES) return "";
      this.start();
      const h = this.head;
      this.head = "";
      return this.dispatch(h);
    }
    return this.dispatch(chunk);
  }

  finish(): string {
    let out = "";
    if (!this.started) {
      this.start();
      out += this.dispatch(this.head);
      this.head = "";
    }
    if (this.json) {
      out += this.onJson(this.json.end());
      if (this.json.rootKind === "[") out += this.wroteRoot ? "]" : "[]";
      else if (this.json.rootKind === "{") {
        if (!this.wroteRoot) out += "{";
        // A file cut off inside an array still gets a complete, valid copy.
        if (this.openKeyArray) out += "]";
        this.openKeyArray = false;
        out += "}";
      }
      out += "\n";
    } else if (this.gpx) {
      for (const e of this.gpx.end().events) out += this.onGpx(e);
      out += this.closeGpx();
    } else if (this.csv) {
      for (const r of this.csv.end()) out += this.onCsv(r);
    }
    return out;
  }

  private start(): void {
    this.started = true;
    if (!this.format) this.format = detectFormat(this.head, this.fileName);
    if (!this.format) throw new FormatError("unknown_format");
    if (this.format === "gpx") this.gpx = new GpxScanner();
    else if (this.format === "csv") this.csv = new CsvScanner();
    else this.json = new JsonElementScanner();
  }

  private dispatch(chunk: string): string {
    if (this.json) return this.onJson(this.json.feed(chunk));
    let out = "";
    if (this.gpx) for (const e of this.gpx.feed(chunk)) out += this.onGpx(e);
    else if (this.csv) for (const r of this.csv.feed(chunk)) out += this.onCsv(r);
    return out;
  }

  // ------------------------------------------------------------------ JSON

  private onJson(events: ScanEvent[]): string {
    let out = "";
    const json = this.json!;
    if (!this.wroteRoot && json.rootKind) {
      out += json.rootKind;
      this.wroteRoot = true;
    }
    for (const e of events) {
      if (e.type === "error") {
        this.ctx.stats.elementsIn++;
        continue;
      }
      if (e.type === "arrayStart") {
        const known = e.key !== null && KNOWN_ARRAYS[this.format!]?.has(e.key) === true;
        if (this.dropKey(e.key) || !known) {
          this.droppingKey = e.key;
          this.droppingAs = known ? "androidExtras" : "unchecked";
          continue;
        }
        out += (this.firstTop ? "" : ",") + JSON.stringify(e.key) + ":[";
        this.firstTop = false;
        this.firstElem = true;
        this.openKeyArray = true;
        continue;
      }
      if (e.type === "arrayEnd") {
        if (this.droppingKey === e.key) this.droppingKey = null;
        else {
          out += "]";
          this.openKeyArray = false;
        }
        continue;
      }
      // value
      if (e.inArray && this.droppingKey !== null) {
        this.ctx.stats.elementsIn++;
        this.ctx.stats.removed[this.droppingAs]++;
        continue;
      }
      if (!e.inArray) {
        // A plain top-level value. Only Android's userLocationProfile is known; the rest is dropped.
        if (this.dropKey(e.key) || (e.key === "userLocationProfile" && this.ctx.o.removeIds)) {
          this.ctx.stats.removed.androidExtras++;
          continue;
        }
        const kept = this.format === "google-android" && e.key === "userLocationProfile" ? this.cleanProfile(e.value) : null;
        if (kept === null) {
          if (this.format !== "google-android" || e.key !== "userLocationProfile") this.ctx.stats.removed.unchecked++;
          continue;
        }
        out += (this.firstTop ? "" : ",") + JSON.stringify(e.key) + ":" + JSON.stringify(kept);
        this.firstTop = false;
        continue;
      }
      this.ctx.stats.elementsIn++;
      const kept = this.cleanJsonElement(e.key, e.value);
      if (kept === null) continue;
      this.ctx.stats.elementsOut++;
      if (json.rootKind === "[") {
        out += (this.firstTop ? "" : ",") + JSON.stringify(kept);
        this.firstTop = false;
      } else {
        out += (this.firstElem ? "" : ",") + JSON.stringify(kept);
        this.firstElem = false;
      }
    }
    return out;
  }

  private dropKey(key: string | null): boolean {
    return this.format === "google-android" && this.ctx.o.stripAndroidExtras && (key === "rawSignals" || key === "userLocationProfile");
  }

  /** Fail closed: anything not recognised is dropped and counted, never copied unchecked. */
  private cleanJsonElement(key: string | null, el: unknown): unknown {
    if (isObj(el)) {
      if (this.format === "google-ios") return this.cleanSegment(el, false);
      if (this.format === "google-android" && key === "semanticSegments") return this.cleanSegment(el, true);
      if (this.format === "google-android" && key === "rawSignals") return this.cleanRawSignal(el);
      if (this.format === "google-records" && key === "locations") return this.cleanRecord(el);
      if (this.format === "google-semantic" && key === "timelineObjects") return this.cleanTimelineObject(el);
    }
    return this.unchecked();
  }

  private unchecked(): null {
    this.ctx.stats.removed.unchecked++;
    return null;
  }

  /** Android's userLocationProfile, kept only with removeIds off: holes and precision still apply. */
  private cleanProfile(v: unknown): unknown {
    const c = this.ctx;
    if (!isObj(v)) return this.unchecked();
    if (Array.isArray(v.frequentPlaces)) {
      v.frequentPlaces = v.frequentPlaces.filter((p) => {
        if (!c.anyInHole(p)) return true;
        c.stats.removed.inHole++;
        return false;
      });
    }
    if (c.anyInHole(v)) {
      c.stats.removed.inHole++;
      return null;
    }
    c.rewriteDeep(v);
    return v;
  }

  /** Should a visit (overlaps the night by an hour) or a trip (touches the night) go? */
  private atNight(start: When | null, end: When | null, isVisit: boolean): boolean {
    const c = this.ctx;
    if (!c.o.removeOvernight || !start || !end) return false;
    if (isVisit) return c.overlapsNight(start.t, end.t, start.off);
    return c.isNight(start.t, start.off) || c.isNight(end.t, end.off) || c.overlapsNight(start.t, end.t, start.off, 1);
  }

  private implausible(start: When | null, end: When | null): boolean {
    return start !== null && end !== null && Math.abs(end.t - start.t) > MAX_SPAN_MS;
  }

  /** One fix: drop for hole, night or thinning. Counts it either way. */
  private keepFix(p: { lat: number; lng: number }, when: When | null, stream: string, userId: string | null = null): boolean {
    const c = this.ctx;
    c.stats.fixesIn++;
    if (c.inHole(p, userId)) {
      c.stats.removed.inHole++;
      return false;
    }
    if (when && c.o.removeOvernight && c.isNight(when.t, when.off)) {
      c.stats.removed.overnight++;
      return false;
    }
    if (when && !c.keepThin(stream, when.t)) {
      c.stats.removed.thinned++;
      return false;
    }
    c.stats.fixesOut++;
    return true;
  }

  private cleanSegment(el: Obj, android: boolean): Obj | null {
    const c = this.ctx;
    const hint = android ? num(el.startTimeTimezoneUtcOffsetMinutes) : null;
    const start = c.time(el.startTime, hint);
    const endHint = android ? (num(el.endTimeTimezoneUtcOffsetMinutes) ?? hint) : null;
    const end = c.time(el.endTime, endHint) ?? start;
    if (this.implausible(start, end)) return this.unchecked();

    if (isObj(el.timelineMemory)) {
      // Memories summarise trips (destinations, distances). Drop them with identifiers.
      if (c.o.removeIds) {
        c.stats.removed.memories++;
        return null;
      }
      if (c.anyInHole(el)) {
        c.stats.removed.inHole++;
        return null;
      }
      c.rewriteDeep(el, hint);
      return el;
    }

    if (Array.isArray(el.timelinePath)) {
      const kept: unknown[] = [];
      for (const pt of el.timelinePath) {
        if (!isObj(pt)) continue;
        const p = parseCoord(pt.point);
        if (typeof p === "string") continue;
        let when = pt.time != null ? c.time(pt.time, hint) : null;
        if (!when && start) {
          const mins = num(pt.durationMinutesOffsetFromStartTime);
          if (mins !== null) when = { t: start.t + mins * MINUTE, off: start.off };
        }
        if (!this.keepFix(p, when, "path")) continue;
        if (c.o.blurMinutes > 0 && pt.durationMinutesOffsetFromStartTime != null) {
          const mins = num(pt.durationMinutesOffsetFromStartTime) ?? 0;
          const b = Math.round(mins / c.o.blurMinutes) * c.o.blurMinutes;
          pt.durationMinutesOffsetFromStartTime = typeof pt.durationMinutesOffsetFromStartTime === "string" ? String(b) : b;
        }
        kept.push(pt);
      }
      if (kept.length === 0) return null;
      el.timelinePath = kept;
      c.rewriteDeep(el, hint);
      return el;
    }

    if (!isObj(el.visit) && !isObj(el.activity)) return this.unchecked();

    // Visits and activities: drop the whole segment if any of its places is in a hole.
    c.stats.fixesIn++;
    if (c.anyInHole(el)) {
      c.stats.removed.inHole++;
      return null;
    }
    if (this.atNight(start, end, isObj(el.visit))) {
      c.stats.removed.overnight++;
      return null;
    }
    c.stats.fixesOut++;
    c.rewriteDeep(el, hint);
    return el;
  }

  private cleanRawSignal(el: Obj): Obj | null {
    const c = this.ctx;
    if (!isObj(el.position)) {
      // Activity guesses (walking, driving) carry no place; Wi-Fi scans and anything else go.
      if (isObj(el.activityRecord) && !c.anyInHole(el)) {
        c.rewriteDeep(el);
        return el;
      }
      c.stats.removed.androidExtras++;
      return null;
    }
    const p = parseCoord(el.position.LatLng ?? el.position.latLng);
    if (typeof p === "string") return this.unchecked();
    if (!this.keepFix(p, c.time(el.position.timestamp), "raw")) return null;
    c.rewriteDeep(el);
    return el;
  }

  private cleanRecord(el: Obj): Obj | null {
    const c = this.ctx;
    const p = parseCoord(el);
    const when = c.time(el.timestamp ?? el.timestampMs);
    if (typeof p === "string" || !when) return this.unchecked();
    // Nested coordinates (for example an activity's location) count too.
    if (c.anyInHole(el)) {
      c.stats.fixesIn++;
      c.stats.removed.inHole++;
      return null;
    }
    if (!this.keepFix(p, when, "main")) return null;
    c.rewriteDeep(el);
    return el;
  }

  private cleanTimelineObject(el: Obj): Obj | null {
    const c = this.ctx;
    if (isObj(el.activitySegment)) {
      const a = el.activitySegment;
      // Filter path points first, then judge the rest of the segment.
      if (isObj(a.waypointPath) && Array.isArray(a.waypointPath.waypoints)) {
        a.waypointPath.waypoints = a.waypointPath.waypoints.filter((w) => {
          const p = parseCoord(w);
          return typeof p !== "string" && this.keepFix(p, null, "waypoints");
        });
      }
      if (isObj(a.simplifiedRawPath) && Array.isArray(a.simplifiedRawPath.points)) {
        a.simplifiedRawPath.points = a.simplifiedRawPath.points.filter((w) => {
          if (!isObj(w)) return false;
          const p = parseCoord(w);
          return typeof p !== "string" && this.keepFix(p, c.time(w.timestamp ?? w.timestampMs), "raw");
        });
      }
    }
    const v = isObj(el.placeVisit) ? el.placeVisit : isObj(el.activitySegment) ? el.activitySegment : null;
    if (!v) return this.unchecked();
    const d = isObj(v.duration) ? v.duration : {};
    const start = c.time(d.startTimestamp ?? d.startTimestampMs);
    const end = c.time(d.endTimestamp ?? d.endTimestampMs) ?? start;
    if (this.implausible(start, end)) return this.unchecked();
    c.stats.fixesIn++;
    // The whole object, not just v: a stray location elsewhere in it counts too.
    if (c.anyInHole(el)) {
      c.stats.removed.inHole++;
      return null;
    }
    if (this.atNight(start, end, isObj(el.placeVisit))) {
      c.stats.removed.overnight++;
      return null;
    }
    c.stats.fixesOut++;
    c.rewriteDeep(el);
    return el;
  }

  // ------------------------------------------------------------------- GPX

  private onGpx(e: GpxEvent): string {
    let out = "";
    if (!this.wroteRoot) {
      out +=
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<gpx version="1.1" creator="whereleak safer copy" xmlns="http://www.topografix.com/GPX/1/1">\n';
      this.wroteRoot = true;
    }
    if (e.type === "segment") {
      if (this.gpxContainer === "trk" && this.gpxSegOpen && this.gpxSegHasPoints) {
        out += "</trkseg>\n<trkseg>\n";
        this.gpxSegHasPoints = false;
      }
      return out;
    }
    const c = this.ctx;
    c.stats.elementsIn++;
    if (e.type === "oversize") {
      c.stats.removed.unchecked++;
      return out;
    }
    const p = e.point;
    // GPX keeps waypoints before routes before tracks. A point that arrives out of that
    // order can't be written where it belongs, so it is dropped rather than misplaced.
    if (GPX_RANK[p.tag] < this.gpxRank) {
      c.stats.removed.unchecked++;
      return out;
    }
    const coord = parseCoord({ lat: p.lat, lng: p.lon });
    if (typeof coord === "string") return out;
    const when = p.time ? c.time(p.time) : null;
    if (!this.keepFix(coord, when, "main")) return out;
    c.stats.elementsOut++;
    const want = p.tag === "trkpt" ? "trk" : p.tag === "rtept" ? "rte" : "none";
    if (want !== this.gpxContainer) {
      out += this.closeContainer();
      if (want === "trk") {
        out += "<trk>\n<trkseg>\n";
        this.gpxSegOpen = true;
      } else if (want === "rte") out += "<rte>\n";
      this.gpxContainer = want;
    }
    if (want === "trk") this.gpxSegHasPoints = true;
    this.gpxRank = GPX_RANK[p.tag];
    out += this.gpxPoint(p, coord);
    return out;
  }

  private gpxPoint(p: GpxPoint, coord: { lat: number; lng: number }): string {
    const c = this.ctx;
    const d = c.o.precisionDecimals;
    const lat = d === null ? p.lat! : c.roundNum(coord.lat).toFixed(d);
    const lon = d === null ? p.lon! : c.roundNum(coord.lng).toFixed(d);
    let body = "";
    if (p.ele) body += `<ele>${escapeXml(p.ele)}</ele>`;
    if (p.time) body += `<time>${escapeXml(String(c.blurTime(p.time)))}</time>`;
    if (p.name) {
      if (c.o.removeIds) c.stats.identifiersRemoved++;
      else body += `<name>${escapeXml(p.name)}</name>`;
    }
    return `<${p.tag} lat="${escapeXml(lat)}" lon="${escapeXml(lon)}">${body}</${p.tag}>\n`;
  }

  private closeContainer(): string {
    const s = this.gpxContainer === "trk" ? "</trkseg>\n</trk>\n" : this.gpxContainer === "rte" ? "</rte>\n" : "";
    this.gpxContainer = "none";
    this.gpxSegOpen = false;
    this.gpxSegHasPoints = false;
    return s;
  }

  private closeGpx(): string {
    let out = "";
    if (!this.wroteRoot) {
      out += '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="whereleak safer copy" xmlns="http://www.topografix.com/GPX/1/1">\n';
      this.wroteRoot = true;
    }
    return out + this.closeContainer() + "</gpx>\n";
  }

  // ------------------------------------------------------------------- CSV

  private onCsv(row: string[]): string {
    if (!this.csvHeader) {
      this.csvHeader = true;
      this.csvCols = csvColumns(row);
      if (!this.csvCols) throw new FormatError("unknown_format");
      return this.csvOut(row, true);
    }
    const c = this.ctx;
    const cols = this.csvCols!;
    c.stats.elementsIn++;
    const coord = parseCoord({ lat: row[cols.lat], lng: row[cols.lng] });
    if (typeof coord === "string") return "";
    const user = cols.user >= 0 ? row[cols.user]?.trim() || null : null;
    const when = c.time(row[cols.time]);
    if (!when) {
      c.stats.removed.unchecked++;
      return "";
    }
    if (!this.keepFix(coord, when, "u:" + (user ?? ""), user)) return "";
    c.stats.elementsOut++;
    const out = [...row];
    const d = c.o.precisionDecimals;
    if (d !== null) {
      out[cols.lat] = c.roundNum(coord.lat).toFixed(d);
      out[cols.lng] = c.roundNum(coord.lng).toFixed(d);
    }
    if (c.o.blurMinutes > 0) out[cols.time] = String(c.blurTime(row[cols.time]));
    return this.csvOut(out);
  }

  /** Write a row. With removeIds, only the user, time and coordinate columns are kept. */
  private csvOut(row: string[], header = false): string {
    const cols = this.csvCols!;
    let cells = row;
    if (this.ctx.o.removeIds) {
      const keep = [cols.user, cols.time, cols.lat, cols.lng].filter((i) => i >= 0).sort((a, b) => a - b);
      if (header) this.ctx.stats.identifiersRemoved += row.length - keep.length; // columns, once
      cells = keep.map((i) => row[i] ?? "");
    }
    return cells.map(csvField).join(",") + "\n";
  }
}

/** Clean a whole string (tests, small files). */
export function cleanString(text: string, holes: Hole[], opts: CleanOptions, format?: FormatId): { output: string; stats: CleanStats } {
  const c = new Cleaner(holes, opts, format);
  const output = c.push(text) + c.finish();
  return { output, stats: c.stats };
}
