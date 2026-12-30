// Built by packages/cli/build.mjs from packages/cli/src/action.ts. Do not edit; run `pnpm build`.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/action.ts
import { appendFileSync } from "node:fs";

// ../engine/src/formats/csv.ts
var MAX_CSV_ROW_CHARS = 1024 * 1024;
var CsvScanner = class {
  constructor(maxRowChars = MAX_CSV_ROW_CHARS) {
    this.maxRowChars = maxRowChars;
  }
  maxRowChars;
  buf = "";
  inQuote = false;
  fieldStart = true;
  quoteStart = -1;
  scanFrom = 0;
  feed(chunk) {
    this.buf += chunk;
    return this.drain(false);
  }
  end() {
    return this.drain(true);
  }
  drain(final) {
    const rows = [];
    const b = this.buf;
    const n = b.length;
    let lineStart = 0;
    const emit = (endExclusive) => {
      const line = b.slice(lineStart, endExclusive).replace(/\r$/, "");
      if (line.trim() !== "") rows.push(splitCsvLine(line));
    };
    let i = this.scanFrom;
    for (; i < n; i++) {
      const c = b.charCodeAt(i);
      if (this.inQuote) {
        if (c === 34) {
          if (i + 1 >= n && !final) break;
          if (b.charCodeAt(i + 1) === 34) i++;
          else this.inQuote = false;
        } else if (i - lineStart > this.maxRowChars) {
          const nl = b.indexOf("\n", this.quoteStart);
          if (nl < 0 || nl >= i) continue;
          emit(nl);
          lineStart = nl + 1;
          i = nl;
          this.inQuote = false;
          this.fieldStart = true;
        }
        continue;
      }
      if (c === 34 && this.fieldStart) {
        this.inQuote = true;
        this.quoteStart = i;
        this.fieldStart = false;
      } else if (c === 44) this.fieldStart = true;
      else if (c === 10) {
        emit(i);
        lineStart = i + 1;
        this.fieldStart = true;
      } else if (c !== 13) this.fieldStart = false;
    }
    if (final) {
      emit(n);
      this.buf = "";
      this.scanFrom = 0;
      this.inQuote = false;
      this.fieldStart = true;
    } else {
      this.buf = b.slice(lineStart);
      this.scanFrom = i - lineStart;
      if (this.quoteStart >= 0) this.quoteStart -= lineStart;
    }
    return rows;
  }
};
function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  let atStart = true;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else q = false;
      } else cur += ch;
    } else if (ch === '"' && atStart) {
      q = true;
      atStart = false;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
      atStart = true;
    } else {
      cur += ch;
      atStart = false;
    }
  }
  out.push(cur);
  return out;
}
function csvField(v) {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}
function csvColumns(header2) {
  const h = header2.map((x) => x.trim().toLowerCase().replace(/^\uFEFF/, ""));
  const find = (...names) => h.findIndex((x) => names.includes(x));
  const cols = {
    user: find("user_id", "userid", "user", "uid", "rider_id", "driver_id"),
    time: find("timestamp", "time", "datetime", "ts", "recorded_at"),
    lat: find("lat", "latitude"),
    lng: find("lng", "lon", "long", "longitude")
  };
  return cols.lat >= 0 && cols.lng >= 0 && cols.time >= 0 ? cols : null;
}
function looksLikeCsvHeader(line) {
  return csvColumns(splitCsvLine(line)) !== null;
}
function readCsvRow(row, cols, sink) {
  sink.stats.elements++;
  if (row.length < 3) return sink.skip("bad_row");
  const user = cols.user >= 0 ? (row[cols.user]?.trim() ?? "") || null : null;
  const when = sink.time(row[cols.time]);
  if (!when) return sink.skip("missing_time");
  const p = sink.coord({ lat: row[cols.lat], lng: row[cols.lng] });
  if (p) sink.fix(user, when.t, when.off, p);
}

// ../engine/src/formats/detect.ts
var DETECT_BYTES = 64 * 1024;
function detectFormat(head, fileName) {
  const s = head.replace(/^\uFEFF/, "").trimStart();
  const name = (fileName ?? "").toLowerCase();
  if (s.startsWith("<")) return /<gpx\b/i.test(s) || name.endsWith(".gpx") ? "gpx" : null;
  if (s.startsWith("[")) {
    if (/"(visit|activity|timelinePath|timelineMemory)"\s*:/.test(s) || /"geo:/.test(s)) return "google-ios";
    if (/^\[\s*\]?\s*$/.test(s)) return "google-ios";
    return null;
  }
  if (s.startsWith("{")) {
    if (/"(semanticSegments|rawSignals|userLocationProfile)"\s*:/.test(s)) return "google-android";
    if (/"timelineObjects"\s*:/.test(s)) return "google-semantic";
    if (/"locations"\s*:/.test(s) && /"(latitudeE7|timestampMs|timestamp)"/.test(s)) return "google-records";
    if (/"locations"\s*:\s*\[\s*\]/.test(s)) return "google-records";
    return null;
  }
  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  if (looksLikeCsvHeader(firstLine)) return "csv";
  return null;
}
var FORMAT_NAMES = {
  "google-ios": "Google Timeline (iPhone)",
  "google-android": "Google Timeline (Android)",
  "google-records": "Google Takeout Records.json",
  "google-semantic": "Google Takeout Semantic Location History",
  gpx: "GPX track",
  csv: "CSV (user_id, timestamp, lat, lng)"
};

// ../engine/src/time.ts
var MINUTE = 6e4;
var HOUR = 36e5;
var DAY = 864e5;
var MIN_TIME = Date.UTC(1995, 0, 1);
var MAX_TIME = Date.UTC(2100, 0, 1);
function parseTime(value) {
  const p = parseTimeRaw(value);
  return p && p.t >= MIN_TIME && p.t < MAX_TIME ? p : null;
}
var ISO = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
function parseTimeRaw(value) {
  if (typeof value === "number") return fromEpoch(value);
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (s === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return fromEpoch(Number(s));
  const m = ISO.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, sec, frac, zone] = m;
  const ms = frac ? Math.round(Number("0." + frac) * 1e3) : 0;
  const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, sec ? +sec : 0, ms);
  if (!Number.isFinite(wall) || +mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || sec !== void 0 && +sec > 60) return null;
  if (!zone) return { t: wall, off: null, floating: true };
  if (zone.toUpperCase() === "Z") return { t: wall, off: null, floating: false };
  const sign = zone[0] === "-" ? -1 : 1;
  const digits = zone.slice(1).replace(":", "");
  const off = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0));
  if (Math.abs(off) > 18 * 60) return null;
  return { t: wall - off * MINUTE, off, floating: false };
}
function fromEpoch(n) {
  if (!Number.isFinite(n) || n <= 0) return null;
  const t = n < 1e11 ? n * 1e3 : n;
  return { t: Math.round(t), off: null, floating: false };
}
var ZoneResolver = class {
  constructor(zone) {
    this.zone = zone;
    if (zone === "UTC") {
      this.fmt = null;
      return;
    }
    this.fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
  }
  zone;
  fmt;
  cache = /* @__PURE__ */ new Map();
  static isValid(zone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }
  /** Offset in minutes at instant `t`. */
  offsetAt(t) {
    if (!this.fmt) return 0;
    const bucket = Math.floor(t / (15 * MINUTE));
    const hit = this.cache.get(bucket);
    if (hit !== void 0) return hit;
    const name = this.fmt.formatToParts(new Date(bucket * 15 * MINUTE)).find((p) => p.type === "timeZoneName")?.value;
    let off = 0;
    const m = name ? /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name) : null;
    if (m) off = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    if (this.cache.size > 5e4) this.cache.clear();
    this.cache.set(bucket, off);
    return off;
  }
  /** Converts a floating wall-clock time (read as UTC) to an instant. */
  fromWall(wall) {
    let off = this.offsetAt(wall);
    off = this.offsetAt(wall - off * MINUTE);
    return { t: wall - off * MINUTE, off };
  }
};
function resolveTime(p, zone, hintOff) {
  if (p.off !== null) return { t: p.t, off: p.off, assumed: false };
  if (p.floating) {
    if (hintOff != null) return { t: p.t - hintOff * MINUTE, off: hintOff, assumed: false };
    const r = zone.fromWall(p.t);
    return { ...r, assumed: true };
  }
  if (hintOff != null) return { t: p.t, off: hintOff, assumed: false };
  return { t: p.t, off: zone.offsetAt(p.t), assumed: true };
}
function localParts(t, off) {
  const d = new Date(t + off * MINUTE);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour,
    minute,
    weekday: (d.getUTCDay() + 6) % 7,
    minuteOfDay: hour * 60 + minute
  };
}
function dayKey(t, off) {
  return new Date(t + off * MINUTE).toISOString().slice(0, 10);
}
function nightKey(t, off) {
  return new Date(t + off * MINUTE - 12 * HOUR).toISOString().slice(0, 10);
}
function pad(n, w = 2) {
  return String(n).padStart(w, "0");
}
function formatIso(t, off, withMs = true) {
  if (off === null) {
    const s = new Date(t).toISOString();
    return withMs ? s : s.replace(/\.\d{3}Z$/, "Z");
  }
  const d = new Date(t + off * MINUTE);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  const base = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return base + (withMs ? "." + pad(d.getUTCMilliseconds(), 3) : "") + `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}
function formatLike(original, t, off) {
  if (typeof original === "number") return original > 1e11 ? t : Math.round(t / 1e3);
  const s = typeof original === "string" ? original.trim() : "";
  const epoch = /^(\d+)(?:\.\d+)?$/.exec(s);
  if (epoch) return epoch[1].length >= 12 ? String(t) : String(Math.round(t / 1e3));
  const p = parseTime(s);
  const withMs = /[.,]\d/.test(s);
  if (p && p.floating) {
    const w = new Date(t + off * MINUTE).toISOString().slice(0, withMs ? 23 : 19);
    return s.includes("T") ? w : w.replace("T", " ");
  }
  if (p && p.off === null) return formatIso(t, null, withMs);
  return formatIso(t, off, withMs);
}

// ../engine/src/geo.ts
var R = 63710088e-1;
var RAD = Math.PI / 180;
function distance(aLat, aLng, bLat, bLng) {
  const dLat = (bLat - aLat) * RAD;
  const dLng = (bLng - aLng) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
function destination(p, bearingRad, metres) {
  const d = metres / R;
  const lat1 = p.lat * RAD;
  const lng1 = p.lng * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearingRad));
  const lng2 = lng1 + Math.atan2(Math.sin(bearingRad) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 / RAD, lng: (lng2 / RAD + 540) % 360 - 180 };
}
function isValidLatLng(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && // (0,0) "Null Island" is almost always a broken fix.
  !(lat === 0 && lng === 0);
}
function metresPerDegree(lat) {
  return { lat: 111320, lng: Math.max(1, 111320 * Math.cos(lat * RAD)) };
}
var Grid = class {
  constructor(cellM, refLat) {
    this.cellM = cellM;
    const m = metresPerDegree(refLat);
    this.dLat = cellM / m.lat;
    this.dLng = cellM / m.lng;
  }
  cellM;
  cells = /* @__PURE__ */ new Map();
  dLat;
  dLng;
  key(i, j) {
    return i + ":" + j;
  }
  cellOf(lat, lng) {
    return [Math.floor(lat / this.dLat), Math.floor(lng / this.dLng)];
  }
  add(lat, lng, item) {
    const [i, j] = this.cellOf(lat, lng);
    const k = this.key(i, j);
    const list = this.cells.get(k);
    if (list) list.push(item);
    else this.cells.set(k, [item]);
  }
  /** Items in cells within `rings` cells of the point (rings=1 → 3×3 block). */
  near(lat, lng, rings = 1) {
    const [i, j] = this.cellOf(lat, lng);
    const out = [];
    for (let di = -rings; di <= rings; di++) {
      for (let dj = -rings; dj <= rings; dj++) {
        const list = this.cells.get(this.key(i + di, j + dj));
        if (list) for (const x of list) out.push(x);
      }
    }
    return out;
  }
};

// ../engine/src/formats/coords.ts
var GEO = /^geo:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i;
var DEG = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?\s*$/;
function check(lat, lng) {
  return isValidLatLng(lat, lng) ? { lat, lng } : "bad";
}
function fromE7(v) {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const fixed = n > 18e8 ? n - 4294967296 : n;
  return fixed / 1e7;
}
function parseCoord(v) {
  if (v == null) return "missing";
  if (typeof v === "string") {
    const g = GEO.exec(v) ?? DEG.exec(v);
    if (!g) return "bad";
    return check(Number(g[1]), Number(g[2]));
  }
  if (typeof v !== "object") return "bad";
  const o = v;
  if (typeof o.latLng === "string") return parseCoord(o.latLng);
  if (typeof o.LatLng === "string") return parseCoord(o.LatLng);
  if (typeof o.point === "string") return parseCoord(o.point);
  if (o.latitudeE7 != null || o.longitudeE7 != null) {
    const lat2 = fromE7(o.latitudeE7);
    const lng2 = fromE7(o.longitudeE7);
    return lat2 === null || lng2 === null ? "missing" : check(lat2, lng2);
  }
  if (o.latE7 != null || o.lngE7 != null) {
    const lat2 = fromE7(o.latE7);
    const lng2 = fromE7(o.lngE7);
    return lat2 === null || lng2 === null ? "missing" : check(lat2, lng2);
  }
  const lat = num(o.lat ?? o.latitude);
  const lng = num(o.lng ?? o.lon ?? o.longitude);
  if (lat === null || lng === null) return "missing";
  return check(lat, lng);
}
function num(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
function decimalsOf(s) {
  const m = /\.(\d+)/.exec(s);
  return m ? m[1].length : 0;
}
function roundTo(v, decimals) {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}
function isSensitiveLabel(label) {
  return typeof label === "string" && /home|work|office|school|college/i.test(label);
}

// ../engine/src/formats/google.ts
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function str(v) {
  return typeof v === "string" && v !== "" ? v : void 0;
}
function readSegment(el, sink, android) {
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
      ...end.off !== start.off ? { endOff: end.off } : {},
      source: "file",
      ...placeId ? { placeId } : {},
      ...label ? { label } : {}
    });
    if (isSensitiveLabel(label)) sink.addLabel({ ...p, label, userId: null, ...placeId ? { placeId } : {} });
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
      ...distanceM !== null ? { distanceM } : {},
      ...mode ? { mode } : {}
    });
    return;
  }
  if (Array.isArray(el.timelinePath)) {
    for (const pt of el.timelinePath) {
      if (!isObj(pt)) {
        sink.skip("unknown_element");
        continue;
      }
      let when = null;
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
  if (isObj(el.timelineMemory)) return;
  sink.skip("unknown_element");
}
function readIos(_key, el, sink) {
  readSegment(el, sink, false);
}
function readAndroid(key, el, sink) {
  if (key === "semanticSegments") return readSegment(el, sink, true);
  if (key === "rawSignals") {
    sink.stats.hasRawSignals = true;
    sink.stats.elements++;
    if (!isObj(el)) return sink.skip("unknown_element");
    if (!isObj(el.position)) return;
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
      sink.addLabel({ ...p, label, userId: null, ...placeId ? { placeId } : {} });
    }
  }
}
function readRecords(key, el, sink) {
  if (key !== "locations") return;
  sink.stats.elements++;
  if (!isObj(el)) return sink.skip("unknown_element");
  const when = sink.time(el.timestamp ?? el.timestampMs);
  if (!when) return sink.skip("missing_time");
  const p = sink.coord(el);
  if (p) sink.fix(null, when.t, when.off, p);
}
function readSemantic(key, el, sink) {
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
      ...end.off !== start.off ? { endOff: end.off } : {},
      source: "file",
      ...placeId ? { placeId } : {},
      ...label ? { label } : {}
    });
    if (isSensitiveLabel(label)) sink.addLabel({ ...p, label, userId: null, ...placeId ? { placeId } : {} });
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
      ...distanceM !== null ? { distanceM } : {},
      ...mode ? { mode } : {}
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

// ../engine/src/formats/gpx.ts
var MAX_GPX_ELEMENT_CHARS = 1024 * 1024;
var OPEN = /<(trkpt|rtept|wpt|trkseg)\b/g;
function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag);
  return m ? m[1] : null;
}
function child(body, name) {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(body);
  if (!m) return null;
  const v = m[1].trim();
  const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(v);
  return cdata ? cdata[1].trim() : unescapeXml(v);
}
function unescapeXml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function escapeXml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
var GpxScanner = class {
  constructor(maxElementChars = MAX_GPX_ELEMENT_CHARS) {
    this.maxElementChars = maxElementChars;
  }
  maxElementChars;
  buf = "";
  feed(chunk) {
    this.buf += chunk;
    return this.drain(false);
  }
  end() {
    const events = this.drain(true);
    const truncated = /<(trkpt|rtept|wpt)\b/.test(this.buf);
    this.buf = "";
    return { events, truncated };
  }
  drain(final) {
    const out = [];
    const b = this.buf;
    let consumed = 0;
    let pending = -1;
    const noClose = /* @__PURE__ */ new Set();
    OPEN.lastIndex = 0;
    for (; ; ) {
      const m = OPEN.exec(b);
      if (!m) break;
      const tag = m[1];
      const start = m.index;
      const gt = b.indexOf(">", start);
      const tooLong = b.length - start > this.maxElementChars;
      if (gt < 0) {
        if (tooLong) {
          out.push({ type: "oversize" });
          consumed = b.length;
        } else pending = start;
        break;
      }
      if (tag === "trkseg") {
        out.push({ type: "segment" });
        consumed = gt + 1;
        OPEN.lastIndex = consumed;
        continue;
      }
      const head = b.slice(start, gt + 1);
      let body = "";
      let end;
      if (head.endsWith("/>")) end = gt + 1;
      else {
        const close = noClose.has(tag) ? -1 : b.indexOf(`</${tag}>`, gt);
        if (close < 0) {
          noClose.add(tag);
          if (tooLong) {
            out.push({ type: "oversize" });
            consumed = gt + 1;
            OPEN.lastIndex = consumed;
            continue;
          }
          pending = start;
          break;
        }
        body = b.slice(gt + 1, close);
        end = close + tag.length + 3;
      }
      out.push({
        type: "point",
        point: {
          tag,
          lat: attr(head, "lat"),
          lon: attr(head, "lon"),
          time: child(body, "time"),
          ele: child(body, "ele"),
          name: child(body, "name")
        }
      });
      consumed = end;
      OPEN.lastIndex = end;
    }
    if (final) this.buf = b.slice(pending >= 0 ? pending : b.length);
    else if (pending >= 0) this.buf = b.slice(pending);
    else {
      const lt = b.lastIndexOf("<");
      const partial = lt >= consumed && b.length - lt <= this.maxElementChars;
      this.buf = b.slice(partial ? lt : b.length);
    }
    return out;
  }
};
function readGpxPoint(p, sink) {
  sink.stats.elements++;
  const coord = sink.coord({ lat: p.lat, lng: p.lon });
  if (!coord) return;
  if (p.tag === "wpt" && isSensitiveLabel(p.name)) sink.addLabel({ ...coord, label: p.name, userId: null });
  const when = p.time ? sink.time(p.time) : null;
  if (!when) {
    if (p.tag === "trkpt") sink.skip("missing_time");
    return;
  }
  sink.fix(null, when.t, when.off, coord);
}

// ../engine/src/formats/sink.ts
var MAX_SPAN_MS = 31 * 24 * 36e5;
var FixBuilder = class {
  n = 0;
  cap = 1024;
  t = new Float64Array(this.cap);
  lat = new Float64Array(this.cap);
  lng = new Float64Array(this.cap);
  off = new Int16Array(this.cap);
  push(t, off, lat, lng) {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.t[i] = t;
    this.off[i] = off;
    this.lat[i] = lat;
    this.lng[i] = lng;
  }
  grow() {
    this.cap *= 2;
    const g = (a, C) => {
      const b = new C(this.cap);
      b.set(a);
      return b;
    };
    this.t = g(this.t, Float64Array);
    this.lat = g(this.lat, Float64Array);
    this.lng = g(this.lng, Float64Array);
    this.off = g(this.off, Int16Array);
  }
  /** Sorted by time, exact duplicates removed. */
  finish() {
    const n = this.n;
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    const t = this.t;
    let sorted = true;
    for (let i = 1; i < n; i++) if (t[i] < t[i - 1]) {
      sorted = false;
      break;
    }
    if (!sorted) idx.sort((a, b) => t[a] - t[b] || a - b);
    const out = {
      n: 0,
      t: new Float64Array(n),
      lat: new Float64Array(n),
      lng: new Float64Array(n),
      off: new Int16Array(n)
    };
    let m = 0;
    for (let k = 0; k < n; k++) {
      const i = idx[k];
      if (m > 0 && out.t[m - 1] === t[i] && out.lat[m - 1] === this.lat[i] && out.lng[m - 1] === this.lng[i]) continue;
      out.t[m] = t[i];
      out.lat[m] = this.lat[i];
      out.lng[m] = this.lng[i];
      out.off[m] = this.off[i];
      m++;
    }
    out.n = m;
    out.t = out.t.subarray(0, m);
    out.lat = out.lat.subarray(0, m);
    out.lng = out.lng.subarray(0, m);
    out.off = out.off.subarray(0, m);
    return out;
  }
};
var DatasetBuilder = class {
  constructor(userId) {
    this.userId = userId;
  }
  userId;
  fixes = new FixBuilder();
  stays = [];
  moves = [];
  finish() {
    this.stays.sort((a, b) => a.start - b.start);
    this.moves.sort((a, b) => a.start - b.start);
    return { userId: this.userId, fixes: this.fixes.finish(), stays: this.stays, moves: this.moves };
  }
};
var ParseSink = class {
  constructor(zone) {
    this.zone = zone;
    this.stats = {
      elements: 0,
      records: 0,
      skipped: 0,
      skippedByReason: {},
      timeZoneAssumed: false,
      assumedTimeZone: null,
      hasRawSignals: false,
      hasProfile: false
    };
  }
  zone;
  stats;
  labels = [];
  users = /* @__PURE__ */ new Map();
  truncated = false;
  user(id = null) {
    let b = this.users.get(id);
    if (!b) {
      b = new DatasetBuilder(id);
      this.users.set(id, b);
    }
    return b;
  }
  skip(reason, count = 1) {
    this.stats.skipped += count;
    this.stats.skippedByReason[reason] = (this.stats.skippedByReason[reason] ?? 0) + count;
  }
  /** Parse a time value; `hintOff` is an offset the file gives separately (Android). */
  time(v, hintOff) {
    const p = parseTime(v);
    if (!p) return null;
    const r = resolveTime(p, this.zone, hintOff);
    if (r.assumed && !this.stats.timeZoneAssumed) {
      this.stats.timeZoneAssumed = true;
      this.stats.assumedTimeZone = this.zone.zone;
    }
    return { t: r.t, off: r.off };
  }
  /** Parse a coordinate, counting a skip with the right reason when unusable. */
  coord(v) {
    const c = parseCoord(v);
    if (c === "missing") {
      this.skip("missing_coords");
      return null;
    }
    if (c === "bad") {
      this.skip("bad_coords");
      return null;
    }
    return c;
  }
  fix(userId, t, off, p) {
    this.user(userId).fixes.push(t, off, p.lat, p.lng);
    this.stats.records++;
  }
  stay(userId, s) {
    if (s.end - s.start > MAX_SPAN_MS) return this.skip("implausible_time");
    const u = this.user(userId);
    u.stays.push(s);
    u.fixes.push(s.start, s.off, s.lat, s.lng);
    if (s.end > s.start) u.fixes.push(s.end, s.endOff ?? s.off, s.lat, s.lng);
    this.stats.records++;
  }
  /** Record a label the file states, once per labelled place (files repeat them on every visit). */
  addLabel(l) {
    const dup = this.labels.some(
      (x) => x.userId === l.userId && x.label.toLowerCase() === l.label.toLowerCase() && (l.placeId !== void 0 && x.placeId === l.placeId || distance(x.lat, x.lng, l.lat, l.lng) < 100)
    );
    if (!dup) this.labels.push(l);
  }
  move(userId, m) {
    if (m.end - m.start > MAX_SPAN_MS) return this.skip("implausible_time");
    const u = this.user(userId);
    u.moves.push(m);
    u.fixes.push(m.start, m.off, m.from.lat, m.from.lng);
    u.fixes.push(m.end, m.off, m.to.lat, m.to.lng);
    this.stats.records++;
  }
};

// ../engine/src/json/scanner.ts
var MAX_ELEMENT_CHARS = 32 * 1024 * 1024;
var WS = (c) => c === 32 || c === 10 || c === 13 || c === 9 || c === 65279;
var QUOTE = 34;
var BACKSLASH = 92;
var JsonElementScanner = class {
  constructor(maxElementChars = MAX_ELEMENT_CHARS) {
    this.maxElementChars = maxElementChars;
  }
  maxElementChars;
  buf = "";
  pos = 0;
  state = "root";
  rootKind = null;
  inKeyArray = false;
  currentKey = null;
  // capture state
  capStart = 0;
  capDepth = 0;
  capInStr = false;
  capPrimitive = false;
  keyStart = 0;
  /** True once the closing bracket of the root was seen. */
  complete = false;
  /** True if the input did not start with [ or {. */
  invalid = false;
  /** True if scanning stopped early because an element never ended. */
  aborted = false;
  feed(chunk) {
    this.buf = this.pos === 0 && this.buf === "" ? chunk : this.buf + chunk;
    const out = [];
    this.run(out);
    return out;
  }
  /** Call once at end of input. */
  end() {
    const out = [];
    if (this.state === "capture") {
      if (this.capPrimitive && this.capDepth === 0 && !this.capInStr) {
        this.finishCapture(this.buf.length, out);
      } else {
        out.push({ type: "error", key: this.elementKey(), reason: "truncated" });
      }
    }
    this.buf = "";
    this.pos = 0;
    return out;
  }
  elementKey() {
    return this.rootKind === "{" ? this.currentKey : null;
  }
  run(out) {
    const b = this.buf;
    const n = b.length;
    let i = this.pos;
    loop: while (i < n) {
      switch (this.state) {
        case "root": {
          const c = b.charCodeAt(i);
          if (WS(c)) i++;
          else if (c === 91) {
            this.rootKind = "[";
            this.state = "elem";
            i++;
          } else if (c === 123) {
            this.rootKind = "{";
            this.state = "key";
            i++;
          } else {
            this.state = "invalid";
            this.invalid = true;
          }
          break;
        }
        case "elem": {
          const c = b.charCodeAt(i);
          if (WS(c) || c === 44) i++;
          else if (c === 93) {
            i++;
            if (this.inKeyArray) {
              this.inKeyArray = false;
              out.push({ type: "arrayEnd", key: this.currentKey });
              this.state = "key";
            } else {
              this.state = "done";
              this.complete = true;
            }
          } else if (c === 125) {
            i++;
            out.push({ type: "error", key: this.elementKey(), reason: "malformed_json" });
            if (this.inKeyArray) {
              this.inKeyArray = false;
              out.push({ type: "arrayEnd", key: this.currentKey });
              this.state = "done";
            }
          } else this.startCapture(i);
          break;
        }
        case "key": {
          const c = b.charCodeAt(i);
          if (WS(c) || c === 44) i++;
          else if (c === 125) {
            i++;
            this.state = "done";
            this.complete = true;
          } else if (c === QUOTE) {
            this.keyStart = i;
            this.state = "keystr";
            i++;
          } else i++;
          break;
        }
        case "keystr": {
          const q = findClosingQuote(b, i);
          if (q < 0) {
            i = n;
            break;
          }
          try {
            this.currentKey = JSON.parse(b.slice(this.keyStart, q + 1));
          } catch {
            this.currentKey = b.slice(this.keyStart + 1, q);
          }
          i = q + 1;
          this.state = "colon";
          break;
        }
        case "colon": {
          const c = b.charCodeAt(i);
          i++;
          if (c === 58) this.state = "value";
          break;
        }
        case "value": {
          const c = b.charCodeAt(i);
          if (WS(c)) i++;
          else if (c === 91) {
            i++;
            this.inKeyArray = true;
            this.state = "elem";
            out.push({ type: "arrayStart", key: this.currentKey });
          } else this.startCapture(i);
          break;
        }
        case "capture": {
          i = this.scanCapture(b, i, out);
          break;
        }
        case "done":
        case "invalid":
          i = n;
          break loop;
      }
    }
    const openFrom = this.state === "capture" ? this.capStart : this.state === "keystr" ? this.keyStart : -1;
    if (openFrom >= 0 && b.length - openFrom > this.maxElementChars) {
      out.push({ type: "error", key: this.elementKey(), reason: "malformed_json" });
      this.state = "done";
      this.aborted = true;
      this.buf = "";
      this.pos = 0;
      return;
    }
    if (this.state === "capture") {
      this.buf = b.slice(this.capStart);
      this.pos = i - this.capStart;
      this.capStart = 0;
    } else if (this.state === "keystr") {
      this.buf = b.slice(this.keyStart);
      this.pos = i - this.keyStart;
      this.keyStart = 0;
    } else {
      this.buf = "";
      this.pos = 0;
    }
  }
  startCapture(i) {
    this.state = "capture";
    this.capStart = i;
    this.capDepth = 0;
    this.capInStr = false;
    const c = this.buf.charCodeAt(i);
    this.capPrimitive = c !== 123 && c !== 91 && c !== QUOTE;
  }
  /** Scan inside a value. Returns the next index to look at. */
  scanCapture(b, i, out) {
    const n = b.length;
    while (i < n) {
      if (this.capInStr) {
        const q = findClosingQuote(b, i);
        if (q < 0) return n;
        this.capInStr = false;
        i = q + 1;
        if (this.capDepth === 0) return this.finishCapture(i, out);
        continue;
      }
      const c = b.charCodeAt(i);
      if (c === QUOTE) {
        this.capInStr = true;
        i++;
      } else if (c === 123 || c === 91) {
        this.capDepth++;
        i++;
      } else if (c === 125 || c === 93) {
        if (this.capDepth === 0) return this.finishCapture(i, out);
        this.capDepth--;
        i++;
        if (this.capDepth === 0) return this.finishCapture(i, out);
      } else if (this.capDepth === 0 && this.capPrimitive && (c === 44 || WS(c))) {
        return this.finishCapture(i, out);
      } else i++;
    }
    return n;
  }
  finishCapture(end, out) {
    const key = this.elementKey();
    if (end <= this.capStart) {
      out.push({ type: "error", key, reason: "malformed_json" });
      this.state = this.rootKind === "{" && !this.inKeyArray ? "key" : "elem";
      return this.capStart + 1;
    }
    const raw = this.buf.slice(this.capStart, end);
    try {
      out.push({ type: "value", key, value: JSON.parse(raw), inArray: this.rootKind === "[" || this.inKeyArray });
    } catch {
      out.push({ type: "error", key, reason: "malformed_json" });
    }
    this.state = this.rootKind === "{" && !this.inKeyArray ? "key" : "elem";
    return end;
  }
};
function findClosingQuote(b, from) {
  let i = from;
  for (; ; ) {
    const q = b.indexOf('"', i);
    if (q < 0) return -1;
    let bs = 0;
    for (let k = q - 1; k >= 0 && b.charCodeAt(k) === BACKSLASH; k--) bs++;
    if (bs % 2 === 0) return q;
    i = q + 1;
  }
}

// ../engine/src/parse.ts
var FormatError = class extends Error {
  constructor(code) {
    super(code === "unknown_format" ? "Could not recognise this file's format." : "This file has no location records.");
    this.code = code;
  }
  code;
};
var JSON_READERS = {
  "google-ios": readIos,
  "google-android": readAndroid,
  "google-records": readRecords,
  "google-semantic": readSemantic
};
var Parser = class {
  constructor(opts = {}) {
    this.opts = opts;
    const zone = opts.timeZone && ZoneResolver.isValid(opts.timeZone) ? opts.timeZone : "UTC";
    this.sink = new ParseSink(new ZoneResolver(zone));
    this.format = opts.format ?? null;
  }
  opts;
  head = "";
  format;
  sink;
  json = null;
  gpx = null;
  csv = null;
  csvCols = null;
  csvHeaderSeen = false;
  bytes = 0;
  /** Characters consumed so far, for progress bars. */
  get consumed() {
    return this.bytes;
  }
  push(chunk) {
    this.bytes += chunk.length;
    if (!this.format) {
      this.head += chunk;
      if (this.head.length < DETECT_BYTES) return;
      this.start();
      const h = this.head;
      this.head = "";
      this.dispatch(h);
      return;
    }
    if (!this.json && !this.gpx && !this.csv) this.start();
    this.dispatch(chunk);
  }
  start() {
    if (!this.format) {
      this.format = detectFormat(this.head, this.opts.fileName);
      if (!this.format) throw new FormatError("unknown_format");
    }
    if (this.format === "gpx") this.gpx = new GpxScanner();
    else if (this.format === "csv") this.csv = new CsvScanner();
    else this.json = new JsonElementScanner();
  }
  dispatch(chunk) {
    if (this.json) this.onJson(this.json.feed(chunk));
    else if (this.gpx) for (const e of this.gpx.feed(chunk)) this.onGpx(e);
    else if (this.csv) for (const r of this.csv.feed(chunk)) this.onCsv(r);
  }
  onJson(events) {
    const read = JSON_READERS[this.format];
    for (const e of events) {
      if (e.type === "value") read(e.key, e.value, this.sink);
      else if (e.type === "error") {
        this.sink.stats.elements++;
        this.sink.skip(e.reason);
        if (e.reason === "truncated") this.sink.truncated = true;
      }
    }
  }
  onGpx(e) {
    if (e.type === "point") readGpxPoint(e.point, this.sink);
    else if (e.type === "oversize") {
      this.sink.stats.elements++;
      this.sink.skip("bad_row");
    }
  }
  onCsv(row) {
    if (!this.csvHeaderSeen) {
      this.csvHeaderSeen = true;
      this.csvCols = csvColumns(row);
      if (!this.csvCols) throw new FormatError("unknown_format");
      return;
    }
    readCsvRow(row, this.csvCols, this.sink);
  }
  finish() {
    if (!this.format || !this.json && !this.gpx && !this.csv) {
      this.start();
      const h = this.head;
      this.head = "";
      this.dispatch(h);
    }
    if (this.json) {
      this.onJson(this.json.end());
      if (this.json.invalid) throw new FormatError("unknown_format");
      if (!this.json.complete || this.json.aborted) this.sink.truncated = true;
    } else if (this.gpx) {
      const { events, truncated } = this.gpx.end();
      for (const e of events) this.onGpx(e);
      if (truncated) {
        this.sink.truncated = true;
        this.sink.skip("truncated");
      }
    } else if (this.csv) {
      for (const r of this.csv.end()) this.onCsv(r);
    }
    const s = this.sink;
    const datasets = [...s.users.values()].map((u) => u.finish()).filter((d) => d.fixes.n > 0 || d.stays.length > 0);
    const warnings = [];
    if (s.stats.timeZoneAssumed) warnings.push({ code: "time_zone_assumed", values: { zone: s.stats.assumedTimeZone ?? "UTC" } });
    if (s.truncated) warnings.push({ code: "file_truncated" });
    if (s.stats.skipped > 0) warnings.push({ code: "records_skipped", values: { count: s.stats.skipped } });
    if (datasets.length > 1) warnings.push({ code: "multiple_users", values: { count: datasets.length } });
    return { format: this.format, datasets, stats: s.stats, labels: s.labels, warnings };
  }
};

// ../engine/src/analyse/places.ts
var NIGHT_START_H = 22;
var NIGHT_END_H = 6;
var WORK_START_H = 10;
var WORK_END_H = 18;
var GAP_WARN_MS = 3 * HOUR;
function isNightHour(h) {
  return h >= NIGHT_START_H || h < NIGHT_END_H;
}
function clusterStays(stays, radiusM = 300) {
  if (stays.length === 0) return [];
  const order = stays.map((_, i) => i).sort((a, b) => stays[b].end - stays[b].start - (stays[a].end - stays[a].start));
  const grid = new Grid(radiusM, stays[0].lat);
  const places = [];
  const sums = /* @__PURE__ */ new Map();
  for (const i of order) {
    const s = stays[i];
    let best = null;
    let bestD = Infinity;
    for (const p of grid.near(s.lat, s.lng)) {
      const d = distance(p.lat, p.lng, s.lat, s.lng);
      if (d <= radiusM && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    const w = Math.min(s.end - s.start, 12 * HOUR) + 6e4;
    if (!best) {
      best = newPlace(places.length, s.lat, s.lng);
      places.push(best);
      grid.add(s.lat, s.lng, best);
      sums.set(best, { lat: 0, lng: 0, w: 0 });
    }
    const sum = sums.get(best);
    sum.lat += s.lat * w;
    sum.lng += s.lng * w;
    sum.w += w;
    best.lat = sum.lat / sum.w;
    best.lng = sum.lng / sum.w;
    best.stayIdx.push(i);
  }
  for (const p of places) for (const i of p.stayIdx) accumulate(p, stays[i]);
  return places;
}
function newPlace(id, lat, lng) {
  return {
    id,
    lat,
    lng,
    stayIdx: [],
    totalMs: 0,
    hourOfWeekMs: new Float64Array(168),
    nights: /* @__PURE__ */ new Map(),
    workDays: /* @__PURE__ */ new Map(),
    nightMs: 0,
    workMs: 0,
    nightCentre: { lat: 0, lng: 0, w: 0 },
    workCentre: { lat: 0, lng: 0, w: 0 },
    firstSeen: Infinity,
    lastSeen: -Infinity,
    gappyNights: /* @__PURE__ */ new Set()
  };
}
function accumulate(p, s) {
  p.totalMs += s.end - s.start;
  p.firstSeen = Math.min(p.firstSeen, s.start);
  p.lastSeen = Math.max(p.lastSeen, s.end);
  const gappy = (s.maxGapMs ?? 0) >= GAP_WARN_MS;
  let t = s.start;
  while (t < s.end) {
    const local = localParts(t, s.off);
    const intoHour = ((t + s.off * 6e4) % HOUR + HOUR) % HOUR;
    const segEnd = Math.min(s.end, t - intoHour + HOUR);
    const ms = segEnd - t;
    p.hourOfWeekMs[local.weekday * 24 + local.hour] += ms;
    if (isNightHour(local.hour)) {
      const nk = nightKey(t, s.off);
      p.nights.set(nk, (p.nights.get(nk) ?? 0) + ms);
      p.nightMs += ms;
      p.nightCentre.lat += s.lat * ms;
      p.nightCentre.lng += s.lng * ms;
      p.nightCentre.w += ms;
      if (gappy) p.gappyNights.add(nk);
    }
    if (local.weekday < 5 && local.hour >= WORK_START_H && local.hour < WORK_END_H) {
      const dk = dayKey(t, s.off);
      p.workDays.set(dk, (p.workDays.get(dk) ?? 0) + ms);
      p.workMs += ms;
      p.workCentre.lat += s.lat * ms;
      p.workCentre.lng += s.lng * ms;
      p.workCentre.w += ms;
    }
    t = segEnd;
  }
}
function countedNights(p, minMs = 2 * HOUR) {
  return [...p.nights].filter(([, ms]) => ms >= minMs).map(([k]) => k);
}
function countedWorkDays(p, minMs = HOUR) {
  return [...p.workDays].filter(([, ms]) => ms >= minMs).map(([k]) => k);
}

// ../engine/src/analyse/stays.ts
function deriveStays(f, opts = {}) {
  const radius = opts.radiusM ?? 200;
  const minDur = opts.minDurationMs ?? 20 * MINUTE;
  const maxBridge = opts.maxBridgeMs ?? 16 * HOUR;
  const out = [];
  const n = f.n;
  let i = 0;
  while (i < n) {
    let sLat = f.lat[i];
    let sLng = f.lng[i];
    let count = 1;
    let maxGap = 0;
    let j = i + 1;
    while (j < n) {
      const gap = f.t[j] - f.t[j - 1];
      if (gap > maxBridge) break;
      if (distance(sLat / count, sLng / count, f.lat[j], f.lng[j]) > radius) break;
      sLat += f.lat[j];
      sLng += f.lng[j];
      count++;
      if (gap > maxGap) maxGap = gap;
      j++;
    }
    const start = f.t[i];
    const end = f.t[j - 1];
    if (end - start >= minDur) {
      const off = f.off[i];
      const endOff = f.off[j - 1];
      out.push({ lat: sLat / count, lng: sLng / count, start, end, off, ...endOff !== off ? { endOff } : {}, source: "derived", maxGapMs: maxGap });
      i = j;
    } else i++;
  }
  return out;
}
function staysFor(d) {
  if (d.stays.length >= 10) return d.stays;
  const derived = deriveStays(d.fixes);
  return derived.length >= d.stays.length ? derived : d.stays;
}

// ../engine/src/analyse/analyse.ts
function analyseAll(r, opts = {}) {
  return r.datasets.map(
    (d) => analyse(
      d,
      r.labels.filter((l) => l.userId === d.userId),
      r.warnings,
      opts
    )
  );
}
function analyse(d, labels = [], baseWarnings = [], opts = {}) {
  const stays = staysFor(d);
  const places = clusterStays(stays, opts.clusterRadiusM ?? 300);
  const placeOfStay = new Int32Array(stays.length).fill(-1);
  for (const p of places) for (const i of p.stayIdx) placeOfStay[i] = p.id;
  const summary2 = summarise(d, stays.length, places.length);
  const warnings = [...baseWarnings];
  if (summary2.gapShare > 0.3) warnings.push({ code: "long_gaps", values: { percent: Math.round(summary2.gapShare * 100) } });
  if (summary2.days < 7) warnings.push({ code: "little_data", values: { days: summary2.days } });
  const found = findHome(places, stays);
  const { homePlace, inverted } = found;
  let home = found.home;
  const { work, workPlace, worksFromHome } = inverted ? { work: placeFinding(inverted, stays, "work", places, "low", ["night_shift_possible"]), workPlace: inverted, worksFromHome: false } : findWork(places, stays, homePlace);
  if (home && inverted) home = { ...home, caveats: [.../* @__PURE__ */ new Set([...home.caveats, "night_shift_possible"])] };
  return {
    userId: d.userId,
    summary: summary2,
    home,
    work,
    routine: inverted ? "night_shift" : worksFromHome ? "works_from_home" : null,
    labels,
    trips: homePlace && workPlace ? trips(stays, placeOfStay, homePlace.id, workPlace.id) : null,
    busiestDay: busiest(d),
    nightsAway: nightsAway(places, homePlace),
    furthest: furthest(d, home),
    predictability: predictability(stays, placeOfStay, d, opts.holdOutEvery ?? 4),
    warnings
  };
}
function summarise(d, stays, places) {
  const f = d.fixes;
  const days3 = /* @__PURE__ */ new Set();
  let gapMs = 0;
  for (let i = 0; i < f.n; i++) {
    days3.add(dayKey(f.t[i], f.off[i]));
    if (i > 0) {
      const g = f.t[i] - f.t[i - 1];
      if (g >= 3 * HOUR) gapMs += g;
    }
  }
  const span = f.n > 1 ? f.t[f.n - 1] - f.t[0] : 0;
  const sorted = [...days3].sort();
  return {
    days: days3.size,
    firstDay: sorted[0] ?? null,
    lastDay: sorted[sorted.length - 1] ?? null,
    fixes: f.n,
    stays,
    places,
    gapShare: span > 0 ? gapMs / span : 0
  };
}
function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function medianClock(mins, wrapBefore) {
  const m = median(mins.map((x) => x < wrapBefore ? x + 1440 : x));
  return m === null ? null : Math.round(m) % 1440;
}
function minuteOfDay(t, off) {
  return localParts(t, off).minuteOfDay;
}
function confidenceFor(count, share, high, medium) {
  if (count >= high[0] && share >= high[1]) return "high";
  if (count >= medium[0] && share >= medium[1]) return "medium";
  return "low";
}
function lower(c) {
  return c === "high" ? "medium" : "low";
}
function placeFinding(p, stays, kind, places, confidence, caveats) {
  const isHome = kind === "home";
  const c = isHome ? p.nightCentre : p.workCentre;
  const centre = c.w > 0 ? { lat: c.lat / c.w, lng: c.lng / c.w } : { lat: p.lat, lng: p.lng };
  const counted = isHome ? countedNights(p) : countedWorkDays(p);
  const allKeys = /* @__PURE__ */ new Set();
  for (const q of places) for (const k of (isHome ? q.nights : q.workDays).keys()) allKeys.add(k);
  const total = places.reduce((s, q) => s + (isHome ? q.nightMs : q.workMs), 0);
  const ms = isHome ? p.nightMs : p.workMs;
  const share = total > 0 ? ms / total : 0;
  let sq = 0;
  let sw = 0;
  const arrive = [];
  const leave = [];
  for (const i of p.stayIdx) {
    const s = stays[i];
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
      gappyNights: isHome ? p.gappyNights.size : 0
    },
    caveats
  };
}
function findHome(places, stays) {
  const candidates = places.filter((p) => countedNights(p).length >= 3).sort((a, b) => b.nightMs - a.nightMs);
  let best = candidates[0];
  if (!best) return { home: null, homePlace: null, inverted: null };
  let inverted = null;
  const nights = countedNights(best);
  const byEvening = new Array(7).fill(0);
  for (const k of nights) byEvening[((/* @__PURE__ */ new Date(k + "T00:00:00Z")).getUTCDay() + 6) % 7]++;
  const asc = [...byEvening].sort((a, b) => a - b);
  const rare = asc[0] + asc[1];
  const usual = asc.slice(2).reduce((a, b) => a + b, 0);
  if (nights.length >= 5 && rare <= 0.1 * usual) {
    const alt = places.filter((p) => p !== best && distance(p.lat, p.lng, best.lat, best.lng) > 300).sort((a, b) => b.totalMs - a.totalMs)[0];
    if (alt && alt.totalMs > best.totalMs) {
      inverted = best;
      best = alt;
    }
  }
  const counted = countedNights(best).length;
  const total = places.reduce((s, q) => s + q.nightMs, 0);
  const share = total > 0 ? best.nightMs / total : 0;
  let confidence = confidenceFor(counted, share, [10, 0.6], [5, 0.4]);
  const caveats = [];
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
function findWork(places, stays, home) {
  const candidates = places.filter((p) => p !== home && countedWorkDays(p).length >= 2).filter((p) => !home || distance(p.lat, p.lng, home.lat, home.lng) > 300).sort((a, b) => b.workMs - a.workMs);
  const best = candidates[0];
  const homeDays = home ? countedWorkDays(home).length : 0;
  if (!best) return { work: null, workPlace: null, worksFromHome: homeDays >= 4 };
  const counted = countedWorkDays(best).length;
  const weekdaysWithData = /* @__PURE__ */ new Set();
  for (const q of places) for (const k of q.workDays.keys()) weekdaysWithData.add(k);
  if (home && home.workMs > best.workMs && counted < 0.4 * weekdaysWithData.size) {
    return { work: null, workPlace: null, worksFromHome: true };
  }
  const total = places.reduce((s, q) => s + q.workMs, 0);
  const share = total > 0 ? best.workMs / total : 0;
  let confidence = confidenceFor(counted, share, [10, 0.5], [4, 0.3]);
  const caveats = [];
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
function trips(stays, placeOf, homeId, workId) {
  let homeToWork = 0;
  let workToHome = 0;
  const leaveHome = [];
  const leaveWork = [];
  const dur = [];
  for (let i = 1; i < stays.length; i++) {
    const a = stays[i - 1];
    const b = stays[i];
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
    typicalDurationMin: m === null ? null : Math.round(m)
  };
}
function busiest(d) {
  const f = d.fixes;
  if (f.n < 2) return null;
  const km = /* @__PURE__ */ new Map();
  for (let i = 0; i < f.n; i++) {
    const k = dayKey(f.t[i], f.off[i]);
    if (!km.has(k)) km.set(k, 0);
    if (i === 0) continue;
    const dt = (f.t[i] - f.t[i - 1]) / HOUR;
    const dm = distance(f.lat[i - 1], f.lng[i - 1], f.lat[i], f.lng[i]);
    if (dt > 0 && dm / 1e3 / dt <= 300) km.set(k, km.get(k) + dm / 1e3);
  }
  const perDay = Array.from({ length: 7 }, () => []);
  let bestDate = "";
  let bestKm = -1;
  for (const [k, v] of km) {
    const wd2 = ((/* @__PURE__ */ new Date(k + "T00:00:00Z")).getUTCDay() + 6) % 7;
    perDay[wd2].push(v);
    if (v > bestKm) {
      bestKm = v;
      bestDate = k;
    }
  }
  const avg = perDay.map((xs) => median(xs) ?? 0);
  let wd = 0;
  for (let i = 1; i < 7; i++) if (avg[i] > avg[wd]) wd = i;
  const r1 = (x) => Math.round(x * 10) / 10;
  return { weekday: wd, typicalKm: r1(avg[wd]), date: bestDate, km: r1(bestKm), kmByWeekday: avg.map(r1) };
}
function nightsAway(places, home) {
  const byNight = /* @__PURE__ */ new Map();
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
  const nights = [];
  let withData = 0;
  for (const [k, v] of [...byNight].sort(([a], [b]) => a < b ? -1 : 1)) {
    if (v.total < 3 * HOUR) continue;
    withData++;
    if (!home || v.place === home || v.ms < 3 * HOUR) continue;
    const km = distance(v.place.lat, v.place.lng, home.lat, home.lng) / 1e3;
    if (km < 1) continue;
    nights.push({ night: k, lat: v.place.lat, lng: v.place.lng, kmFromHome: Math.round(km * 10) / 10 });
  }
  return { count: nights.length, nightsWithData: withData, nights };
}
function furthest(d, home) {
  const f = d.fixes;
  if (f.n === 0) return null;
  const ref = home ?? { lat: f.lat[0], lng: f.lng[0] };
  let best = 0;
  let bi = 0;
  for (let i = 0; i < f.n; i++) {
    const m = distance(ref.lat, ref.lng, f.lat[i], f.lng[i]);
    if (m > best) {
      best = m;
      bi = i;
    }
  }
  return {
    lat: f.lat[bi],
    lng: f.lng[bi],
    kmFromHome: Math.round(best / 100) / 10,
    day: dayKey(f.t[bi], f.off[bi]),
    fromHome: home !== null
  };
}
function predictability(stays, placeOf, d, every) {
  const slots = /* @__PURE__ */ new Map();
  for (let i = 0; i < stays.length; i++) {
    const s = stays[i];
    const pid = placeOf[i];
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
    const slot = Math.floor((f.t[i] + f.off[i] * MINUTE) / HOUR);
    if (!slots.has(slot)) slots.set(slot, { place: -1, ms: 0 });
  }
  const days3 = [...new Set([...slots.keys()].map((s) => Math.floor(s / 24)))].sort((a, b) => a - b);
  if (days3.length < 14) return { insufficient: "too_few_days" };
  const testDays = new Set(days3.filter((_, i) => i % every === every - 1));
  const train = Array.from({ length: 168 }, () => /* @__PURE__ */ new Map());
  const overall = /* @__PURE__ */ new Map();
  const test = [];
  for (const [slot, v] of slots) {
    const day = Math.floor(slot / 24);
    const how = ((day + 3) % 7 + 7) % 7 * 24 + (slot % 24 + 24) % 24;
    if (testDays.has(day)) test.push({ how, place: v.place });
    else {
      train[how].set(v.place, (train[how].get(v.place) ?? 0) + 1);
      overall.set(v.place, (overall.get(v.place) ?? 0) + 1);
    }
  }
  if (test.length < 48) return { insufficient: "too_few_hours" };
  const argmax = (m) => {
    let best = -2;
    let bc = -1;
    for (const [k, c] of m) if (c > bc) {
      best = k;
      bc = c;
    }
    return best;
  };
  const fallback = argmax(overall);
  let right = 0;
  let base = 0;
  for (const s of test) {
    const guess = train[s.how].size > 0 ? argmax(train[s.how]) : fallback;
    if (guess === s.place) right++;
    if (fallback === s.place) base++;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  const p = {
    accuracy: r2(right / test.length),
    baseline: r2(base / test.length),
    trainDays: days3.length - testDays.size,
    testDays: testDays.size,
    testHours: test.length
  };
  return p;
}

// ../engine/src/clean/plan.ts
var DEFAULT_HOME_RADIUS_M = 500;
var DEFAULT_WORK_RADIUS_M = 400;
function resolvedOptions(o) {
  return {
    places: o.places,
    shiftFraction: Math.min(0.9, Math.max(0, o.shiftFraction ?? 0.6)),
    radiusJitter: Math.min(2, Math.max(0, o.radiusJitter ?? 0.6)),
    removeOvernight: o.removeOvernight ?? false,
    removeIds: o.removeIds ?? true,
    blurMinutes: Math.max(0, Math.floor(o.blurMinutes ?? 0)),
    precisionDecimals: o.precisionDecimals ?? null,
    thinSeconds: Math.max(0, o.thinSeconds ?? 0),
    stripAndroidExtras: o.stripAndroidExtras ?? true,
    timeZone: o.timeZone ?? "UTC"
  };
}
function planHoles(places, random, shiftFraction = 0.6, radiusJitter = 0.6) {
  return places.map((p) => {
    const maxShift = p.radiusM * shiftFraction;
    const d = Math.sqrt(random()) * maxShift;
    const c = destination(p, random() * 2 * Math.PI, d);
    const radiusM = Math.round(p.radiusM * (1 + random() * radiusJitter));
    return { lat: c.lat, lng: c.lng, radiusM, ...p.userId !== void 0 ? { userId: p.userId } : {} };
  });
}
function suggestPlaces(reports) {
  const out = [];
  for (const r of reports) {
    const u = r.userId !== null ? { userId: r.userId } : {};
    if (r.home) out.push({ lat: r.home.lat, lng: r.home.lng, radiusM: DEFAULT_HOME_RADIUS_M, label: "home", ...u });
    if (r.work) out.push({ lat: r.work.lat, lng: r.work.lng, radiusM: DEFAULT_WORK_RADIUS_M, label: "work", ...u });
    for (const l of r.labels) {
      if (out.some((p) => distance(p.lat, p.lng, l.lat, l.lng) < p.radiusM / 2)) continue;
      out.push({ lat: l.lat, lng: l.lng, radiusM: DEFAULT_WORK_RADIUS_M, label: l.label.toLowerCase(), ...u });
    }
  }
  return out;
}

// ../engine/src/clean/context.ts
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var ID_KEYS = /* @__PURE__ */ new Set([
  "placeId",
  "placeID",
  "semanticType",
  "name",
  "address",
  "otherCandidateLocations",
  "childVisits",
  "deviceTag",
  "platformType",
  "placeConfidence",
  "editConfirmationStatus"
]);
var ALWAYS_DROP_KEYS = /* @__PURE__ */ new Set(["accessPoints", "activeWifiScan", "wifiScan", "locationMetadata", "mac"]);
var TIME_KEYS = /* @__PURE__ */ new Set([
  "startTime",
  "endTime",
  "time",
  "timestamp",
  "timestampMs",
  "startTimestamp",
  "endTimestamp",
  "startTimestampMs",
  "endTimestampMs",
  "deviceTimestamp",
  "serverTimestamp",
  "lastEditedTimestamp",
  "deliveryTime"
]);
var CleanContext = class {
  constructor(holes, opts) {
    this.holes = holes;
    this.o = resolvedOptions(opts);
    this.zone = new ZoneResolver(ZoneResolver.isValid(this.o.timeZone) ? this.o.timeZone : "UTC");
  }
  holes;
  o;
  zone;
  stats = {
    elementsIn: 0,
    elementsOut: 0,
    fixesIn: 0,
    fixesOut: 0,
    removed: { inHole: 0, overnight: 0, thinned: 0, androidExtras: 0, memories: 0, unchecked: 0 },
    identifiersRemoved: 0
  };
  lastKept = /* @__PURE__ */ new Map();
  inHole(p, userId = null) {
    for (const h of this.holes) {
      if (h.userId != null && h.userId !== userId) continue;
      if (distance(h.lat, h.lng, p.lat, p.lng) <= h.radiusM) return true;
    }
    return false;
  }
  time(v, hintOff) {
    const p = parseTime(v);
    if (!p) return null;
    const r = resolveTime(p, this.zone, hintOff);
    return { t: r.t, off: r.off };
  }
  isNight(t, off) {
    const h = localParts(t, off).hour;
    return h >= 22 || h < 6;
  }
  /** Does [start, end] overlap the local 22:00-06:00 windows by at least `minMs` in total? */
  overlapsNight(start, end, off, minMs = 60 * MINUTE) {
    const local0 = start + off * MINUTE;
    const local1 = end + off * MINUTE;
    let ms = 0;
    for (let k = Math.floor((local0 + 2 * HOUR) / DAY); k * DAY - 2 * HOUR < local1; k++) {
      const a = Math.max(local0, k * DAY - 2 * HOUR);
      const b = Math.min(local1, k * DAY + 6 * HOUR);
      if (b > a) ms += b - a;
      if (ms >= minMs) return true;
    }
    return false;
  }
  /** Thinning: keep this fix if enough time passed since the last one kept on this stream. */
  keepThin(stream, t) {
    if (this.o.thinSeconds <= 0) return true;
    const last = this.lastKept.get(stream);
    if (last !== void 0 && t - last < this.o.thinSeconds * 1e3 && t >= last) return false;
    this.lastKept.set(stream, t);
    return true;
  }
  /** Blur a time value, keeping its original style. */
  blurTime(v, hintOff) {
    if (this.o.blurMinutes <= 0) return v;
    const r = this.time(v, hintOff);
    if (!r) return v;
    const step = this.o.blurMinutes * MINUTE;
    const local = r.t + r.off * MINUTE;
    const t = Math.floor(local / step) * step - r.off * MINUTE;
    return formatLike(v, t, r.off);
  }
  roundNum(v) {
    return this.o.precisionDecimals === null ? v : roundTo(v, this.o.precisionDecimals);
  }
  /** Rewrite a coordinate string ("geo:…" or "…°, …°") at reduced precision. */
  coordString(s) {
    if (this.o.precisionDecimals === null) return s;
    const c = parseCoord(s);
    if (typeof c === "string") return s;
    const d = Math.min(this.o.precisionDecimals, decimalsOf(s) || this.o.precisionDecimals);
    const lat = roundTo(c.lat, d).toFixed(d);
    const lng = roundTo(c.lng, d).toFixed(d);
    return /^geo:/i.test(s.trim()) ? `geo:${lat},${lng}` : `${lat}\xB0, ${lng}\xB0`;
  }
  /** Every coordinate inside a nested value. */
  collectCoords(node, out = []) {
    if (typeof node === "string") {
      if (/^geo:/i.test(node) || node.includes("\xB0")) {
        const c = parseCoord(node);
        if (typeof c !== "string") out.push(c);
      }
      return out;
    }
    if (Array.isArray(node)) {
      for (const x of node) this.collectCoords(x, out);
      return out;
    }
    if (!isObj2(node)) return out;
    for (const [a, b] of [
      ["latitudeE7", "longitudeE7"],
      ["latE7", "lngE7"],
      ["centerLatE7", "centerLngE7"]
    ]) {
      if (node[a] != null && node[b] != null) {
        const lat = fromE7(node[a]);
        const lng = fromE7(node[b]);
        if (lat !== null && lng !== null) out.push({ lat, lng });
      }
    }
    for (const v of Object.values(node)) if (typeof v === "object" || typeof v === "string") this.collectCoords(v, out);
    return out;
  }
  anyInHole(node, userId = null) {
    return this.collectCoords(node).some((c) => this.inHole(c, userId));
  }
  /** Apply precision, time blur and identifier removal to a nested value, in place. */
  rewriteDeep(node, hintOff) {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const v = node[i];
        if (typeof v === "string") node[i] = this.coordString(v);
        else this.rewriteDeep(v, hintOff);
      }
      return;
    }
    if (!isObj2(node)) return;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (ALWAYS_DROP_KEYS.has(k) || this.o.removeIds && ID_KEYS.has(k)) {
        Reflect.deleteProperty(node, k);
        this.stats.identifiersRemoved++;
        continue;
      }
      if (TIME_KEYS.has(k)) {
        node[k] = this.blurTime(v, hintOff);
        continue;
      }
      if (this.o.precisionDecimals !== null && /E7$/.test(k) && v != null) {
        const n = fromE7(v);
        if (n !== null) {
          const r = Math.round(this.roundNum(n) * 1e7);
          node[k] = typeof v === "string" ? String(r) : r;
        }
        continue;
      }
      if (typeof v === "string") node[k] = this.coordString(v);
      else if (typeof v === "object") this.rewriteDeep(v, hintOff);
    }
  }
};

// ../engine/src/clean/cleaner.ts
var MAX_SPAN_MS2 = 31 * DAY;
var KNOWN_ARRAYS = {
  "google-android": /* @__PURE__ */ new Set(["semanticSegments", "rawSignals"]),
  "google-records": /* @__PURE__ */ new Set(["locations"]),
  "google-semantic": /* @__PURE__ */ new Set(["timelineObjects"])
};
var GPX_RANK = { wpt: 0, rtept: 1, trkpt: 2 };
var Cleaner = class {
  constructor(holes, opts, format, fileName) {
    this.fileName = fileName;
    this.ctx = new CleanContext(holes, opts);
    this.format = format ?? null;
  }
  fileName;
  ctx;
  format;
  head = "";
  started = false;
  json = null;
  gpx = null;
  csv = null;
  csvCols = null;
  csvHeader = false;
  // JSON writer state
  wroteRoot = false;
  firstTop = true;
  firstElem = true;
  droppingKey = null;
  droppingAs = "androidExtras";
  openKeyArray = false;
  // GPX writer state
  gpxContainer = "none";
  gpxSegOpen = false;
  gpxSegHasPoints = false;
  gpxRank = 0;
  get stats() {
    return this.ctx.stats;
  }
  push(chunk) {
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
  finish() {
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
  start() {
    this.started = true;
    if (!this.format) this.format = detectFormat(this.head, this.fileName);
    if (!this.format) throw new FormatError("unknown_format");
    if (this.format === "gpx") this.gpx = new GpxScanner();
    else if (this.format === "csv") this.csv = new CsvScanner();
    else this.json = new JsonElementScanner();
  }
  dispatch(chunk) {
    if (this.json) return this.onJson(this.json.feed(chunk));
    let out = "";
    if (this.gpx) for (const e of this.gpx.feed(chunk)) out += this.onGpx(e);
    else if (this.csv) for (const r of this.csv.feed(chunk)) out += this.onCsv(r);
    return out;
  }
  // ------------------------------------------------------------------ JSON
  onJson(events) {
    let out = "";
    const json = this.json;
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
        const known = e.key !== null && KNOWN_ARRAYS[this.format]?.has(e.key) === true;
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
      if (e.inArray && this.droppingKey !== null) {
        this.ctx.stats.elementsIn++;
        this.ctx.stats.removed[this.droppingAs]++;
        continue;
      }
      if (!e.inArray) {
        if (this.dropKey(e.key) || e.key === "userLocationProfile" && this.ctx.o.removeIds) {
          this.ctx.stats.removed.androidExtras++;
          continue;
        }
        const kept2 = this.format === "google-android" && e.key === "userLocationProfile" ? this.cleanProfile(e.value) : null;
        if (kept2 === null) {
          if (this.format !== "google-android" || e.key !== "userLocationProfile") this.ctx.stats.removed.unchecked++;
          continue;
        }
        out += (this.firstTop ? "" : ",") + JSON.stringify(e.key) + ":" + JSON.stringify(kept2);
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
  dropKey(key) {
    return this.format === "google-android" && this.ctx.o.stripAndroidExtras && (key === "rawSignals" || key === "userLocationProfile");
  }
  /** Fail closed: anything not recognised is dropped and counted, never copied unchecked. */
  cleanJsonElement(key, el) {
    if (isObj2(el)) {
      if (this.format === "google-ios") return this.cleanSegment(el, false);
      if (this.format === "google-android" && key === "semanticSegments") return this.cleanSegment(el, true);
      if (this.format === "google-android" && key === "rawSignals") return this.cleanRawSignal(el);
      if (this.format === "google-records" && key === "locations") return this.cleanRecord(el);
      if (this.format === "google-semantic" && key === "timelineObjects") return this.cleanTimelineObject(el);
    }
    return this.unchecked();
  }
  unchecked() {
    this.ctx.stats.removed.unchecked++;
    return null;
  }
  /** Android's userLocationProfile, kept only with removeIds off: holes and precision still apply. */
  cleanProfile(v) {
    const c = this.ctx;
    if (!isObj2(v)) return this.unchecked();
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
  atNight(start, end, isVisit) {
    const c = this.ctx;
    if (!c.o.removeOvernight || !start || !end) return false;
    if (isVisit) return c.overlapsNight(start.t, end.t, start.off);
    return c.isNight(start.t, start.off) || c.isNight(end.t, end.off) || c.overlapsNight(start.t, end.t, start.off, 1);
  }
  implausible(start, end) {
    return start !== null && end !== null && Math.abs(end.t - start.t) > MAX_SPAN_MS2;
  }
  /** One fix: drop for hole, night or thinning. Counts it either way. */
  keepFix(p, when, stream, userId = null) {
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
  cleanSegment(el, android) {
    const c = this.ctx;
    const hint = android ? num(el.startTimeTimezoneUtcOffsetMinutes) : null;
    const start = c.time(el.startTime, hint);
    const endHint = android ? num(el.endTimeTimezoneUtcOffsetMinutes) ?? hint : null;
    const end = c.time(el.endTime, endHint) ?? start;
    if (this.implausible(start, end)) return this.unchecked();
    if (isObj2(el.timelineMemory)) {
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
      const kept = [];
      for (const pt of el.timelinePath) {
        if (!isObj2(pt)) continue;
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
    if (!isObj2(el.visit) && !isObj2(el.activity)) return this.unchecked();
    c.stats.fixesIn++;
    if (c.anyInHole(el)) {
      c.stats.removed.inHole++;
      return null;
    }
    if (this.atNight(start, end, isObj2(el.visit))) {
      c.stats.removed.overnight++;
      return null;
    }
    c.stats.fixesOut++;
    c.rewriteDeep(el, hint);
    return el;
  }
  cleanRawSignal(el) {
    const c = this.ctx;
    if (!isObj2(el.position)) {
      if (isObj2(el.activityRecord) && !c.anyInHole(el)) {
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
  cleanRecord(el) {
    const c = this.ctx;
    const p = parseCoord(el);
    const when = c.time(el.timestamp ?? el.timestampMs);
    if (typeof p === "string" || !when) return this.unchecked();
    if (c.anyInHole(el)) {
      c.stats.fixesIn++;
      c.stats.removed.inHole++;
      return null;
    }
    if (!this.keepFix(p, when, "main")) return null;
    c.rewriteDeep(el);
    return el;
  }
  cleanTimelineObject(el) {
    const c = this.ctx;
    if (isObj2(el.activitySegment)) {
      const a = el.activitySegment;
      if (isObj2(a.waypointPath) && Array.isArray(a.waypointPath.waypoints)) {
        a.waypointPath.waypoints = a.waypointPath.waypoints.filter((w) => {
          const p = parseCoord(w);
          return typeof p !== "string" && this.keepFix(p, null, "waypoints");
        });
      }
      if (isObj2(a.simplifiedRawPath) && Array.isArray(a.simplifiedRawPath.points)) {
        a.simplifiedRawPath.points = a.simplifiedRawPath.points.filter((w) => {
          if (!isObj2(w)) return false;
          const p = parseCoord(w);
          return typeof p !== "string" && this.keepFix(p, c.time(w.timestamp ?? w.timestampMs), "raw");
        });
      }
    }
    const v = isObj2(el.placeVisit) ? el.placeVisit : isObj2(el.activitySegment) ? el.activitySegment : null;
    if (!v) return this.unchecked();
    const d = isObj2(v.duration) ? v.duration : {};
    const start = c.time(d.startTimestamp ?? d.startTimestampMs);
    const end = c.time(d.endTimestamp ?? d.endTimestampMs) ?? start;
    if (this.implausible(start, end)) return this.unchecked();
    c.stats.fixesIn++;
    if (c.anyInHole(el)) {
      c.stats.removed.inHole++;
      return null;
    }
    if (this.atNight(start, end, isObj2(el.placeVisit))) {
      c.stats.removed.overnight++;
      return null;
    }
    c.stats.fixesOut++;
    c.rewriteDeep(el);
    return el;
  }
  // ------------------------------------------------------------------- GPX
  onGpx(e) {
    let out = "";
    if (!this.wroteRoot) {
      out += '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="whereleak safer copy" xmlns="http://www.topografix.com/GPX/1/1">\n';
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
  gpxPoint(p, coord) {
    const c = this.ctx;
    const d = c.o.precisionDecimals;
    const lat = d === null ? p.lat : c.roundNum(coord.lat).toFixed(d);
    const lon = d === null ? p.lon : c.roundNum(coord.lng).toFixed(d);
    let body = "";
    if (p.ele) body += `<ele>${escapeXml(p.ele)}</ele>`;
    if (p.time) body += `<time>${escapeXml(String(c.blurTime(p.time)))}</time>`;
    if (p.name) {
      if (c.o.removeIds) c.stats.identifiersRemoved++;
      else body += `<name>${escapeXml(p.name)}</name>`;
    }
    return `<${p.tag} lat="${escapeXml(lat)}" lon="${escapeXml(lon)}">${body}</${p.tag}>
`;
  }
  closeContainer() {
    const s = this.gpxContainer === "trk" ? "</trkseg>\n</trk>\n" : this.gpxContainer === "rte" ? "</rte>\n" : "";
    this.gpxContainer = "none";
    this.gpxSegOpen = false;
    this.gpxSegHasPoints = false;
    return s;
  }
  closeGpx() {
    let out = "";
    if (!this.wroteRoot) {
      out += '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="whereleak safer copy" xmlns="http://www.topografix.com/GPX/1/1">\n';
      this.wroteRoot = true;
    }
    return out + this.closeContainer() + "</gpx>\n";
  }
  // ------------------------------------------------------------------- CSV
  onCsv(row) {
    if (!this.csvHeader) {
      this.csvHeader = true;
      this.csvCols = csvColumns(row);
      if (!this.csvCols) throw new FormatError("unknown_format");
      return this.csvOut(row, true);
    }
    const c = this.ctx;
    const cols = this.csvCols;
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
  csvOut(row, header2 = false) {
    const cols = this.csvCols;
    let cells = row;
    if (this.ctx.o.removeIds) {
      const keep = [cols.user, cols.time, cols.lat, cols.lng].filter((i) => i >= 0).sort((a, b) => a - b);
      if (header2) this.ctx.stats.identifiersRemoved += row.length - keep.length;
      cells = keep.map((i) => row[i] ?? "");
    }
    return cells.map(csvField).join(",") + "\n";
  }
};

// ../engine/src/attack/attacks.ts
var ATTACK_IDS = ["rerun_finder", "hole_edge", "night_edges", "rim_projection", "trip_ends", "labels_left"];
var ASSUMED_HOLE_M = 500;
var MAX_CLUES = 300;
function thin(pts) {
  if (pts.length <= MAX_CLUES) return pts;
  const step = pts.length / MAX_CLUES;
  return Array.from({ length: MAX_CLUES }, (_, i) => pts[Math.floor(i * step)]);
}
var FOUND_M = 150;
var CLOSE_M = 500;
function verdict(est, target) {
  if (!est) return { estimate: null, errorM: null, verdict: "nothing" };
  const e = distance(est.lat, est.lng, target.lat, target.lng);
  return { estimate: est, errorM: Math.round(e), verdict: e <= FOUND_M ? "found" : e <= CLOSE_M ? "close" : "missed" };
}
function tripEnds(d) {
  const f = d.fixes;
  const out = [];
  for (let i = 0; i < f.n; i++) {
    const startsRun = i === 0 || f.t[i] - f.t[i - 1] > 15 * MINUTE;
    const endsRun = i === f.n - 1 || f.t[i + 1] - f.t[i] > 15 * MINUTE;
    if (startsRun || endsRun) out.push({ lat: f.lat[i], lng: f.lng[i] });
  }
  for (const m of d.moves) out.push(m.from, m.to);
  return out;
}
function runAttacks(d, labels, target, kind = "home") {
  const ends = tripEnds(d);
  return [
    rerunFinder(d, target, kind),
    holeEdge(d, ends, target),
    nightEdges(d, target),
    rimProjection(d, target),
    frequentTripEnds(ends, target),
    labelsLeft(d, labels, target)
  ];
}
function rerunFinder(d, target, kind) {
  const r = analyse(d);
  const f = kind === "home" ? r.home : r.work;
  return {
    id: "rerun_finder",
    ...verdict(f, target),
    evidence: f?.evidence.count ?? 0,
    clues: [],
    ...f ? { ring: { lat: f.lat, lng: f.lng, radiusM: f.radiusM } } : {}
  };
}
function holeEdge(d, ends, target) {
  const f = d.fixes;
  if (ends.length < 6 || f.n < 10) return { id: "hole_edge", ...verdict(null, target), evidence: 0, clues: [] };
  const ref = ends[0];
  const m = metresPerDegree(ref.lat);
  const X = (lng) => (lng - ref.lng) * m.lng;
  const Y = (lat) => (lat - ref.lat) * m.lat;
  const occ = new Occupancy();
  for (let i = 0; i < f.n; i++) occ.add(X(f.lng[i]), Y(f.lat[i]));
  const E = ends.map((e) => [X(e.lng), Y(e.lat)]);
  const seeds = /* @__PURE__ */ new Map();
  for (const [x, y] of E) {
    const k = Math.floor(x / 500) + ":" + Math.floor(y / 500);
    const s = seeds.get(k) ?? { x: 0, y: 0, n: 0 };
    s.x += x;
    s.y += y;
    s.n++;
    seeds.set(k, s);
  }
  const top = [...seeds.values()].sort((a, b2) => b2.n - a.n).slice(0, 3);
  let best = null;
  for (const s of top) {
    const sx = s.x / s.n;
    const sy = s.y / s.n;
    const allLocal = E.filter(([x, y]) => Math.abs(x - sx) < 3e3 && Math.abs(y - sy) < 3e3);
    const keep = Math.ceil(allLocal.length / 5e3);
    const localEnds = keep > 1 ? allLocal.filter((_, i) => i % keep === 0) : allLocal;
    for (let gx = -1500; gx <= 1500; gx += 50) {
      for (let gy = -1500; gy <= 1500; gy += 50) {
        const cx = sx + gx;
        const cy = sy + gy;
        const r = occ.nearest(cx, cy, 2e3);
        if (r < 150 || r > 2e3) continue;
        let count = 0;
        let sectors = 0;
        for (const [x, y] of localEnds) {
          const dd = Math.hypot(x - cx, y - cy);
          if (dd >= r - 10 && dd <= r + 120) {
            count++;
            sectors |= 1 << Math.floor((Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI) * 8) % 8;
          }
        }
        let bits = 0;
        for (let b2 = sectors; b2; b2 &= b2 - 1) bits++;
        const score = count * keep * (bits / 8);
        if (!best || score > best.score) best = { x: cx, y: cy, r, score };
      }
    }
  }
  if (!best || best.score < 3) return { id: "hole_edge", ...verdict(null, target), evidence: 0, clues: [] };
  const est = { lat: ref.lat + best.y / m.lat, lng: ref.lng + best.x / m.lng };
  const b = best;
  const rim = E.filter(([x, y]) => {
    const dd = Math.hypot(x - b.x, y - b.y);
    return dd >= b.r - 10 && dd <= b.r + 120;
  }).map(([x, y]) => ({ lat: ref.lat + y / m.lat, lng: ref.lng + x / m.lng }));
  return { id: "hole_edge", ...verdict(est, target), evidence: Math.round(best.score), clues: thin(rim), ring: { ...est, radiusM: Math.round(best.r) } };
}
var Occupancy = class _Occupancy {
  buckets = /* @__PURE__ */ new Map();
  seen = /* @__PURE__ */ new Set();
  static key = (bx, by) => (bx + 1e6) * 2e6 + (by + 1e6);
  add(x, y) {
    const cx = Math.floor(x / 25);
    const cy = Math.floor(y / 25);
    const k = _Occupancy.key(cx, cy);
    if (this.seen.has(k)) return;
    this.seen.add(k);
    const bk = _Occupancy.key(Math.floor(cx / 10), Math.floor(cy / 10));
    const list = this.buckets.get(bk);
    const centre = [(cx + 0.5) * 25, (cy + 0.5) * 25];
    if (list) list.push(...centre);
    else this.buckets.set(bk, centre);
  }
  /** Distance to the nearest occupied cell centre, or Infinity if none within `maxM`. */
  nearest(x, y, maxM) {
    const bx = Math.floor(x / 250);
    const by = Math.floor(y / 250);
    let best = Infinity;
    for (let k = 0; k * 250 <= maxM + 250; k++) {
      if ((k - 1) * 250 > best) break;
      for (let dx = -k; dx <= k; dx++) {
        for (let dy = -k; dy <= k; dy += dx === -k || dx === k ? 1 : 2 * k || 1) {
          const list = this.buckets.get(_Occupancy.key(bx + dx, by + dy));
          if (!list) continue;
          for (let i = 0; i < list.length; i += 2) {
            const d = Math.hypot(list[i] - x, list[i + 1] - y);
            if (d < best) best = d;
          }
        }
      }
    }
    return best <= maxM ? best : Infinity;
  }
};
function nightEdges(d, target) {
  const f = d.fixes;
  const pts = [];
  for (let i = 1; i < f.n; i++) {
    const gap = f.t[i] - f.t[i - 1];
    if (gap < 4 * HOUR || gap > 20 * HOUR) continue;
    let covers = false;
    for (let t = f.t[i - 1]; t < f.t[i]; t += 30 * MINUTE) {
      const h = localParts(t, f.off[i - 1]).hour;
      if (h >= 2 && h < 4) {
        covers = true;
        break;
      }
    }
    if (!covers) continue;
    pts.push({ lat: f.lat[i - 1], lng: f.lng[i - 1] }, { lat: f.lat[i], lng: f.lng[i] });
  }
  const c = densestCluster(pts, 1e3);
  return { id: "night_edges", ...verdict(c && c.n >= 3 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}
function rimProjection(d, target) {
  const f = d.fixes;
  const proj = [];
  const project = (end, towards) => {
    const m = metresPerDegree(f.lat[end]);
    const dx = (f.lng[end] - f.lng[towards]) * m.lng;
    const dy = (f.lat[end] - f.lat[towards]) * m.lat;
    const len = Math.hypot(dx, dy);
    if (len < 100 || len > 3e3) return;
    proj.push({
      lat: f.lat[end] + dy / len * ASSUMED_HOLE_M / m.lat,
      lng: f.lng[end] + dx / len * ASSUMED_HOLE_M / m.lng
    });
  };
  const back = (i, dir) => {
    for (let k = i + dir, steps = 0; k >= 0 && k < f.n && steps < 30; k += dir, steps++) {
      if (Math.abs(f.t[k] - f.t[i]) > 30 * MINUTE) return -1;
      if (distance(f.lat[i], f.lng[i], f.lat[k], f.lng[k]) >= 100) return k;
    }
    return -1;
  };
  for (let i = 0; i < f.n; i++) {
    const silentAfter = i === f.n - 1 || f.t[i + 1] - f.t[i] >= 2 * HOUR;
    const silentBefore = i === 0 || f.t[i] - f.t[i - 1] >= 2 * HOUR;
    if (silentAfter) {
      const k = back(i, -1);
      if (k >= 0) project(i, k);
    }
    if (silentBefore) {
      const k = back(i, 1);
      if (k >= 0) project(i, k);
    }
  }
  const c = densestCluster(proj, 400);
  return { id: "rim_projection", ...verdict(c && c.n >= 3 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}
function frequentTripEnds(ends, target) {
  const c = densestCluster(ends, 200);
  return { id: "trip_ends", ...verdict(c && c.n >= 4 ? c.centre : null, target), evidence: c?.n ?? 0, clues: thin(c?.members ?? []) };
}
function labelsLeft(d, labels, target) {
  let best = null;
  let bestD = Infinity;
  let n = 0;
  const seen = [];
  const consider = (p) => {
    n++;
    seen.push({ lat: p.lat, lng: p.lng });
    const dd = distance(p.lat, p.lng, target.lat, target.lng);
    if (dd < bestD) {
      bestD = dd;
      best = p;
    }
  };
  for (const l of labels) if (/home/i.test(l.label) || /work|office/i.test(l.label)) consider(l);
  for (const s of d.stays) if (s.placeId || s.label && /home|work/i.test(s.label)) consider(s);
  return { id: "labels_left", ...verdict(best, target), evidence: n, clues: thin(seen) };
}
function densestCluster(pts, radiusM) {
  if (pts.length === 0) return null;
  const m = metresPerDegree(pts[0].lat);
  const cell = (p) => [Math.floor(p.lng * m.lng / radiusM), Math.floor(p.lat * m.lat / radiusM)];
  const grid = /* @__PURE__ */ new Map();
  for (const p of pts) {
    const [cx, cy] = cell(p);
    const k = cx + ":" + cy;
    const list = grid.get(k);
    if (list) list.push(p);
    else grid.set(k, [p]);
  }
  const r2 = radiusM * radiusM;
  const near = (s, out) => {
    const [cx, cy] = cell(s);
    let n = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = grid.get(cx + dx + ":" + (cy + dy));
        if (!list) continue;
        for (const p of list) {
          const ex = (p.lng - s.lng) * m.lng;
          const ey = (p.lat - s.lat) * m.lat;
          if (ex * ex + ey * ey <= r2) {
            n++;
            out?.push(p);
          }
        }
      }
    }
    return n;
  };
  const sample = pts.length > 2e3 ? pts.filter((_, i) => i % Math.ceil(pts.length / 2e3) === 0) : pts;
  let best = sample[0];
  let bestN = 0;
  for (const s of sample) {
    const n = near(s);
    if (n > bestN) {
      bestN = n;
      best = s;
    }
  }
  const members = [];
  near(best, members);
  const centre = {
    lat: members.reduce((a, p) => a + p.lat, 0) / members.length,
    lng: members.reduce((a, p) => a + p.lng, 0) / members.length
  };
  return { centre, n: members.length, members };
}

// ../engine/src/attack/leaktest.ts
var EXPOSED_CONFIDENCE = ["high", "medium"];
var ORDER = ["found", "close", "missed", "nothing"];
function days(d) {
  const s = /* @__PURE__ */ new Set();
  for (let i = 0; i < d.fixes.n; i++) s.add(dayKey(d.fixes.t[i], d.fixes.off[i]));
  return s.size;
}
var single = (p) => p ? { confidence: p.confidence, verdict: null, bestErrorM: null, exposed: EXPOSED_CONFIDENCE.includes(p.confidence) } : null;
function totals(rows, kind) {
  const places = rows.map((r) => r[kind]).filter((p) => p !== null);
  const exposed = places.filter((p) => p.exposed).length;
  return {
    eligible: places.length,
    exposed,
    close: places.filter((p) => p.verdict === "close").length,
    share: rows.length ? exposed / rows.length : 0
  };
}
function leakTest(masked, original) {
  const rows = [];
  const byAttack = original ? Object.fromEntries(ATTACK_IDS.map((id) => [id, 0])) : null;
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
      const place = (p, kind) => {
        if (!p) return null;
        if (removed) return { confidence: null, verdict: "nothing", bestErrorM: null, exposed: false };
        const attacks = runAttacks(m, labels, p, kind);
        const errs = attacks.map((a) => a.errorM).filter((e) => e !== null);
        const verdict2 = attacks.reduce((w, a) => ORDER.indexOf(a.verdict) < ORDER.indexOf(w) ? a.verdict : w, "nothing");
        if (kind === "home" && byAttack) {
          for (const a of attacks) if (a.verdict === "found") byAttack[a.id]++;
        }
        return { confidence: null, verdict: verdict2, bestErrorM: errs.length ? Math.round(Math.min(...errs) / 10) * 10 : null, exposed: verdict2 === "found" };
      };
      rows.push({
        userId: o.userId,
        fixes: m?.fixes.n ?? 0,
        days: m ? days(m) : 0,
        removed,
        home: place(target.home, "home"),
        work: place(target.work, "work")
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
    rows
  };
}

// ../engine/src/attack/evaluate.ts
var ORDER2 = ["found", "close", "missed", "nothing"];
function exposure(attacks) {
  const errs = attacks.map((a) => a.errorM).filter((e) => e !== null);
  const v = attacks.reduce((w, a) => ORDER2.indexOf(a.verdict) < ORDER2.indexOf(w) ? a.verdict : w, "nothing");
  return { attacks, bestErrorM: errs.length ? Math.min(...errs) : null, verdict: v };
}
function pathKm(d) {
  const f = d.fixes;
  let s = 0;
  for (let i = 1; i < f.n; i++) {
    const dt = (f.t[i] - f.t[i - 1]) / 36e5;
    const dm = distance(f.lat[i - 1], f.lng[i - 1], f.lat[i], f.lng[i]);
    if (dt > 0 && dm / 1e3 / dt <= 300) s += dm / 1e3;
  }
  return s;
}
function days2(d) {
  const s = /* @__PURE__ */ new Set();
  for (let i = 0; i < d.fixes.n; i++) s.add(dayKey(d.fixes.t[i], d.fixes.off[i]));
  return s.size;
}
function evaluateCleaning(original, cleaned, opts = {}) {
  const users = [];
  for (const o of original.datasets) {
    const c = cleaned.datasets.find((d) => d.userId === o.userId) ?? emptyDataset(o.userId);
    let t = opts.targets?.get(o.userId);
    if (!t) {
      const r = analyse(o);
      t = { home: r.home, work: r.work };
    }
    const oLabels = original.labels.filter((l) => l.userId === o.userId);
    const cLabels = cleaned.labels.filter((l) => l.userId === o.userId);
    const ex = (d, labels, p, kind) => p ? exposure(runAttacks(d, labels, p, kind)) : null;
    const oKm = pathKm(o);
    const oDays = days2(o);
    const prec = opts.precisionDecimals ?? null;
    const usefulness = {
      fixesKept: o.fixes.n ? round2(c.fixes.n / o.fixes.n) : 0,
      daysKept: oDays ? round2(days2(c) / oDays) : 0,
      distanceKept: oKm ? round2(Math.min(1, pathKm(c) / oKm)) : 0,
      precisionErrorM: prec === null ? 0 : Math.round(111320 * 10 ** -prec / Math.SQRT2),
      timeBlurMinutes: opts.blurMinutes ?? 0,
      score: 0
    };
    const blurPenalty = 1 - Math.min(0.5, usefulness.timeBlurMinutes / 240);
    const precPenalty = 1 - Math.min(0.5, usefulness.precisionErrorM / 2e3);
    usefulness.score = round2(
      (0.4 * usefulness.fixesKept + 0.3 * usefulness.daysKept + 0.3 * usefulness.distanceKept) * blurPenalty * precPenalty
    );
    users.push({
      userId: o.userId,
      home: ex(c, cLabels, t.home, "home"),
      work: ex(c, cLabels, t.work, "work"),
      before: { home: ex(o, oLabels, t.home, "home"), work: ex(o, oLabels, t.work, "work") },
      usefulness
    });
  }
  const homeErr = users.map((u) => u.home ? u.home.bestErrorM ?? 1e3 : 1e3);
  const privacyScore = homeErr.length ? round2(homeErr.reduce((a, e) => a + Math.min(1, e / 1e3), 0) / homeErr.length) : 0;
  const usefulnessScore = users.length ? round2(users.reduce((a, u) => a + u.usefulness.score, 0) / users.length) : 0;
  return { users, privacyScore, usefulnessScore };
}
function round2(x) {
  return Math.round(x * 100) / 100;
}
function emptyDataset(userId) {
  return {
    userId,
    fixes: { n: 0, t: new Float64Array(0), lat: new Float64Array(0), lng: new Float64Array(0), off: new Int16Array(0) },
    stays: [],
    moves: []
  };
}

// ../engine/src/describe/en.ts
var en_exports = {};
__export(en_exports, {
  THEY: () => THEY,
  WEEKDAYS: () => WEEKDAYS,
  YOU: () => YOU,
  attackName: () => attackName,
  cap: () => cap,
  caveatText: () => caveatText,
  clock: () => clock,
  confidenceWord: () => confidenceWord,
  verdictText: () => verdictText,
  warningText: () => warningText
});
var THEY = { they: "they", their: "their" };
var YOU = { they: "you", their: "your" };
var WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
function clock(mins) {
  if (mins === null) return "unknown";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${ap}` : `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}
var confidenceWord = {
  high: "high confidence",
  medium: "medium confidence",
  low: "low confidence: treat as a weak guess"
};
var caveatText = {
  gaps_may_stretch: () => "Some of these nights include recording gaps of 3 hours or more, so a stay may look longer than it was.",
  few_nights: () => "Based on only a few nights.",
  few_days: () => "Based on only a few days.",
  shared_with_home: (s) => `${cap(s.they)} spend more weekday daytime at home than here, so this may be an occasional place, not a workplace.`,
  irregular: () => "Another place comes close, so this guess could be the wrong one of two.",
  night_shift_possible: (s) => `${cap(s.their)} routine looks inverted (busy at night, resting by day). This may be night-shift work, which makes these guesses less certain.`
};
var warningText = {
  time_zone_assumed: (v) => `The file has no time zone for some records, so ${v.zone} was assumed. Times of day may be off if that's wrong.`,
  file_truncated: () => "The file seems to end early (it may be cut off). What was readable has been used.",
  records_skipped: (v) => `${v.count} records were skipped because they were broken or incomplete.`,
  long_gaps: (v) => `About ${v.percent}% of the period has no recordings for 3 hours or more at a time. Findings may be stretched over the gaps.`,
  little_data: (v) => `Only ${v.days} days of data, so findings are weak.`,
  multiple_users: (v) => `This file holds ${v.count} different people.`
};
var attackName = {
  rerun_finder: "Run the home finder again",
  hole_edge: "Look for the edge of the removed circle",
  night_edges: "Last point before and first point after each night",
  rim_projection: "Extend vanishing trips by the default circle size",
  trip_ends: "Where trips most often start and stop",
  labels_left: "Labels and place IDs still in the file"
};
var verdictText = {
  found: (m) => `Still found, about ${m} m away`,
  close: (m) => `Narrowed to about ${m} m: a few streets`,
  missed: (m) => `Guess is ${m !== null ? (m / 1e3).toFixed(1) + " km" : "far"} off`,
  nothing: () => "Found nothing"
};
function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ../engine/src/describe/describe.ts
function describeReport(r, s = THEY) {
  const out = [];
  const day = (t) => formatIso(t, 0).slice(0, 10);
  if (r.labels.length > 0) {
    out.push({
      id: "labels",
      title: "The file names places outright",
      statement: `The file itself labels ${r.labels.length} place${r.labels.length === 1 ? "" : "s"} as ${[...new Set(r.labels.map((l) => l.label))].join(", ")}. This is not a guess: anyone with the file can read it.`,
      evidence: [],
      caveats: []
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
        `Seen from ${day(e.firstSeen)} to ${day(e.lastSeen)}.`
      ],
      caveats: r.home.caveats.map((c) => caveatText[c](s)),
      confidence: confidenceWord[r.home.confidence]
    });
  } else {
    out.push({
      id: "home",
      title: "Likely home",
      statement: "No place had enough nights (at least 3) to guess a home.",
      evidence: [],
      caveats: []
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
        `Usually arrives around ${clock(e.typicalArrive)} and leaves around ${clock(e.typicalLeave)}.`
      ],
      caveats: r.work.caveats.map((c) => caveatText[c](s)),
      confidence: confidenceWord[r.work.confidence]
    });
  }
  if (!r.work && r.routine === "works_from_home") {
    out.push({
      id: "work",
      title: "Likely work or study",
      statement: `${cap(s.they)} probably work from home: most weekday daytime is spent at the likely home, and no other place is visited regularly.`,
      evidence: [],
      caveats: []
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
        t.typicalDurationMin !== null ? `A typical trip takes about ${t.typicalDurationMin} minutes.` : ""
      ].filter(Boolean),
      caveats: []
    });
  }
  if (r.busiestDay) {
    const b = r.busiestDay;
    out.push({
      id: "busiest",
      title: "Busiest day",
      statement: `${WEEKDAYS[b.weekday]}s look busiest: about ${b.typicalKm} km of travel on a typical ${WEEKDAYS[b.weekday]}.`,
      evidence: [`The single busiest day was ${b.date}, with about ${b.km} km.`],
      caveats: []
    });
  }
  out.push({
    id: "nights_away",
    title: "Nights away",
    statement: r.nightsAway.count === 0 ? `No nights away from the likely home were found.` : `${cap(s.they)} spent about ${r.nightsAway.count} night${r.nightsAway.count === 1 ? "" : "s"} away from the likely home.`,
    evidence: [
      `Out of ${r.nightsAway.nightsWithData} nights with enough data.`,
      ...r.nightsAway.nights.slice(0, 5).map((n) => `Night of ${n.night}: about ${n.kmFromHome} km from home.`)
    ],
    caveats: []
  });
  if (r.furthest) {
    out.push({
      id: "furthest",
      title: "Furthest point",
      statement: `The furthest point is about ${r.furthest.kmFromHome} km from ${r.furthest.fromHome ? "the likely home" : "the first recorded point"}, on ${r.furthest.day}.`,
      evidence: [],
      caveats: []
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
        `Always guessing the single most common place would be right ${Math.round(p.baseline * 100)}% of the time.`
      ],
      caveats: []
    });
  } else {
    out.push({
      id: "predictability",
      title: "How predictable",
      statement: "Not enough days to test this fairly (needs at least 14).",
      evidence: [],
      caveats: []
    });
  }
  return out;
}
function describeWarnings(r) {
  return r.warnings.map((w) => warningText[w.code](w.values ?? {}));
}

// ../engine/src/random.ts
function secureRandom() {
  const c = globalThis.crypto;
  if (!c?.getRandomValues) {
    throw new Error("No secure random source available; pass one in explicitly.");
  }
  const buf = new Uint32Array(64);
  let i = buf.length;
  return () => {
    if (i >= buf.length) {
      c.getRandomValues(buf);
      i = 0;
    }
    return buf[i++] / 4294967296;
  };
}

// src/cli.ts
import { once } from "node:events";
import { createReadStream, createWriteStream, existsSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { parseArgs } from "node:util";
var VERSION = "0.1.0";
var HELP = `whereleak ${VERSION}: see what your location history gives away, then make a safer copy.
Everything runs on this computer. Nothing is uploaded.

Usage
  whereleak check <file> [--tz <zone>] [--json] [--all]
  whereleak clean <file> [-o <out>] [options]
  whereleak leaktest <file> [--original <file>] [--fail-above <percent>] [--json]

Files
  Google Timeline (iPhone or Android export), Takeout Records.json or
  Semantic Location History, GPX, or CSV with user_id,timestamp,lat,lng.

Clean options
  -o, --out <file>        Where to write the safer copy (default: <name>.safer.<ext>)
  --force                 Replace the output file if it already exists (never the original)
  --radius <m>            Circle radius around home (default 500; work uses 400)
  --place <lat,lng[,m]>   Also hide this place (repeatable)
  --no-auto               Don't hide the likely home/work automatically
  --overnight             Remove overnight stays and every point 10 pm - 6 am
  --blur <minutes>        Round times down to this many minutes
  --precision <decimals>  Round coordinates (3 \u2248 110 m grid)
  --thin <seconds>        Keep at most one point per this many seconds
  --keep-ids              Keep place IDs, labels, names and addresses
  --keep-android-extras   Keep Android raw signals (incl. Wi-Fi scans) and profile

Leak test (for companies: many users in one file)
  --original <file>       The same users before masking. Each place found in it is
                          attacked in <file>; without it, a place counts as exposed
                          when it's found with medium or high confidence
  --fail-above <percent>  Exit with code 3 if more than this share of users' homes
                          are exposed (for CI)
  Results show counts and shares only, never coordinates.

Common
  --tz <zone>             Time zone for files that don't record one (default: this computer's)
  --json                  Machine-readable output (check and leaktest)
  --all                   List every person in a multi-user file

Only check data that is yours, or that you have the right to check.
`;
var UsageError = class extends Error {
};
async function run(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        out: { type: "string", short: "o" },
        radius: { type: "string" },
        place: { type: "string", multiple: true },
        "no-auto": { type: "boolean" },
        overnight: { type: "boolean" },
        blur: { type: "string" },
        precision: { type: "string" },
        thin: { type: "string" },
        "keep-ids": { type: "boolean" },
        "keep-android-extras": { type: "boolean" },
        force: { type: "boolean" },
        original: { type: "string" },
        "fail-above": { type: "string" },
        tz: { type: "string" },
        json: { type: "boolean" },
        all: { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" }
      }
    });
  } catch (e) {
    io.err(`${e.message}

Run "whereleak --help" for usage.
`);
    return 2;
  }
  const { values: o, positionals } = parsed;
  if (o.version) {
    io.out(VERSION + "\n");
    return 0;
  }
  const [cmd, file] = positionals;
  if (o.help || !cmd) {
    io.out(HELP);
    return cmd || o.help ? 0 : 2;
  }
  try {
    if (cmd !== "check" && cmd !== "clean" && cmd !== "leaktest") throw new UsageError(`Unknown command "${cmd}". Use "check", "clean" or "leaktest".`);
    if (!file) throw new UsageError(`Give a file to ${cmd}.`);
    if (!existsSync(file) || !statSync(file).isFile()) throw new UsageError(`Can't find the file ${file}.`);
    const tz = timeZone(o.tz);
    if (cmd === "check") return await check2(file, tz, o, io);
    if (cmd === "leaktest") return await leaktest(file, tz, o, io);
    return await clean(file, tz, o, io);
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message + "\n");
      return 2;
    }
    if (e instanceof FormatError) {
      io.err(
        `${e.message}
whereleak reads Google Timeline exports (iPhone or Android), Takeout Records.json or Semantic Location History, GPX, and CSV with user_id,timestamp,lat,lng.
`
      );
      return 1;
    }
    throw e;
  }
}
function timeZone(flag) {
  const zone = flag ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
  if (!ZoneResolver.isValid(zone)) throw new UsageError(`Unknown time zone "${zone}". Use a name like Asia/Kolkata.`);
  return zone;
}
function num2(v, name, min, max) {
  if (v === void 0) return void 0;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new UsageError(`--${name} must be a number from ${min} to ${max}.`);
  return n;
}
async function parseFile(file, tz) {
  const p = new Parser({ timeZone: tz, fileName: basename(file) });
  for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) p.push(chunk);
  return p.finish();
}
var ll = (p) => `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
async function check2(file, tz, o, io) {
  const result = await parseFile(file, tz);
  const reports = analyseAll(result);
  if (o.json) {
    io.out(JSON.stringify({ file: basename(file), format: result.format, stats: result.stats, warnings: result.warnings, reports }, null, 2) + "\n");
    return 0;
  }
  io.out(header(file, result));
  if (reports.length === 1) io.out(personReport(reports[0]));
  else io.out(crowdReport(reports, !!o.all));
  io.out(
    `
These are guesses from patterns, not facts. Anyone with this file could make the same guesses.
Run "whereleak clean ${basename(file)}" to make a safer copy.
`
  );
  return 0;
}
function header(file, r) {
  const s = r.stats;
  const skipped = Object.entries(s.skippedByReason).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ");
  let out = `
${basename(file)}: ${FORMAT_NAMES[r.format]}
`;
  out += `${s.records.toLocaleString()} records read` + (s.skipped ? `, ${s.skipped.toLocaleString()} skipped (${skipped})` : ", none skipped") + "\n";
  if (s.hasRawSignals) out += "Includes Android raw signals (precise points and Wi-Fi scans).\n";
  if (s.hasProfile) out += "Includes Google's location profile (frequent places).\n";
  return out;
}
function personReport(rep) {
  let out = "";
  const warn = describeWarnings(rep);
  if (warn.length) out += "\n" + warn.map((w) => `! ${w}`).join("\n") + "\n";
  for (const f of describeReport(rep, en_exports.YOU)) {
    out += `
\u25A0 ${f.title}${f.confidence ? ` (${f.confidence})` : ""}
  ${f.statement}
`;
    if (f.id === "home" && rep.home) out += `  Around ${ll(rep.home)}
`;
    if (f.id === "work" && rep.work) out += `  Around ${ll(rep.work)}
`;
    for (const e of f.evidence) out += `  \xB7 ${e}
`;
    for (const c of f.caveats) out += `  \u26A0 ${c}
`;
  }
  return out;
}
function crowdReport(reports, all) {
  const n = reports.length;
  const firm = reports.filter((r) => r.home && r.home.confidence !== "low").length;
  const any = reports.filter((r) => r.home).length;
  const work = reports.filter((r) => r.work && r.work.confidence !== "low").length;
  let out = `
${n} people in this file.
`;
  out += `Likely home found for ${firm} (${pct(firm / n)}) with medium or high confidence, ${any} (${pct(any / n)}) at any confidence.
`;
  out += `Likely workplace found for ${work} (${pct(work / n)}) with medium or high confidence.
`;
  const list = all ? reports : reports.slice(0, 20);
  out += "\nperson".padEnd(26) + "home".padEnd(10) + "work".padEnd(10) + "days\n";
  for (const r of list) {
    out += `${(r.userId ?? "-").slice(0, 24).padEnd(25)}${(r.home?.confidence ?? "none").padEnd(10)}${(r.work?.confidence ?? "none").padEnd(10)}${r.summary.days}
`;
  }
  if (!all && n > 20) out += `\u2026 and ${n - 20} more (use --all)
`;
  return out;
}
function pct(x) {
  return `${Math.round(x * 100)}%`;
}
var LEAK_EXIT = 3;
async function leaktest(file, tz, o, io) {
  const limit = num2(o["fail-above"], "fail-above", 0, 100);
  if (o.original !== void 0 && (!existsSync(o.original) || !statSync(o.original).isFile())) throw new UsageError(`Can't find the file ${o.original}.`);
  const masked = await parseFile(file, tz);
  const original = o.original !== void 0 ? await parseFile(o.original, tz) : void 0;
  const r = leakTest(masked, original);
  const over = limit !== void 0 && r.home.share * 100 > limit;
  if (o.json) {
    io.out(JSON.stringify({ file: basename(file), original: o.original !== void 0 ? basename(o.original) : null, failAbove: limit ?? null, failed: over, result: r }, null, 2) + "\n");
  } else {
    io.out(leakText(file, r, o.original));
    if (limit !== void 0)
      io.out(over ? `
FAILED: ${pct(r.home.share)} of homes exposed, above the limit of ${limit}%.
` : `
Passed: ${pct(r.home.share)} of homes exposed, within the limit of ${limit}%.
`);
  }
  return over ? LEAK_EXIT : 0;
}
function leakText(file, r, original) {
  const n = r.users;
  let out = `
Leak test: ${basename(file)}${original ? ` against ${basename(original)}` : ""}
${n} users.

`;
  const line = (label, t) => r.mode === "compare" ? `${label}: found within ${r.foundM} m for ${t.exposed} of ${n} users (${pct(t.share)}); narrowed to within ${r.closeM} m for ${t.close} more.
` : `${label}: found with medium or high confidence for ${t.exposed} of ${n} users (${pct(t.share)}).
`;
  out += line("Homes", r.home) + line("Workplaces", r.work);
  if (r.mode === "compare" && r.byAttack) {
    out += "\nHomes found within " + r.foundM + " m, by attack:\n";
    for (const [id, count] of Object.entries(r.byAttack)) out += `  ${String(count).padStart(4)}  ${en_exports.attackName[id]}
`;
    if (r.removedUsers) out += `
${r.removedUsers} users have no data left in the masked file, so they count as not exposed.
`;
    out += "\nA place counts as found when any of the six attacks lands within " + r.foundM + " m of where it was in the original.\n";
  } else {
    out += "\nWithout --original this measures how confidently each place can be guessed, not whether the guess is right.\nAdd --original <file> to attack the masked file against the unmasked one.\n";
  }
  out += "These are measurements from known attacks; a cleverer attacker could do better. Not legal advice.\n";
  return out;
}
function parsePlace(s) {
  const [a, b, c] = s.split(",").map((x) => Number(x.trim()));
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) {
    throw new UsageError(`--place needs "lat,lng" or "lat,lng,radius", got "${s}".`);
  }
  const radiusM = c !== void 0 && Number.isFinite(c) && c > 0 ? c : 500;
  return { lat: a, lng: b, radiusM, label: "chosen place" };
}
async function clean(file, tz, o, io) {
  const radius = num2(o.radius, "radius", 100, 5e3);
  const blurMinutes = num2(o.blur, "blur", 0, 1440) ?? 0;
  const precision = num2(o.precision, "precision", 1, 6);
  const thinSeconds = num2(o.thin, "thin", 0, 86400) ?? 0;
  const original = await parseFile(file, tz);
  const reports = analyseAll(original);
  const places = [];
  if (!o["no-auto"]) {
    for (const p of suggestPlaces(reports)) places.push(radius && p.label === "home" ? { ...p, radiusM: radius } : p);
  }
  for (const s of o.place ?? []) places.push(parsePlace(s));
  if (places.length === 0 && !o.overnight && !blurMinutes && precision === void 0 && !thinSeconds) {
    io.err(
      "No likely home or work was found and no place was named, so no areas will be removed; the copy only loses identifiers and extras.\nUse --place lat,lng to hide a place, or --overnight to remove nights.\n"
    );
  }
  const holes = planHoles(places, secureRandom());
  const opts = {
    places,
    timeZone: tz,
    removeOvernight: !!o.overnight,
    removeIds: !o["keep-ids"],
    blurMinutes,
    precisionDecimals: precision ?? null,
    thinSeconds,
    stripAndroidExtras: !o["keep-android-extras"]
  };
  const outPath = o.out ?? defaultOut(file);
  checkOutPath(file, outPath, !!o.force);
  const cleaner = new Cleaner(holes, opts, original.format, basename(file));
  try {
    await writeAtomically(outPath, async (write) => {
      for await (const chunk of createReadStream(file, { encoding: "utf8", highWaterMark: 1 << 20 })) await write(cleaner.push(chunk));
      await write(cleaner.finish());
    });
  } catch (e) {
    if (e instanceof FormatError) throw e;
    io.err(`Couldn't write the safer copy to ${outPath}: ${e.message}
Nothing was written.
`);
    return 1;
  }
  const cleaned = await parseFile(outPath, tz);
  const ev = evaluateCleaning(original, cleaned, { precisionDecimals: opts.precisionDecimals, blurMinutes });
  const st = cleaner.stats;
  let out = `
Safer copy written to ${outPath}
`;
  out += `Hid ${places.length} place${places.length === 1 ? "" : "s"} inside circles whose centres were moved at random.
`;
  out += `Removed ${st.removed.inHole.toLocaleString()} records inside those circles`;
  if (st.removed.overnight) out += `, ${st.removed.overnight.toLocaleString()} overnight`;
  if (st.removed.thinned) out += `, ${st.removed.thinned.toLocaleString()} by thinning`;
  if (st.removed.androidExtras) out += `, ${st.removed.androidExtras.toLocaleString()} Android extras`;
  if (st.removed.memories) out += `, ${st.removed.memories} trip memories`;
  if (st.removed.unchecked) out += `, ${st.removed.unchecked.toLocaleString()} it couldn't check`;
  out += ".\n";
  if (st.identifiersRemoved) out += `Removed ${st.identifiersRemoved.toLocaleString()} place IDs, labels, names and addresses.
`;
  out += evaluationText(ev);
  out += "\nThis copy is safer, not anonymous. Patterns that remain can still say a lot about a person;\nshare it only with people and services you trust.\n";
  io.out(out);
  return 0;
}
function checkOutPath(file, outPath, force) {
  if (!existsSync(outPath)) return;
  const a = statSync(file);
  const b = statSync(outPath);
  if (a.dev === b.dev && a.ino === b.ino) throw new UsageError("The safer copy can't overwrite the original. Choose another --out.");
  if (!b.isFile()) throw new UsageError(`${outPath} isn't a file. Choose another --out.`);
  if (!force) throw new UsageError(`${outPath} already exists. Use --force to replace it, or choose another --out.`);
}
async function writeAtomically(outPath, body) {
  const tmp = join(dirname(outPath), `.${basename(outPath)}.${process.pid}.${Date.now()}.tmp`);
  const ws = createWriteStream(tmp, { encoding: "utf8", flags: "wx" });
  let failed = null;
  ws.on("error", (e) => failed = e);
  try {
    await once(ws, "open");
    await body(async (s) => {
      if (failed) throw failed;
      if (s && !ws.write(s)) await once(ws, "drain");
    });
    ws.end();
    await once(ws, "finish");
    if (failed) throw failed;
    renameSync(tmp, outPath);
  } catch (e) {
    ws.destroy();
    rmSync(tmp, { force: true });
    throw e;
  }
}
function defaultOut(file) {
  const ext = extname(file) || ".json";
  return join(dirname(file), basename(file, ext) + ".safer" + ext);
}
function evaluationText(ev) {
  const users = ev.users;
  let out = "\nWhat a stranger could still work out from the safer copy:\n";
  if (users.length === 1) {
    const u = users[0];
    if (!u.home) return out + "  No likely home was found in the original, so there was nothing to test against.\n";
    for (const a of u.home.attacks) out += `  ${en_exports.attackName[a.id].padEnd(52)} ${en_exports.verdictText[a.verdict](a.errorM)}
`;
    const v = u.home.verdict;
    out += v === "found" ? "  \u26A0 Your likely home can still be found. Try a bigger --radius and --overnight.\n" : v === "close" ? "  \u26A0 Your likely home can still be narrowed to a few streets. A bigger --radius and --overnight help.\n" : "  None of these methods found your likely home within 500 m.\n";
    const us = u.usefulness;
    out += `
Usefulness kept: ${pct(us.fixesKept)} of points, ${pct(us.daysKept)} of days, about ${pct(us.distanceKept)} of distance travelled.
`;
    return out;
  }
  const withHome = users.filter((u) => u.home);
  const found = withHome.filter((u) => u.home.verdict === "found").length;
  const close = withHome.filter((u) => u.home.verdict === "close").length;
  out += `  Of ${withHome.length} people with a likely home: still found within 150 m for ${found}, narrowed to 500 m for ${close}.
`;
  return out;
}

// src/action.ts
var input = (env, name) => (env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
var escapeCommand = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
var pct2 = (x) => `${Math.round(x * 100)}%`;
function summary(file, original, limit, failed, r) {
  const rows = [
    `| | Exposed | Share |`,
    `|---|---|---|`,
    `| Homes | ${r.home.exposed} of ${r.users} | **${pct2(r.home.share)}** |`,
    `| Workplaces | ${r.work.exposed} of ${r.users} | ${pct2(r.work.share)} |`
  ];
  const how = r.mode === "compare" ? `A place counts as exposed when any of six attacks on \`${file}\` lands within ${r.foundM} m of where it is in \`${original}\`.` : `A place counts as exposed when it can be found with medium or high confidence. Add \`original\` to attack a masked file against the unmasked one.`;
  return [
    `### whereleak leak test: ${failed ? "failed" : "passed"}`,
    ``,
    `${pct2(r.home.share)} of homes exposed; the limit is ${limit}%.`,
    ``,
    ...rows,
    ``,
    how,
    ``,
    `Measured on this runner; nothing was uploaded. Results show shares only, never coordinates. Not legal advice.`,
    ``
  ].join("\n");
}
async function runAction(env, io) {
  const file = input(env, "file");
  const original = input(env, "original");
  const limitText = input(env, "fail-above") || "5";
  const tz = input(env, "timezone") || "UTC";
  if (!file) {
    io.out("::error title=whereleak::The 'file' input is required.\n");
    return 1;
  }
  const args = ["leaktest", "--json", `--fail-above=${limitText}`, `--tz=${tz}`];
  if (original) args.push(`--original=${original}`);
  args.push("--", file);
  let out = "";
  let err = "";
  const code = await run(args, { out: (s) => out += s, err: (s) => err += s });
  if (code !== 0 && code !== LEAK_EXIT) {
    io.out(`::error title=whereleak::${escapeCommand(err.trim() || "The leak test could not run.")}
`);
    return 1;
  }
  const j = JSON.parse(out);
  const r = j.result;
  io.out(`whereleak: ${r.users} users; homes exposed ${pct2(r.home.share)}, workplaces ${pct2(r.work.share)}; limit ${j.failAbove}%.
`);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(
      env.GITHUB_OUTPUT,
      [`users=${r.users}`, `home-share=${(r.home.share * 100).toFixed(1)}`, `work-share=${(r.work.share * 100).toFixed(1)}`, `failed=${j.failed}`, ""].join("\n")
    );
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(file, original || null, j.failAbove, j.failed, r));
  if (j.failed) {
    io.out(`::error title=whereleak::${escapeCommand(`${pct2(r.home.share)} of homes in ${file} can be found, above the limit of ${j.failAbove}%.`)}
`);
    return 1;
  }
  return 0;
}

// src/action-main.ts
runAction(process.env, { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }).then(
  (code) => {
    process.exitCode = code;
  },
  (e) => {
    process.stdout.write(`::error title=whereleak::${String(e.message).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}
`);
    process.exitCode = 1;
  }
);
