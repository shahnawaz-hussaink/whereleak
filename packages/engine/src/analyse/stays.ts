import { distance } from "../geo";
import { HOUR, MINUTE } from "../time";
import type { Dataset, FixColumns, Stay } from "../types";

export interface StayOptions {
  /** Fixes within this distance of the running centre belong to one stay. */
  radiusM?: number;
  minDurationMs?: number;
  /** Never bridge a recording gap longer than this. */
  maxBridgeMs?: number;
}

/**
 * Stay-point detection: a run of fixes that stays within `radiusM` for at
 * least `minDurationMs`. Records the longest internal gap so findings can
 * warn when a stay may have been stretched over missing data.
 */
export function deriveStays(f: FixColumns, opts: StayOptions = {}): Stay[] {
  const radius = opts.radiusM ?? 200;
  const minDur = opts.minDurationMs ?? 20 * MINUTE;
  const maxBridge = opts.maxBridgeMs ?? 16 * HOUR;
  const out: Stay[] = [];
  const n = f.n;
  let i = 0;
  while (i < n) {
    let sLat = f.lat[i]!;
    let sLng = f.lng[i]!;
    let count = 1;
    let maxGap = 0;
    let j = i + 1;
    while (j < n) {
      const gap = f.t[j]! - f.t[j - 1]!;
      if (gap > maxBridge) break;
      if (distance(sLat / count, sLng / count, f.lat[j]!, f.lng[j]!) > radius) break;
      sLat += f.lat[j]!;
      sLng += f.lng[j]!;
      count++;
      if (gap > maxGap) maxGap = gap;
      j++;
    }
    const start = f.t[i]!;
    const end = f.t[j - 1]!;
    if (end - start >= minDur) {
      const off = f.off[i]!;
      const endOff = f.off[j - 1]!;
      out.push({ lat: sLat / count, lng: sLng / count, start, end, off, ...(endOff !== off ? { endOff } : {}), source: "derived", maxGapMs: maxGap });
      i = j;
    } else i++;
  }
  return out;
}

/**
 * The stays to analyse: those the file states (Google's visits) when there
 * are enough of them, otherwise ones derived from raw fixes.
 */
export function staysFor(d: Dataset): Stay[] {
  if (d.stays.length >= 10) return d.stays;
  const derived = deriveStays(d.fixes);
  return derived.length >= d.stays.length ? derived : d.stays;
}
