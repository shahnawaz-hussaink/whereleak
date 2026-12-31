/**
 * Edge and failure cases for cameraFor: the poles, the antimeridian, tiny and
 * huge scales, bad numbers, and a round trip against the points map's own
 * toPx/fit for real places and viewport sizes.
 *
 * The round trip uses an independent copy of MapLibre's Web Mercator
 * (world = 512 * 2^zoom px, y from ln(tan(pi/4 + lat/2))), so a mistake shared
 * by camera.ts and draw.ts would still show up.
 *
 * Tests marked "(BUG)" use it.fails: they state what should happen and fail
 * today. When camera.ts is fixed they start passing, it.fails then reports
 * them, and they should become plain it().
 */
import { describe, expect, it } from "vitest";
import { cameraFor, type Camera } from "./camera";
import { fit, toPx, type LatLng, type Layer, type View } from "./draw";

/** The latitude Web Mercator reaches at y = 0 (MapLibre's own limit). */
const MAX_LAT = (Math.atan(Math.sinh(Math.PI)) * 180) / Math.PI; // 85.0511...

/** MapLibre's projection of a point to screen pixels for a camera on a w x h viewport (no rotation, no pitch). */
function maplibrePx(c: Camera, w: number, h: number, p: LatLng): [number, number] {
  const world = 512 * 2 ** c.zoom;
  const x = (lng: number) => ((lng + 180) / 360) * world;
  const y = (lat: number) => ((180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) * world) / 360;
  return [x(p.lng) - x(c.center[0]) + w / 2, y(p.lat) - y(c.center[1]) + h / 2];
}

/** MapLibre's unproject: the lng/lat under a screen pixel. */
function maplibreLngLat(c: Camera, w: number, h: number, px: number, py: number): LatLng {
  const world = 512 * 2 ** c.zoom;
  const cx = ((c.center[0] + 180) / 360) * world;
  const cy = ((180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (c.center[1] * Math.PI) / 360))) * world) / 360;
  const X = cx + px - w / 2;
  const Y = cy + py - h / 2;
  const lng = (X / world) * 360 - 180;
  const lat = (360 / Math.PI) * Math.atan(Math.exp(((180 - (Y / world) * 360) * Math.PI) / 180)) - 90;
  return { lat, lng };
}

/** The points map's unproject: the lng/lat under a screen pixel of a View. */
function pointsLngLat(v: View, px: number, py: number): LatLng {
  const x = v.x + (px - v.w / 2) / v.scale;
  const y = v.y + (py - v.h / 2) / v.scale;
  return { lng: x * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI };
}

const finite = (c: Camera) => Number.isFinite(c.center[0]) && Number.isFinite(c.center[1]) && Number.isFinite(c.zoom);

const PLACES: Record<string, LatLng> = {
  hyderabad: { lat: 17.3616, lng: 78.4747 },
  london: { lat: 51.5074, lng: -0.1278 },
  sydney: { lat: -33.8688, lng: 151.2093 },
  reykjavik: { lat: 64.1466, lng: -21.9426 },
  longyearbyen: { lat: 78.2232, lng: 15.6267 },
  mcmurdo: { lat: -77.846, lng: 166.676 },
  taveuni: { lat: -16.9895, lng: 179.9 },
  apia: { lat: -13.8333, lng: -179.95 },
  nullIsland: { lat: 0, lng: 0 },
};

/** Two spots on either side of the antimeridian, in Fiji. */
const STRADDLE: Layer[] = [
  { kind: "marker", at: { lat: -16, lng: 179.9 }, tone: "ink", shape: "dot" },
  { kind: "marker", at: { lat: -16, lng: -179.9 }, tone: "ink", shape: "dot" },
];

const VIEWPORTS: [number, number][] = [
  [360, 300],
  [1280, 340],
  [120, 120],
  [2560, 1440],
];

describe("cameraFor at the edges of the map", () => {
  it("never returns a latitude MapLibre can't show for y anywhere in 0-1, and latitude falls as y grows", () => {
    let prev = Infinity;
    for (let i = 0; i <= 1000; i++) {
      const y = i / 1000;
      const lat = cameraFor({ x: 0.5, y, scale: 512, w: 1, h: 1 }).center[1];
      expect(Math.abs(lat)).toBeLessThanOrEqual(MAX_LAT + 1e-9);
      expect(lat).toBeLessThan(prev);
      prev = lat;
    }
    expect(cameraFor({ x: 0.5, y: 0, scale: 512, w: 1, h: 1 }).center[1]).toBeCloseTo(MAX_LAT, 9);
    expect(cameraFor({ x: 0.5, y: 1, scale: 512, w: 1, h: 1 }).center[1]).toBeCloseTo(-MAX_LAT, 9);
  });

  it("frames a home near the poles where the points map does (draw.ts clamps latitude to 85)", () => {
    for (const lat of [84.99, 85, 89.9, 90, -85, -89.9, -90]) {
      const v = fit([{ kind: "marker", at: { lat, lng: 10 }, tone: "ink", shape: "pin" }], 400, 300);
      const c = cameraFor(v);
      expect(finite(c), `lat ${lat}`).toBe(true);
      expect(c.center[1], `lat ${lat}`).toBeCloseTo(Math.sign(lat) * Math.min(85, Math.abs(lat)), 6);
      expect(c.center[0]).toBeCloseTo(10, 9);
    }
  });

  it("puts both edges of the world on the antimeridian, and stays continuous just inside it", () => {
    expect(cameraFor({ x: 0, y: 0.5, scale: 512, w: 1, h: 1 }).center[0]).toBe(-180);
    expect(cameraFor({ x: 1, y: 0.5, scale: 512, w: 1, h: 1 }).center[0]).toBe(180);
    expect(cameraFor({ x: 1e-12, y: 0.5, scale: 512, w: 1, h: 1 }).center[0]).toBeCloseTo(-180, 6);
    expect(cameraFor({ x: 1 - 1e-12, y: 0.5, scale: 512, w: 1, h: 1 }).center[0]).toBeCloseTo(180, 6);
  });

  it("frames a home right next to the antimeridian on either side", () => {
    for (const p of [PLACES.taveuni!, PLACES.apia!, { lat: 0, lng: 180 }, { lat: 0, lng: -180 }]) {
      const v = fit([{ kind: "marker", at: p, tone: "ink", shape: "pin" }], 400, 300, 2000);
      const c = cameraFor(v);
      expect(c.center[0]).toBeCloseTo(p.lng, 6);
      expect(c.center[1]).toBeCloseTo(p.lat, 6);
      expect(c.zoom).toBeGreaterThan(12);
    }
  });

  it("centres a place that straddles the antimeridian where the points map does (fit doesn't wrap, so both centre on lng 0)", () => {
    // Documented behaviour, not a wish: fit() treats -179.9 and 179.9 as 359.8 degrees apart.
    const v = fit(STRADDLE, 400, 300);
    const c = cameraFor(v);
    expect(c.center[0]).toBeCloseTo(0, 6);
    expect(c.center[1]).toBeCloseTo(-16, 6);
    expect(v.scale).toBeLessThan(512);
    expect(c.zoom).toBe(0);
  });

  it.fails("(BUG) shows the same area as the points map when that map is zoomed out past one 512 px world", () => {
    // The points map's scale here is about 320 px per world, but zoom can't go below 0 (a 512 px world),
    // so the street map shows a smaller area and both markers fall off its edges.
    const v = fit(STRADDLE, 400, 300);
    const c = cameraFor(v);
    for (const l of STRADDLE) {
      if (l.kind !== "marker") continue;
      const [ax, ay] = toPx(v, l.at);
      const [bx, by] = maplibrePx(c, 400, 300, l.at);
      expect(bx).toBeCloseTo(ax, 3);
      expect(by).toBeCloseTo(ay, 3);
    }
  });
});

describe("cameraFor with tiny and huge scales", () => {
  it("clamps tiny scales (including 0 and the smallest double) to zoom 0", () => {
    for (const scale of [0, Number.MIN_VALUE, 1e-300, 1e-6, 1, 511.999]) {
      const z = cameraFor({ x: 0.5, y: 0.5, scale, w: 1, h: 1 }).zoom;
      expect(z, `scale ${scale}`).toBe(0);
    }
  });

  it("clamps huge scales (including Infinity and the largest double) to zoom 22, and is exact at the boundaries", () => {
    for (const scale of [512 * 2 ** 22, 512 * 2 ** 22 + 1, 1e300, Number.MAX_VALUE, Infinity]) {
      expect(cameraFor({ x: 0.5, y: 0.5, scale, w: 1, h: 1 }).zoom, `scale ${scale}`).toBe(22);
    }
    expect(cameraFor({ x: 0.5, y: 0.5, scale: 512, w: 1, h: 1 }).zoom).toBe(0);
    expect(cameraFor({ x: 0.5, y: 0.5, scale: 512 * 2 ** 21.5, w: 1, h: 1 }).zoom).toBeCloseTo(21.5, 12);
  });

  it("gives zoom 22 for a single point with no minimum span (fit's scale is Infinity)", () => {
    const v = fit([{ kind: "marker", at: PLACES.hyderabad!, tone: "ink", shape: "dot" }], 400, 300, 0);
    expect(v.scale).toBe(Infinity);
    const c = cameraFor(v);
    expect(c.zoom).toBe(22);
    expect(c.center[0]).toBeCloseTo(PLACES.hyderabad!.lng, 9);
  });

  it("shows the whole world at zoom 0 for an empty map, like the points map", () => {
    const c = cameraFor(fit([], 400, 300));
    expect(c).toEqual({ center: [0, 0], zoom: 0 });
  });
});

describe("cameraFor with bad numbers in the view", () => {
  const bad: [string, View][] = [
    ["x NaN", { x: NaN, y: 0.5, scale: 512, w: 1, h: 1 }],
    ["y NaN", { x: 0.5, y: NaN, scale: 512, w: 1, h: 1 }],
    ["scale NaN", { x: 0.5, y: 0.5, scale: NaN, w: 1, h: 1 }],
    ["x Infinity", { x: Infinity, y: 0.5, scale: 512, w: 1, h: 1 }],
    ["x -Infinity", { x: -Infinity, y: 0.5, scale: 512, w: 1, h: 1 }],
    ["scale negative", { x: 0.5, y: 0.5, scale: -5, w: 1, h: 1 }],
  ];

  for (const [name, v] of bad) {
    it(`doesn't silently return a NaN or infinite camera for ${name}: it throws or gives finite numbers`, () => {
      let c: Camera;
      try {
        c = cameraFor(v);
      } catch {
        return; // Throwing is a fine answer too.
      }
      expect(c.center[0]).toSatisfy(Number.isFinite);
      expect(c.center[1]).toSatisfy(Number.isFinite);
      expect(c.zoom).toSatisfy(Number.isFinite);
    });
  }

  it("a map box narrower than fit's padding (under 80 px) still gets a finite zoom", () => {
    // fit() pads by 40 px on each side, so (w - 80) is negative and so is the scale; log2 of it is NaN.
    // StreetMap only guards against a 0 x 0 box, so MapLibre would be handed zoom NaN.
    const v = fit([{ kind: "marker", at: PLACES.hyderabad!, tone: "ink", shape: "pin" }], 60, 300, 2000);
    expect(cameraFor(v).zoom).toSatisfy(Number.isFinite);
  });

  it("keeps y = ±Infinity at a finite pole, which MapLibre clamps to its own limit", () => {
    expect(cameraFor({ x: 0.5, y: Infinity, scale: 512, w: 1, h: 1 }).center[1]).toBe(-90);
    expect(cameraFor({ x: 0.5, y: -Infinity, scale: 512, w: 1, h: 1 }).center[1]).toBe(90);
  });
});

describe("cameraFor round trip against the points map", () => {
  for (const [name, home] of Object.entries(PLACES)) {
    for (const [w, h] of VIEWPORTS) {
      it(`${name} on a ${w} x ${h} map: same centre, same corners, same pixels for every point`, () => {
        // A home, a spot a few hundred metres away and a circle, as the narrowing replay draws them.
        const near = { lat: home.lat + 0.003, lng: home.lng + 0.004 };
        const layers: Layer[] = [
          { kind: "marker", at: home, tone: "danger", shape: "pin" },
          { kind: "marker", at: near, tone: "ink", shape: "cross" },
          { kind: "circle", at: home, radiusM: 250, tone: "hl" },
        ];
        for (const span of [250, 2000, 50_000]) {
          const v = fit(layers, w, h, span);
          const c = cameraFor(v);
          expect(c.zoom, `zoom inside MapLibre's range (span ${span})`).toBeGreaterThan(0);
          expect(c.zoom).toBeLessThan(22);

          // The lng/lat at the viewport's centre is the camera centre on both maps.
          const mid = pointsLngLat(v, w / 2, h / 2);
          expect(c.center[0]).toBeCloseTo(mid.lng, 9);
          expect(c.center[1]).toBeCloseTo(mid.lat, 9);
          const mlMid = maplibreLngLat(c, w, h, w / 2, h / 2);
          expect(mlMid.lng).toBeCloseTo(mid.lng, 9);
          expect(mlMid.lat).toBeCloseTo(mid.lat, 9);

          // The four corners show the same place on both maps.
          for (const [px, py] of [
            [0, 0],
            [w, 0],
            [0, h],
            [w, h],
          ] as const) {
            const a = pointsLngLat(v, px, py);
            const b = maplibreLngLat(c, w, h, px, py);
            expect(b.lng, `corner ${px},${py} lng (span ${span})`).toBeCloseTo(a.lng, 7);
            expect(b.lat, `corner ${px},${py} lat (span ${span})`).toBeCloseTo(a.lat, 7);
          }

          // Each point lands on the same pixel, to well under a pixel.
          for (const p of [home, near]) {
            const [ax, ay] = toPx(v, p);
            const [bx, by] = maplibrePx(c, w, h, p);
            expect(bx, `x of ${JSON.stringify(p)} (span ${span})`).toBeCloseTo(ax, 3);
            expect(by, `y of ${JSON.stringify(p)} (span ${span})`).toBeCloseTo(ay, 3);
          }
        }
      });
    }
  }

  it("keeps a whole Float32Array point cloud on the same pixels (to within float32 rounding of the points themselves)", () => {
    const cloud = new Float32Array(400);
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2;
      cloud[2 * i] = 17.36 + 0.02 * Math.sin(a) * (1 + (i % 7) / 7);
      cloud[2 * i + 1] = 78.47 + 0.03 * Math.cos(a) * (1 + (i % 5) / 5);
    }
    const layers: Layer[] = [{ kind: "points", cloud, tone: "muted" }];
    const v = fit(layers, 640, 340);
    const c = cameraFor(v);
    for (let i = 0; i < 200; i++) {
      const p = { lat: cloud[2 * i]!, lng: cloud[2 * i + 1]! };
      const [ax, ay] = toPx(v, p);
      const [bx, by] = maplibrePx(c, 640, 340, p);
      expect(Math.abs(bx - ax)).toBeLessThan(1e-3);
      expect(Math.abs(by - ay)).toBeLessThan(1e-3);
    }
  });
});
