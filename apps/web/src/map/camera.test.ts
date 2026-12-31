import { describe, expect, it } from "vitest";
import { cameraFor } from "./camera";
import { fit, toPx, type Layer } from "./draw";

describe("cameraFor", () => {
  it("puts the world's centre at 0, 0 and a 512 px world at zoom 0", () => {
    const c = cameraFor({ x: 0.5, y: 0.5, scale: 512, w: 512, h: 512 });
    expect(c.center[0]).toBeCloseTo(0, 9);
    expect(c.center[1]).toBeCloseTo(0, 9);
    expect(c.zoom).toBeCloseTo(0, 9);
  });

  it("doubles the scale for each zoom level", () => {
    expect(cameraFor({ x: 0.5, y: 0.5, scale: 512 * 2 ** 13, w: 1, h: 1 }).zoom).toBeCloseTo(13, 9);
  });

  it("returns the centre the points map was fitted around", () => {
    const home = { lat: 17.3616, lng: 78.4747 };
    const layers: Layer[] = [{ kind: "marker", at: home, tone: "ink", shape: "pin" }];
    const v = fit(layers, 400, 300, 2000);
    const c = cameraFor(v);
    expect(c.center[0]).toBeCloseTo(home.lng, 6);
    expect(c.center[1]).toBeCloseTo(home.lat, 6);
    // The marker sits in the middle of the points map too.
    const [x, y] = toPx(v, home);
    expect(x).toBeCloseTo(200, 6);
    expect(y).toBeCloseTo(150, 6);
  });

  it("frames a 2 km minimum span at a street-level zoom around Hyderabad", () => {
    const v = fit([{ kind: "marker", at: { lat: 17.36, lng: 78.47 }, tone: "ink", shape: "dot" }], 400, 300, 2000);
    const z = cameraFor(v).zoom;
    expect(z).toBeGreaterThan(12);
    expect(z).toBeLessThan(16);
  });

  it("keeps the zoom within what MapLibre accepts", () => {
    expect(cameraFor({ x: 0.5, y: 0.5, scale: 1, w: 1, h: 1 }).zoom).toBe(0);
    expect(cameraFor({ x: 0.5, y: 0.5, scale: 512 * 2 ** 30, w: 1, h: 1 }).zoom).toBe(22);
  });
});
