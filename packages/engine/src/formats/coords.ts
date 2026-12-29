import { isValidLatLng } from "../geo";
import type { LatLng } from "../types";

const GEO = /^geo:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i;
const DEG = /^\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?\s*$/;

export type CoordResult = LatLng | "missing" | "bad";

function check(lat: number, lng: number): CoordResult {
  return isValidLatLng(lat, lng) ? { lat, lng } : "bad";
}

/** Google stores E7 integers; some old exports overflowed signed 32-bit. */
export function fromE7(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  const fixed = n > 1_800_000_000 ? n - 4_294_967_296 : n;
  return fixed / 1e7;
}

/** Parse any coordinate shape found in Google, GPX or CSV data. */
export function parseCoord(v: unknown): CoordResult {
  if (v == null) return "missing";
  if (typeof v === "string") {
    const g = GEO.exec(v) ?? DEG.exec(v);
    if (!g) return "bad";
    return check(Number(g[1]), Number(g[2]));
  }
  if (typeof v !== "object") return "bad";
  const o = v as Record<string, unknown>;
  if (typeof o.latLng === "string") return parseCoord(o.latLng);
  if (typeof o.LatLng === "string") return parseCoord(o.LatLng);
  if (typeof o.point === "string") return parseCoord(o.point);
  if (o.latitudeE7 != null || o.longitudeE7 != null) {
    const lat = fromE7(o.latitudeE7);
    const lng = fromE7(o.longitudeE7);
    return lat === null || lng === null ? "missing" : check(lat, lng);
  }
  if (o.latE7 != null || o.lngE7 != null) {
    const lat = fromE7(o.latE7);
    const lng = fromE7(o.lngE7);
    return lat === null || lng === null ? "missing" : check(lat, lng);
  }
  const lat = num(o.lat ?? o.latitude);
  const lng = num(o.lng ?? o.lon ?? o.longitude);
  if (lat === null || lng === null) return "missing";
  return check(lat, lng);
}

export function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Count decimals in a numeric string, to write values back at the same precision. */
export function decimalsOf(s: string): number {
  const m = /\.(\d+)/.exec(s);
  return m ? m[1]!.length : 0;
}

export function roundTo(v: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

export function formatGeo(lat: number, lng: number, decimals: number): string {
  return `geo:${lat.toFixed(decimals)},${lng.toFixed(decimals)}`;
}

export function formatDeg(lat: number, lng: number, decimals: number): string {
  return `${lat.toFixed(decimals)}°, ${lng.toFixed(decimals)}°`;
}

/** Labels in Google exports that name a sensitive place outright. */
export function isSensitiveLabel(label: unknown): label is string {
  return typeof label === "string" && /home|work|office|school|college/i.test(label);
}
