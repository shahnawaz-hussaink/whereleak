/** Helpers kept separate from the engine on purpose: the generator must not share its assumptions. */

export type Rng = () => number;

export function rng(seed: number): Rng {
  let s = seed >>> 0 || 1;
  // xorshift32: a different generator from the engine's, deliberately.
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

export function gauss(r: Rng): number {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export function pick<T>(r: Rng, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)]!;
}

export function between(r: Rng, a: number, b: number): number {
  return a + (b - a) * r();
}

const EARTH = 6_371_000;

export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toR = Math.PI / 180;
  const x = (bLng - aLng) * toR * Math.cos(((aLat + bLat) / 2) * toR);
  const y = (bLat - aLat) * toR;
  return Math.sqrt(x * x + y * y) * EARTH;
}

/** Move a point by dx/dy metres (east/north). */
export function offset(lat: number, lng: number, dx: number, dy: number): { lat: number; lng: number } {
  return {
    lat: lat + (dy / EARTH) * (180 / Math.PI),
    lng: lng + (dx / (EARTH * Math.cos((lat * Math.PI) / 180))) * (180 / Math.PI),
  };
}

export function jitter(r: Rng, p: { lat: number; lng: number }, sigmaM: number): { lat: number; lng: number } {
  return offset(p.lat, p.lng, gauss(r) * sigmaM, gauss(r) * sigmaM);
}

/** Offset in minutes for an IANA zone at a UTC instant. */
const fmtCache = new Map<string, Intl.DateTimeFormat>();
export function zoneOffset(zone: string, utcMs: number): number {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, timeZoneName: "longOffset" });
    fmtCache.set(zone, f);
  }
  const name = f.formatToParts(new Date(utcMs)).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /GMT([+-])(\d{2}):?(\d{2})?/.exec(name);
  if (!m) return 0;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
}

/** UTC instant for a wall-clock time (given as ms, read as if UTC) in a zone. */
export function wallToUtc(zone: string, wallMs: number): number {
  let off = zoneOffset(zone, wallMs);
  off = zoneOffset(zone, wallMs - off * 60_000);
  return wallMs - off * 60_000;
}

export function isoWithOffset(utcMs: number, off: number): string {
  const d = new Date(utcMs + off * 60_000);
  const sign = off < 0 ? "-" : "+";
  const a = Math.abs(off);
  return (
    d.toISOString().slice(0, 23) +
    sign +
    String(Math.floor(a / 60)).padStart(2, "0") +
    ":" +
    String(a % 60).padStart(2, "0")
  );
}

/** Invented, obviously fake place ID. */
export function fakePlaceId(name: string): string {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return "ChIJ_INVENTED_" + h.toString(36).toUpperCase();
}
