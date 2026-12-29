import { num, parseCoord } from "../formats/coords";
import { CsvScanner, csvColumns, csvField, type CsvColumns } from "../formats/csv";
import { DETECT_BYTES, detectFormat } from "../formats/detect";
import { GpxScanner, escapeXml, type GpxEvent, type GpxPoint } from "../formats/gpx";
import { JsonElementScanner, type ScanEvent } from "../json/scanner";
import { FormatError } from "../parse";
import { MINUTE } from "../time";
import type { FormatId } from "../types";
import { CleanContext, isObj, type CleanStats } from "./context";
import type { CleanOptions, Hole } from "./plan";

type Obj = Record<string, unknown>;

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
  // GPX writer state
  private gpxContainer: "none" | "trk" | "rte" = "none";
  private gpxSegOpen = false;
  private gpxSegHasPoints = false;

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
        if (this.dropKey(e.key)) {
          this.droppingKey = e.key;
          continue;
        }
        out += (this.firstTop ? "" : ",") + JSON.stringify(e.key) + ":[";
        this.firstTop = false;
        this.firstElem = true;
        continue;
      }
      if (e.type === "arrayEnd") {
        if (this.droppingKey === e.key) this.droppingKey = null;
        else out += "]";
        continue;
      }
      // value
      if (e.inArray && this.droppingKey !== null) {
        this.ctx.stats.elementsIn++;
        this.ctx.stats.removed.androidExtras++;
        continue;
      }
      if (!e.inArray) {
        // A plain top-level value such as userLocationProfile.
        if (this.dropKey(e.key) || (e.key === "userLocationProfile" && this.ctx.o.removeIds)) {
          this.ctx.stats.removed.androidExtras++;
          continue;
        }
        out += (this.firstTop ? "" : ",") + JSON.stringify(e.key) + ":" + JSON.stringify(e.value);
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

  private cleanJsonElement(key: string | null, el: unknown): unknown {
    if (!isObj(el)) return el;
    switch (this.format) {
      case "google-ios":
        return this.cleanSegment(el, false);
      case "google-android":
        if (key === "semanticSegments") return this.cleanSegment(el, true);
        if (key === "rawSignals") return this.cleanRawSignal(el);
        return el;
      case "google-records":
        return key === "locations" ? this.cleanRecord(el) : el;
      case "google-semantic":
        return key === "timelineObjects" ? this.cleanTimelineObject(el) : el;
      default:
        return el;
    }
  }

  /** One fix: drop for hole, night or thinning. Counts it either way. */
  private keepFix(p: { lat: number; lng: number }, when: { t: number; off: number } | null, stream: string, userId: string | null = null): boolean {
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
    const end = c.time(el.endTime, hint) ?? start;

    if (isObj(el.timelineMemory)) {
      // Memories summarise trips (destinations, distances). Drop them with identifiers.
      if (c.o.removeIds) {
        c.stats.removed.memories++;
        return null;
      }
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

    // Visits and activities: drop the whole segment if any of its places is in a hole.
    c.stats.fixesIn++;
    if (c.anyInHole(el)) {
      c.stats.removed.inHole++;
      return null;
    }
    if (c.o.removeOvernight && start && end) {
      const night = isObj(el.visit)
        ? c.overlapsNight(start.t, end.t, start.off)
        : c.isNight(start.t, start.off) || c.isNight(end.t, end.off);
      if (night) {
        c.stats.removed.overnight++;
        return null;
      }
    }
    c.stats.fixesOut++;
    c.rewriteDeep(el, hint);
    return el;
  }

  private cleanRawSignal(el: Obj): Obj | null {
    const c = this.ctx;
    if (!isObj(el.position)) return el; // Wi-Fi scans etc. kept only when extras are not stripped
    const p = parseCoord(el.position.LatLng ?? el.position.latLng);
    if (typeof p === "string") return null;
    if (!this.keepFix(p, c.time(el.position.timestamp), "raw")) return null;
    c.rewriteDeep(el);
    return el;
  }

  private cleanRecord(el: Obj): Obj | null {
    const c = this.ctx;
    const p = parseCoord(el);
    if (typeof p === "string") return null;
    if (!this.keepFix(p, c.time(el.timestamp ?? el.timestampMs), "main")) return null;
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
    if (!v) return el;
    c.stats.fixesIn++;
    if (c.anyInHole(v)) {
      c.stats.removed.inHole++;
      return null;
    }
    const d = isObj(v.duration) ? v.duration : {};
    const start = c.time(d.startTimestamp ?? d.startTimestampMs);
    const end = c.time(d.endTimestamp ?? d.endTimestampMs) ?? start;
    if (c.o.removeOvernight && start && end) {
      const night = isObj(el.placeVisit)
        ? c.overlapsNight(start.t, end.t, start.off)
        : c.isNight(start.t, start.off) || c.isNight(end.t, end.off);
      if (night) {
        c.stats.removed.overnight++;
        return null;
      }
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
    const p = e.point;
    c.stats.elementsIn++;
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
      return row.map(csvField).join(",") + "\n";
    }
    const c = this.ctx;
    const cols = this.csvCols!;
    c.stats.elementsIn++;
    const coord = parseCoord({ lat: row[cols.lat], lng: row[cols.lng] });
    if (typeof coord === "string") return "";
    const user = cols.user >= 0 ? row[cols.user]?.trim() || null : null;
    const when = c.time(row[cols.time]);
    if (!this.keepFix(coord, when, "u:" + (user ?? ""), user)) return "";
    c.stats.elementsOut++;
    const out = [...row];
    const d = c.o.precisionDecimals;
    if (d !== null) {
      out[cols.lat] = c.roundNum(coord.lat).toFixed(d);
      out[cols.lng] = c.roundNum(coord.lng).toFixed(d);
    }
    if (c.o.blurMinutes > 0) out[cols.time] = String(c.blurTime(row[cols.time]));
    return out.map(csvField).join(",") + "\n";
  }
}

/** Clean a whole string (tests, small files). */
export function cleanString(text: string, holes: Hole[], opts: CleanOptions, format?: FormatId): { output: string; stats: CleanStats } {
  const c = new Cleaner(holes, opts, format);
  const output = c.push(text) + c.finish();
  return { output, stats: c.stats };
}
