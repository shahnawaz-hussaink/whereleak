import { distance } from "../geo";
import { ZoneResolver, parseTime, resolveTime } from "../time";
import type { Dataset, FileLabel, FixColumns, LatLng, Move, ParseStats, SkipReason, Stay } from "../types";
import { parseCoord } from "./coords";

/** No single visit or journey lasts over a month; longer ones are broken records. */
export const MAX_SPAN_MS = 31 * 24 * 3_600_000;

/** Growable columnar fix store. */
export class FixBuilder {
  n = 0;
  private cap = 1024;
  t = new Float64Array(this.cap);
  lat = new Float64Array(this.cap);
  lng = new Float64Array(this.cap);
  off = new Int16Array(this.cap);

  push(t: number, off: number, lat: number, lng: number): void {
    if (this.n === this.cap) this.grow();
    const i = this.n++;
    this.t[i] = t;
    this.off[i] = off;
    this.lat[i] = lat;
    this.lng[i] = lng;
  }

  private grow(): void {
    this.cap *= 2;
    const g = <T extends Float64Array | Int16Array>(a: T, C: new (n: number) => T): T => {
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
  finish(): FixColumns {
    const n = this.n;
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    const t = this.t;
    let sorted = true;
    for (let i = 1; i < n; i++) if (t[i]! < t[i - 1]!) { sorted = false; break; }
    if (!sorted) idx.sort((a, b) => t[a]! - t[b]! || a - b);
    const out: FixColumns = {
      n: 0,
      t: new Float64Array(n),
      lat: new Float64Array(n),
      lng: new Float64Array(n),
      off: new Int16Array(n),
    };
    let m = 0;
    for (let k = 0; k < n; k++) {
      const i = idx[k]!;
      if (m > 0 && out.t[m - 1] === t[i] && out.lat[m - 1] === this.lat[i] && out.lng[m - 1] === this.lng[i]) continue;
      out.t[m] = t[i]!;
      out.lat[m] = this.lat[i]!;
      out.lng[m] = this.lng[i]!;
      out.off[m] = this.off[i]!;
      m++;
    }
    out.n = m;
    out.t = out.t.subarray(0, m);
    out.lat = out.lat.subarray(0, m);
    out.lng = out.lng.subarray(0, m);
    out.off = out.off.subarray(0, m);
    return out;
  }
}

export class DatasetBuilder {
  readonly fixes = new FixBuilder();
  readonly stays: Stay[] = [];
  readonly moves: Move[] = [];
  constructor(readonly userId: string | null) {}

  finish(): Dataset {
    this.stays.sort((a, b) => a.start - b.start);
    this.moves.sort((a, b) => a.start - b.start);
    return { userId: this.userId, fixes: this.fixes.finish(), stays: this.stays, moves: this.moves };
  }
}

/** Shared state while reading one file: time zone, counters, per-user builders. */
export class ParseSink {
  readonly stats: ParseStats;
  readonly labels: FileLabel[] = [];
  readonly users = new Map<string | null, DatasetBuilder>();
  truncated = false;

  constructor(readonly zone: ZoneResolver) {
    this.stats = {
      elements: 0,
      records: 0,
      skipped: 0,
      skippedByReason: {},
      timeZoneAssumed: false,
      assumedTimeZone: null,
      hasRawSignals: false,
      hasProfile: false,
    };
  }

  user(id: string | null = null): DatasetBuilder {
    let b = this.users.get(id);
    if (!b) {
      b = new DatasetBuilder(id);
      this.users.set(id, b);
    }
    return b;
  }

  skip(reason: SkipReason, count = 1): void {
    this.stats.skipped += count;
    this.stats.skippedByReason[reason] = (this.stats.skippedByReason[reason] ?? 0) + count;
  }

  /** Parse a time value; `hintOff` is an offset the file gives separately (Android). */
  time(v: unknown, hintOff?: number | null): { t: number; off: number } | null {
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
  coord(v: unknown): LatLng | null {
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

  fix(userId: string | null, t: number, off: number, p: LatLng): void {
    this.user(userId).fixes.push(t, off, p.lat, p.lng);
    this.stats.records++;
  }

  stay(userId: string | null, s: Stay): void {
    if (s.end - s.start > MAX_SPAN_MS) return this.skip("implausible_time");
    const u = this.user(userId);
    u.stays.push(s);
    // A stay is also two observations: arriving and leaving.
    u.fixes.push(s.start, s.off, s.lat, s.lng);
    if (s.end > s.start) u.fixes.push(s.end, s.endOff ?? s.off, s.lat, s.lng);
    this.stats.records++;
  }

  /** Record a label the file states, once per labelled place (files repeat them on every visit). */
  addLabel(l: FileLabel): void {
    const dup = this.labels.some(
      (x) =>
        x.userId === l.userId &&
        x.label.toLowerCase() === l.label.toLowerCase() &&
        ((l.placeId !== undefined && x.placeId === l.placeId) || distance(x.lat, x.lng, l.lat, l.lng) < 100),
    );
    if (!dup) this.labels.push(l);
  }

  move(userId: string | null, m: Move): void {
    if (m.end - m.start > MAX_SPAN_MS) return this.skip("implausible_time");
    const u = this.user(userId);
    u.moves.push(m);
    u.fixes.push(m.start, m.off, m.from.lat, m.from.lng);
    u.fixes.push(m.end, m.off, m.to.lat, m.to.lng);
    this.stats.records++;
  }
}
