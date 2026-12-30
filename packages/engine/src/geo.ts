import type { LatLng } from "./types";

const R = 6_371_008.8; // mean Earth radius, metres
const RAD = Math.PI / 180;

/** Great-circle distance in metres. */
export function distance(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * RAD;
  const dLng = (bLng - aLng) * RAD;
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function dist(a: LatLng, b: LatLng): number {
  return distance(a.lat, a.lng, b.lat, b.lng);
}

/** Point reached by going `metres` from `p` on `bearingRad` (0 = north). */
export function destination(p: LatLng, bearingRad: number, metres: number): LatLng {
  const d = metres / R;
  const lat1 = p.lat * RAD;
  const lng1 = p.lng * RAD;
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearingRad));
  const lng2 =
    lng1 + Math.atan2(Math.sin(bearingRad) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: lat2 / RAD, lng: ((lng2 / RAD + 540) % 360) - 180 };
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    // (0,0) "Null Island" is almost always a broken fix.
    !(lat === 0 && lng === 0)
  );
}

/** Metres per degree at a latitude, for fast local grid maths. */
export function metresPerDegree(lat: number): { lat: number; lng: number } {
  return { lat: 111_320, lng: Math.max(1, 111_320 * Math.cos(lat * RAD)) };
}

/**
 * Uniform grid over lat/lng for neighbour queries. Cell size is fixed in
 * metres at a reference latitude, which is accurate enough at city scale.
 */
export class Grid<T> {
  private readonly cells = new Map<string, T[]>();
  private readonly dLat: number;
  private readonly dLng: number;

  constructor(
    readonly cellM: number,
    refLat: number,
  ) {
    const m = metresPerDegree(refLat);
    this.dLat = cellM / m.lat;
    this.dLng = cellM / m.lng;
  }

  private key(i: number, j: number): string {
    return i + ":" + j;
  }

  cellOf(lat: number, lng: number): [number, number] {
    return [Math.floor(lat / this.dLat), Math.floor(lng / this.dLng)];
  }

  add(lat: number, lng: number, item: T): void {
    const [i, j] = this.cellOf(lat, lng);
    const k = this.key(i, j);
    const list = this.cells.get(k);
    if (list) list.push(item);
    else this.cells.set(k, [item]);
  }

  /** Items in cells within `rings` cells of the point (rings=1 → 3×3 block). */
  near(lat: number, lng: number, rings = 1): T[] {
    const [i, j] = this.cellOf(lat, lng);
    const out: T[] = [];
    for (let di = -rings; di <= rings; di++) {
      for (let dj = -rings; dj <= rings; dj++) {
        const list = this.cells.get(this.key(i + di, j + dj));
        if (list) for (const x of list) out.push(x);
      }
    }
    return out;
  }
}

/** Weighted mean of positions. Fine at city scale; not for antimeridian-spanning sets. */
export function weightedCentre(items: Iterable<{ lat: number; lng: number; w: number }>): LatLng | null {
  let sw = 0;
  let sLat = 0;
  let sLng = 0;
  for (const it of items) {
    sw += it.w;
    sLat += it.lat * it.w;
    sLng += it.lng * it.w;
  }
  return sw > 0 ? { lat: sLat / sw, lng: sLng / sw } : null;
}
