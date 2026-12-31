/**
 * Turn a points-map View into a MapLibre camera, so the street map frames
 * exactly what the points map would: the same centre and the same scale.
 */
import type { View } from "./draw";

/** MapLibre draws the whole world 512 px wide at zoom 0. */
const WORLD_PX_AT_ZOOM_0 = 512;

export interface Camera {
  center: [lng: number, lat: number];
  zoom: number;
}

/** Throws for a view with no real centre or a negative or NaN scale: MapLibre can't show NaN. A scale of 0 is the whole world. */
export function cameraFor(v: View): Camera {
  if (!Number.isFinite(v.x) || Number.isNaN(v.y) || !(v.scale >= 0)) {
    throw new Error(`No camera for this view: ${JSON.stringify(v)}`);
  }
  const lng = v.x * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y))) * 180) / Math.PI;
  const zoom = Math.log2(v.scale / WORLD_PX_AT_ZOOM_0);
  return { center: [lng, lat], zoom: Math.max(0, Math.min(22, zoom)) };
}
