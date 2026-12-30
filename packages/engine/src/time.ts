/**
 * Time handling. Every record keeps the UTC offset of the place it was
 * recorded in, so "10 pm" means 10 pm where the person was, not where the
 * file is opened.
 */

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export interface ParsedTime {
  /** Epoch ms. For floating times this is the wall clock read as if it were UTC. */
  t: number;
  /** Offset in minutes if the string stated one (e.g. +05:30 → 330). */
  off: number | null;
  /** True when the string had no zone at all ("2024-01-01 08:00"). */
  floating: boolean;
}

/** Location history can't predate consumer GPS phones, or be from the far future. */
export const MIN_TIME = Date.UTC(1995, 0, 1);
export const MAX_TIME = Date.UTC(2100, 0, 1);

/** Parse ISO 8601 strings, epoch seconds or epoch milliseconds. Returns null if unusable or implausible. */
export function parseTime(value: unknown): ParsedTime | null {
  const p = parseTimeRaw(value);
  return p && p.t >= MIN_TIME && p.t < MAX_TIME ? p : null;
}

const ISO =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

function parseTimeRaw(value: unknown): ParsedTime | null {
  if (typeof value === "number") return fromEpoch(value);
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (s === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return fromEpoch(Number(s));
  const m = ISO.exec(s);
  if (!m) return null;
  const [, y, mo, d, h, mi, sec, frac, zone] = m;
  const ms = frac ? Math.round(Number("0." + frac) * 1000) : 0;
  const wall = Date.UTC(+y!, +mo! - 1, +d!, +h!, +mi!, sec ? +sec : 0, ms);
  if (!Number.isFinite(wall) || +mo! < 1 || +mo! > 12 || +d! < 1 || +d! > 31 || +h! > 23 || +mi! > 59 || (sec !== undefined && +sec > 60)) return null;
  if (!zone) return { t: wall, off: null, floating: true };
  if (zone.toUpperCase() === "Z") return { t: wall, off: null, floating: false };
  const sign = zone[0] === "-" ? -1 : 1;
  const digits = zone.slice(1).replace(":", "");
  const off = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4) || 0));
  if (Math.abs(off) > 18 * 60) return null;
  return { t: wall - off * MINUTE, off, floating: false };
}

function fromEpoch(n: number): ParsedTime | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  // Below 1e11 it is seconds (1e11 s is year 5138; 1e11 ms is 1973).
  const t = n < 1e11 ? n * 1000 : n;
  return { t: Math.round(t), off: null, floating: false };
}

/**
 * Resolves offsets for an IANA zone using Intl, which is part of ECMAScript
 * and available in browsers, workers and Node.
 */
export class ZoneResolver {
  private readonly fmt: Intl.DateTimeFormat | null;
  private readonly cache = new Map<number, number>();

  constructor(readonly zone: string) {
    if (zone === "UTC") {
      this.fmt = null;
      return;
    }
    this.fmt = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
  }

  static isValid(zone: string): boolean {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }

  /** Offset in minutes at instant `t`. */
  offsetAt(t: number): number {
    if (!this.fmt) return 0;
    // Zone rules change on 15-minute boundaries at the finest.
    const bucket = Math.floor(t / (15 * MINUTE));
    const hit = this.cache.get(bucket);
    if (hit !== undefined) return hit;
    const name = this.fmt.formatToParts(new Date(bucket * 15 * MINUTE)).find((p) => p.type === "timeZoneName")?.value;
    let off = 0;
    const m = name ? /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name) : null;
    if (m) off = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    if (this.cache.size > 50_000) this.cache.clear();
    this.cache.set(bucket, off);
    return off;
  }

  /** Converts a floating wall-clock time (read as UTC) to an instant. */
  fromWall(wall: number): { t: number; off: number } {
    let off = this.offsetAt(wall);
    off = this.offsetAt(wall - off * MINUTE);
    return { t: wall - off * MINUTE, off };
  }
}

/** Turn a parsed time into an instant plus offset, using the resolver when the file gave no offset. */
export function resolveTime(p: ParsedTime, zone: ZoneResolver, hintOff?: number | null): { t: number; off: number; assumed: boolean } {
  if (p.off !== null) return { t: p.t, off: p.off, assumed: false };
  if (p.floating) {
    if (hintOff != null) return { t: p.t - hintOff * MINUTE, off: hintOff, assumed: false };
    const r = zone.fromWall(p.t);
    return { ...r, assumed: true };
  }
  if (hintOff != null) return { t: p.t, off: hintOff, assumed: false };
  return { t: p.t, off: zone.offsetAt(p.t), assumed: true };
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
  /** Minutes since local midnight. */
  minuteOfDay: number;
}

export function localParts(t: number, off: number): LocalParts {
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
    minuteOfDay: hour * 60 + minute,
  };
}

/** Local calendar date, "YYYY-MM-DD". */
export function dayKey(t: number, off: number): string {
  return new Date(t + off * MINUTE).toISOString().slice(0, 10);
}

/** The night a moment belongs to, named by its evening's date (02:00 on the 5th → night of the 4th). */
export function nightKey(t: number, off: number): string {
  return new Date(t + off * MINUTE - 12 * HOUR).toISOString().slice(0, 10);
}

/** Hour of the week, 0 = Monday 00:00-00:59 … 167 = Sunday 23:00. */
export function hourOfWeek(t: number, off: number): number {
  const p = localParts(t, off);
  return p.weekday * 24 + p.hour;
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, "0");
}

/** Format an instant in its own local offset: 2024-01-01T08:00:00.000+05:30. */
export function formatIso(t: number, off: number | null, withMs = true): string {
  if (off === null) {
    const s = new Date(t).toISOString();
    return withMs ? s : s.replace(/\.\d{3}Z$/, "Z");
  }
  const d = new Date(t + off * MINUTE);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  const base =
    `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return base + (withMs ? "." + pad(d.getUTCMilliseconds(), 3) : "") + `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** Re-format a time in the same style the source used (keeps Z vs offset vs epoch). */
export function formatLike(original: unknown, t: number, off: number): string | number {
  if (typeof original === "number") return original > 1e11 ? t : Math.round(t / 1000);
  const s = typeof original === "string" ? original.trim() : "";
  const epoch = /^(\d+)(?:\.\d+)?$/.exec(s);
  if (epoch) return epoch[1]!.length >= 12 ? String(t) : String(Math.round(t / 1000));
  const p = parseTime(s);
  const withMs = /[.,]\d/.test(s);
  if (p && p.floating) {
    const w = new Date(t + off * MINUTE).toISOString().slice(0, withMs ? 23 : 19);
    return s.includes("T") ? w : w.replace("T", " ");
  }
  if (p && p.off === null) return formatIso(t, null, withMs);
  return formatIso(t, off, withMs);
}
