import { decimalsOf, fromE7, parseCoord, roundTo } from "../formats/coords";
import { distance } from "../geo";
import { DAY, HOUR, MINUTE, ZoneResolver, formatLike, localParts, parseTime, resolveTime } from "../time";
import type { LatLng } from "../types";
import { resolvedOptions, type CleanOptions, type Hole } from "./plan";

export interface CleanStats {
  elementsIn: number;
  elementsOut: number;
  fixesIn: number;
  fixesOut: number;
  removed: {
    inHole: number;
    overnight: number;
    thinned: number;
    androidExtras: number;
    memories: number;
    /** Records the cleaner could not check (unknown kinds, broken or implausible times), dropped rather than copied. */
    unchecked: number;
  };
  identifiersRemoved: number;
}

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Keys that name or identify a place, device or person, removed with removeIds. */
const ID_KEYS = new Set([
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
  "editConfirmationStatus",
]);

/**
 * Wi-Fi scans and device addresses, always removed. Access points can be looked up to a
 * street address, and they carry no coordinate the hole check could test.
 */
const ALWAYS_DROP_KEYS = new Set(["accessPoints", "activeWifiScan", "wifiScan", "locationMetadata", "mac"]);

const TIME_KEYS = new Set([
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
  "deliveryTime",
]);

/** Shared rules and counters while cleaning one file. */
export class CleanContext {
  readonly o: ReturnType<typeof resolvedOptions>;
  readonly zone: ZoneResolver;
  readonly stats: CleanStats = {
    elementsIn: 0,
    elementsOut: 0,
    fixesIn: 0,
    fixesOut: 0,
    removed: { inHole: 0, overnight: 0, thinned: 0, androidExtras: 0, memories: 0, unchecked: 0 },
    identifiersRemoved: 0,
  };
  private readonly lastKept = new Map<string, number>();

  constructor(
    readonly holes: Hole[],
    opts: CleanOptions,
  ) {
    this.o = resolvedOptions(opts);
    this.zone = new ZoneResolver(ZoneResolver.isValid(this.o.timeZone) ? this.o.timeZone : "UTC");
  }

  inHole(p: LatLng, userId: string | null = null): boolean {
    for (const h of this.holes) {
      if (h.userId != null && h.userId !== userId) continue;
      if (distance(h.lat, h.lng, p.lat, p.lng) <= h.radiusM) return true;
    }
    return false;
  }

  time(v: unknown, hintOff?: number | null): { t: number; off: number } | null {
    const p = parseTime(v);
    if (!p) return null;
    const r = resolveTime(p, this.zone, hintOff);
    return { t: r.t, off: r.off };
  }

  isNight(t: number, off: number): boolean {
    const h = localParts(t, off).hour;
    return h >= 22 || h < 6;
  }

  /** Does [start, end] overlap the local 22:00-06:00 windows by at least `minMs` in total? */
  overlapsNight(start: number, end: number, off: number, minMs = 60 * MINUTE): boolean {
    const local0 = start + off * MINUTE;
    const local1 = end + off * MINUTE;
    let ms = 0;
    // Night k runs from 22:00 on local day k-1 to 06:00 on local day k.
    for (let k = Math.floor((local0 + 2 * HOUR) / DAY); k * DAY - 2 * HOUR < local1; k++) {
      const a = Math.max(local0, k * DAY - 2 * HOUR);
      const b = Math.min(local1, k * DAY + 6 * HOUR);
      if (b > a) ms += b - a;
      if (ms >= minMs) return true;
    }
    return false;
  }

  /** Thinning: keep this fix if enough time passed since the last one kept on this stream. */
  keepThin(stream: string, t: number): boolean {
    if (this.o.thinSeconds <= 0) return true;
    const last = this.lastKept.get(stream);
    if (last !== undefined && t - last < this.o.thinSeconds * 1000 && t >= last) return false;
    this.lastKept.set(stream, t);
    return true;
  }

  /** Blur a time value, keeping its original style. */
  blurTime(v: unknown, hintOff?: number | null): unknown {
    if (this.o.blurMinutes <= 0) return v;
    const r = this.time(v, hintOff);
    if (!r) return v;
    const step = this.o.blurMinutes * MINUTE;
    // Round in local time so "08:07" becomes "08:00", not an odd UTC boundary.
    const local = r.t + r.off * MINUTE;
    const t = Math.floor(local / step) * step - r.off * MINUTE;
    return formatLike(v, t, r.off);
  }

  roundNum(v: number): number {
    return this.o.precisionDecimals === null ? v : roundTo(v, this.o.precisionDecimals);
  }

  /** Rewrite a coordinate string ("geo:…" or "…°, …°") at reduced precision. */
  coordString(s: string): string {
    if (this.o.precisionDecimals === null) return s;
    const c = parseCoord(s);
    if (typeof c === "string") return s;
    const d = Math.min(this.o.precisionDecimals, decimalsOf(s) || this.o.precisionDecimals);
    const lat = roundTo(c.lat, d).toFixed(d);
    const lng = roundTo(c.lng, d).toFixed(d);
    return /^geo:/i.test(s.trim()) ? `geo:${lat},${lng}` : `${lat}°, ${lng}°`;
  }

  /** Every coordinate inside a nested value. */
  collectCoords(node: unknown, out: LatLng[] = []): LatLng[] {
    if (typeof node === "string") {
      if (/^geo:/i.test(node) || node.includes("°")) {
        const c = parseCoord(node);
        if (typeof c !== "string") out.push(c);
      }
      return out;
    }
    if (Array.isArray(node)) {
      for (const x of node) this.collectCoords(x, out);
      return out;
    }
    if (!isObj(node)) return out;
    for (const [a, b] of [
      ["latitudeE7", "longitudeE7"],
      ["latE7", "lngE7"],
      ["centerLatE7", "centerLngE7"],
    ] as const) {
      if (node[a] != null && node[b] != null) {
        const lat = fromE7(node[a]);
        const lng = fromE7(node[b]);
        if (lat !== null && lng !== null) out.push({ lat, lng });
      }
    }
    for (const v of Object.values(node)) if (typeof v === "object" || typeof v === "string") this.collectCoords(v, out);
    return out;
  }

  anyInHole(node: unknown, userId: string | null = null): boolean {
    return this.collectCoords(node).some((c) => this.inHole(c, userId));
  }

  /** Apply precision, time blur and identifier removal to a nested value, in place. */
  rewriteDeep(node: unknown, hintOff?: number | null): void {
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const v = node[i];
        if (typeof v === "string") node[i] = this.coordString(v);
        else this.rewriteDeep(v, hintOff);
      }
      return;
    }
    if (!isObj(node)) return;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (ALWAYS_DROP_KEYS.has(k) || (this.o.removeIds && ID_KEYS.has(k))) {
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
}
