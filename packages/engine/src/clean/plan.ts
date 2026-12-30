import type { Report } from "../analyse/report";
import { destination, distance } from "../geo";
import type { Random } from "../random";
import type { LatLng } from "../types";

/** A place the person wants hidden. */
export interface SensitivePlace extends LatLng {
  radiusM: number;
  label?: string;
  /** For multi-user CSVs; omit to apply to everyone. */
  userId?: string | null;
}

/** The area actually removed: same radius, centre moved so it doesn't mark the place. */
export interface Hole extends LatLng {
  radiusM: number;
  userId?: string | null;
}

export interface CleanOptions {
  places: SensitivePlace[];
  /**
   * How far the hole's centre may move, as a share of its radius. The place
   * always stays inside the hole with a margin of (1 - shift) × radius.
   */
  shiftFraction?: number;
  /**
   * Grow each hole by a random 0-N share of its radius, so an attacker can't
   * rely on the default size to project vanishing trips inward.
   */
  radiusJitter?: number;
  /** Drop stays overlapping 22:00-06:00 by an hour or more, and every fix in that window. */
  removeOvernight?: boolean;
  /** Remove place IDs, Google's Home/Work labels, names, addresses, device tags. */
  removeIds?: boolean;
  /** Round every time down to this many minutes (0 = keep). */
  blurMinutes?: number;
  /** Round coordinates to this many decimals (3 ≈ 110 m grid). */
  precisionDecimals?: number | null;
  /** Keep at most one fix per this many seconds (0 = keep all). */
  thinSeconds?: number;
  /** Remove Android rawSignals (incl. Wi-Fi scans) and userLocationProfile. */
  stripAndroidExtras?: boolean;
  /** Same zone as used for parsing, for files without offsets. */
  timeZone?: string;
}

export const DEFAULT_HOME_RADIUS_M = 500;
export const DEFAULT_WORK_RADIUS_M = 400;

export function resolvedOptions(o: CleanOptions): Required<Omit<CleanOptions, "timeZone">> & { timeZone: string } {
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
    timeZone: o.timeZone ?? "UTC",
  };
}

/**
 * Move each circle's centre by a random amount (uniform over a disk of
 * radius shift × r), so the middle of the hole is not the place itself, and
 * grow its radius by a random amount so its size isn't predictable either.
 * The place always stays inside, at least (1 - shift) × r from the edge.
 */
export function planHoles(places: SensitivePlace[], random: Random, shiftFraction = 0.6, radiusJitter = 0.6): Hole[] {
  return places.map((p) => {
    const maxShift = p.radiusM * shiftFraction;
    const d = Math.sqrt(random()) * maxShift;
    const c = destination(p, random() * 2 * Math.PI, d);
    const radiusM = Math.round(p.radiusM * (1 + random() * radiusJitter));
    return { lat: c.lat, lng: c.lng, radiusM, ...(p.userId !== undefined ? { userId: p.userId } : {}) };
  });
}

/** Default places to hide: likely home and work for each person, plus places the file labels outright. */
export function suggestPlaces(reports: Report[]): SensitivePlace[] {
  const out: SensitivePlace[] = [];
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
