import { simulate, WRITERS, type SampleFormat } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { CONFIGS, runPrivacy } from "../scripts/privacy-lib";
import { Cleaner, analyseAll, cleanString, distance, localParts, parseString, planHoles, seededRandom, suggestPlaces, type Hole } from "../src/index";

const p = simulate({ seed: 12, persona: "office", days: 21 });
const FORMATS = Object.keys(WRITERS) as SampleFormat[];
const tz = { timeZone: p.zone };

function setup(fmt: SampleFormat) {
  const text = WRITERS[fmt](p);
  const orig = parseString(text, tz);
  const places = suggestPlaces(analyseAll(orig));
  const holes = planHoles(places, seededRandom(5));
  return { text, orig, places, holes };
}

function fixesIn(text: string) {
  const d = parseString(text, tz).datasets[0];
  if (!d) return [];
  return Array.from({ length: d.fixes.n }, (_, i) => ({ t: d.fixes.t[i]!, off: d.fixes.off[i]!, lat: d.fixes.lat[i]!, lng: d.fixes.lng[i]! }));
}

const inside = (f: { lat: number; lng: number }, holes: Hole[]) => holes.some((h) => distance(h.lat, h.lng, f.lat, f.lng) <= h.radiusM);

describe("planHoles", () => {
  it("keeps the place inside a shifted, resized hole", () => {
    const place = { lat: 28.612912, lng: 77.22951, radiusM: 500 };
    const r = seededRandom(1);
    for (let i = 0; i < 500; i++) {
      const [h] = planHoles([place], r);
      const d = distance(h!.lat, h!.lng, place.lat, place.lng);
      expect(d).toBeLessThanOrEqual(0.6 * 500 + 1e-6);
      expect(h!.radiusM).toBeGreaterThanOrEqual(500);
      expect(h!.radiusM).toBeLessThanOrEqual(800);
      expect(d).toBeLessThan(h!.radiusM);
    }
  });

  it("does not centre the hole on the place", () => {
    const place = { lat: 28.612912, lng: 77.22951, radiusM: 500 };
    const shifts = Array.from({ length: 200 }, (_, i) => {
      const [h] = planHoles([place], seededRandom(i + 1));
      return distance(h!.lat, h!.lng, place.lat, place.lng);
    });
    expect(shifts.filter((d) => d < 30).length).toBeLessThan(10);
  });
});

describe.each(FORMATS)("cleaning %s", (fmt) => {
  const { text, orig, places, holes } = setup(fmt);

  it("writes the same format back and removes everything inside the holes", () => {
    const { output, stats } = cleanString(text, holes, { places, ...tz });
    const cleaned = parseString(output, tz);
    expect(cleaned.format).toBe(fmt);
    expect(cleaned.stats.skipped).toBe(0);
    const left = fixesIn(output);
    expect(left.length).toBeGreaterThan(50);
    expect(left.filter((f) => inside(f, holes))).toEqual([]);
    expect(stats.removed.inHole).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(orig.datasets[0]!.fixes.n);
  });

  it("gives the same output when streamed in chunks", () => {
    const whole = cleanString(text, holes, { places, ...tz }).output;
    const c = new Cleaner(holes, { places, ...tz });
    let out = "";
    for (let i = 0; i < text.length; i += 1013) out += c.push(text.slice(i, i + 1013));
    out += c.finish();
    expect(out).toBe(whole);
  });

  it("removes overnight records", () => {
    const { output } = cleanString(text, [], { places: [], removeOvernight: true, ...tz });
    const nightly = fixesIn(output).filter((f) => {
      const h = localParts(f.t, f.off).hour;
      return h >= 22 || h < 6;
    });
    // Visits may begin before 22:00 and end after 06:00 only if under an hour overlaps the night.
    expect(nightly.length).toBeLessThan(fixesIn(text).length * 0.01);
  });

  it("reduces precision and blurs times", () => {
    const { output } = cleanString(text, [], { places: [], precisionDecimals: 3, blurMinutes: 15, ...tz });
    const fx = fixesIn(output).slice(0, 300);
    for (const f of fx) {
      expect(Math.abs(f.lat * 1000 - Math.round(f.lat * 1000))).toBeLessThan(1e-6);
      expect(Math.abs(f.lng * 1000 - Math.round(f.lng * 1000))).toBeLessThan(1e-6);
    }
    if (fmt !== "google-ios") {
      // iPhone paths store minutes relative to a blurred start, so check the rest.
      for (const f of fx) expect(((f.t + f.off * 60_000) / 60_000) % 15).toBe(0);
    }
  });
});

describe("identifiers and Android extras", () => {
  it("removes place IDs, Google labels, names and addresses", () => {
    for (const fmt of ["google-ios", "google-android", "google-semantic", "google-records"] as const) {
      const { output } = cleanString(WRITERS[fmt](p), [], { places: [], ...tz });
      expect(output, fmt).not.toMatch(/placeI[dD]|semanticType|"name"|"address"|deviceTag|ChIJ_INVENTED/);
      expect(parseString(output, tz).labels, fmt).toEqual([]);
    }
  });

  it("strips rawSignals (with Wi-Fi scans) and the location profile from Android exports", () => {
    const { output, stats } = cleanString(WRITERS["google-android"](p), [], { places: [], ...tz });
    expect(output).not.toMatch(/rawSignals|wifiScan|userLocationProfile|frequentPlaces/);
    const r = parseString(output, tz);
    expect(r.stats.hasRawSignals).toBe(false);
    expect(r.stats.hasProfile).toBe(false);
    expect(stats.removed.androidExtras).toBeGreaterThan(100);
  });

  it("keeps them only when asked", () => {
    const { output } = cleanString(WRITERS["google-android"](p), [], { places: [], stripAndroidExtras: false, removeIds: false, ...tz });
    expect(parseString(output, tz).stats.hasRawSignals).toBe(true);
  });

  it("thins fixes to one per interval", () => {
    const { output } = cleanString(WRITERS["google-records"](p), [], { places: [], thinSeconds: 600, ...tz });
    const fx = fixesIn(output);
    for (let i = 1; i < fx.length; i++) expect(fx[i]!.t - fx[i - 1]!.t).toBeGreaterThanOrEqual(600_000);
  });

  it("removes holes per user in a company CSV", () => {
    const other = simulate({ seed: 13, persona: "student", days: 14 });
    const csv = WRITERS.csv(p) + WRITERS.csv(other).split("\n").slice(1).join("\n");
    const orig = parseString(csv, tz);
    const places = suggestPlaces(analyseAll(orig));
    expect(new Set(places.map((x) => x.userId))).toEqual(new Set([p.id, other.id]));
    const holes = planHoles(places, seededRandom(2));
    const { output } = cleanString(csv, holes, { places, ...tz });
    for (const d of parseString(output, tz).datasets) {
      const mine = holes.filter((h) => h.userId === d.userId);
      for (let i = 0; i < d.fixes.n; i++) expect(inside({ lat: d.fixes.lat[i]!, lng: d.fixes.lng[i]! }, mine)).toBe(false);
    }
  });
});

describe("attacking the cleaned copy", () => {
  it("finds every home before cleaning", () => {
    expect(runPrivacy(6, CONFIGS["hole (default)"]!).before.homeFoundByAny).toBe(1);
  });

  it("shows the fixed-size hole is beatable by projecting vanishing trips", () => {
    const r = runPrivacy(12, CONFIGS["hole only, fixed size"]!);
    const rim = r.rows.find((x) => x.attack === "rim_projection")!;
    expect(rim.found + rim.close).toBeGreaterThan(3);
  });

  it("random hole sizes stop most precise finds, and the leftovers are reported", () => {
    const r = runPrivacy(12, CONFIGS["hole (default)"]!);
    expect(r.homeFoundByAny).toBeLessThanOrEqual(0.2);
    expect(r.rows.map((x) => x.attack).sort()).toEqual(["hole_edge", "labels_left", "night_edges", "rerun_finder", "rim_projection", "trip_ends"]);
    expect(r.usefulness.daysKept).toBeGreaterThan(0.7);
  });
});
