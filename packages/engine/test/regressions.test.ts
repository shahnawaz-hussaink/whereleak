/**
 * Regression tests for the review findings on the Phase 1 engine. Every record
 * is hand-written at a public landmark in Delhi; none describes a real person.
 */
import { describe, expect, it } from "vitest";
import { CsvScanner } from "../src/formats/csv";
import { GpxScanner } from "../src/formats/gpx";
import { JsonElementScanner } from "../src/json/scanner";
import { Cleaner, analyse, cleanString, parseString, parseTime, type CleanOptions, type Dataset, type Hole } from "../src/index";

const INDIA_GATE = { lat: 28.612912, lng: 77.22951 };
const CONNAUGHT = { lat: 28.631451, lng: 77.216667 };
const HOLE: Hole = { ...INDIA_GATE, radiusM: 300 };
const BASE: CleanOptions = { places: [], timeZone: "Asia/Kolkata" };
const geo = (p: { lat: number; lng: number }) => `geo:${p.lat},${p.lng}`;
const e7 = (p: { lat: number; lng: number }) => ({ latitudeE7: Math.round(p.lat * 1e7), longitudeE7: Math.round(p.lng * 1e7) });
const ist = (day: number, hhmm: string) => `2026-02-${String(day).padStart(2, "0")}T${hhmm}:00.000+05:30`;

describe("JSON scanner", () => {
  it("does not hang on a closing brace inside an array", () => {
    for (const text of ["[}", "[1,}", '{"locations":[}]}', '{"locations":[{"a":1}}']) {
      const s = new JsonElementScanner();
      const ev = [...s.feed(text), ...s.end()];
      expect(ev.some((e) => e.type === "error"), text).toBe(true);
    }
  });

  it("gives up on an element larger than the cap instead of buffering the whole file", () => {
    const s = new JsonElementScanner(100);
    const ev = [...s.feed('[{"a":"' + "x".repeat(500)), ...s.feed("y".repeat(500)), ...s.end()];
    expect(ev.filter((e) => e.type === "error")).toHaveLength(1);
    expect(s.aborted).toBe(true);
    expect(s.feed("z".repeat(500))).toEqual([]);
  });
});

describe("CSV quoting", () => {
  const head = "user_id,timestamp,lat,lng,note\n";
  const row = (p: { lat: number; lng: number }, hhmm: string, note = "") => `a,${ist(2, hhmm)},${p.lat},${p.lng},${note}\n`;

  it("treats a quote in the middle of a field as text, so later rows are still read and cleaned", () => {
    const csv = head + row(CONNAUGHT, "08:00", '5ft 11" tall') + row(INDIA_GATE, "09:00") + row(CONNAUGHT, "10:00");
    expect(parseString(csv).stats.records).toBe(3);
    const { output } = cleanString(csv, [HOLE], { ...BASE, removeIds: false });
    expect(output).not.toContain(String(INDIA_GATE.lng));
    expect(output.trim().split("\n")).toHaveLength(3);
  });

  it("cuts an unclosed quoted field at its first newline once it passes the row cap", () => {
    const s = new CsvScanner(50);
    const rows = [...s.feed('x,"open' + "y".repeat(100) + "\nb,2\n"), ...s.feed("c,3\n"), ...s.end()];
    expect(rows).toHaveLength(3);
    expect(rows.slice(1)).toEqual([
      ["b", "2"],
      ["c", "3"],
    ]);
  });
});

describe("time bounds", () => {
  it("rejects zero, pre-1995, far-future and out-of-range dates", () => {
    for (const v of [0, "0", -5, "1969-12-31T23:00:00Z", "1990-06-01T00:00:00Z", "9999-01-01T00:00:00Z", "2026-13-01T00:00:00Z", "2026-02-30T25:00:00Z", "2026-02-02T08:61:00Z"]) {
      expect(parseTime(v), String(v)).toBeNull();
    }
    expect(parseTime("2026-02-02T08:00:00Z")).not.toBeNull();
    expect(parseTime(1770001620)).not.toBeNull();
  });

  it("skips records with a zero time instead of crashing the analysis", () => {
    const r = parseString(JSON.stringify({ locations: [{ ...e7(CONNAUGHT), timestampMs: "0" }, { ...e7(CONNAUGHT), timestamp: "2026-02-02T03:00:00Z" }] }));
    expect(r.stats.skippedByReason.missing_time).toBe(1);
    expect(r.stats.records).toBe(1);
    expect(() => analyse(r.datasets[0]!)).not.toThrow();
  });

  it("skips a visit that claims to last more than 31 days", () => {
    const doc = JSON.stringify([{ startTime: ist(2, "08:00"), endTime: "2026-04-02T08:00:00.000+05:30", visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } }]);
    const r = parseString(doc);
    expect(r.stats.skippedByReason.implausible_time).toBe(1);
    expect(r.stats.records).toBe(0);
  });

  it("analyses fixes from before 1970 without a negative-modulo crash", () => {
    const n = 20 * 24;
    const t = Float64Array.from({ length: n }, (_, i) => Date.UTC(1969, 0, 1) + i * 3_600_000);
    const d: Dataset = {
      userId: null,
      stays: [],
      moves: [],
      fixes: { n, t, lat: new Float64Array(n).fill(CONNAUGHT.lat), lng: new Float64Array(n).fill(CONNAUGHT.lng), off: new Int16Array(n).fill(330) },
    };
    expect(() => analyse(d)).not.toThrow();
  });
});

describe("cleaner fails closed", () => {
  it("drops unknown top-level keys and values instead of copying them", () => {
    const doc = JSON.stringify({ locations: [{ ...e7(CONNAUGHT), timestamp: "2026-02-02T03:00:00Z" }], secret: [{ ...e7(INDIA_GATE) }], note: { home: geo(INDIA_GATE) } });
    const { output, stats } = cleanString(doc, [], BASE);
    expect(Object.keys(JSON.parse(output))).toEqual(["locations"]);
    expect(output).not.toContain(String(Math.round(INDIA_GATE.lat * 1e7)));
    expect(stats.removed.unchecked).toBe(2);
  });

  it("drops iPhone segments of an unknown kind, and non-object elements", () => {
    const doc = JSON.stringify([
      { startTime: ist(2, "08:00"), endTime: ist(2, "09:00"), mystery: { where: { lat: INDIA_GATE.lat, lng: INDIA_GATE.lng } } },
      "junk",
      { startTime: ist(2, "10:00"), endTime: ist(2, "11:00"), visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } },
    ]);
    const { output, stats } = cleanString(doc, [], BASE);
    expect(JSON.parse(output)).toHaveLength(1);
    expect(stats.removed.unchecked).toBe(2);
  });

  it("drops Semantic Location History objects that are neither a visit nor a trip", () => {
    const doc = JSON.stringify({ timelineObjects: [{ somethingNew: { location: e7(INDIA_GATE) } }] });
    const { output, stats } = cleanString(doc, [], BASE);
    expect(JSON.parse(output)).toEqual({ timelineObjects: [] });
    expect(stats.removed.unchecked).toBe(1);
  });

  it("blurs device, server, edit and delivery timestamps as well", () => {
    const doc = JSON.stringify({
      locations: [{ ...e7(CONNAUGHT), timestamp: "2026-02-02T03:07:00Z", deviceTimestamp: "2026-02-02T03:07:00Z", serverTimestamp: "2026-02-02T03:08:00Z", lastEditedTimestamp: "2026-02-02T03:09:00Z" }],
    });
    const rec = JSON.parse(cleanString(doc, [], { ...BASE, blurMinutes: 15 }).output).locations[0];
    for (const k of ["timestamp", "deviceTimestamp", "serverTimestamp", "lastEditedTimestamp"]) expect(rec[k], k).toBe("2026-02-02T03:00:00Z");
  });

  it("always removes Wi-Fi scans and MAC addresses, even when keeping identifiers", () => {
    const doc = JSON.stringify({
      locations: [{ ...e7(CONNAUGHT), timestamp: "2026-02-02T03:00:00Z", locationMetadata: [{ wifiScan: { accessPoints: [{ mac: "112233445566", strength: -50 }] } }], activeWifiScan: { accessPoints: [] } }],
    });
    const { output } = cleanString(doc, [], { ...BASE, removeIds: false });
    expect(output).not.toMatch(/wifi|accessPoints|mac|locationMetadata/i);
  });

  it("checks nested coordinates in a record against the holes", () => {
    const doc = JSON.stringify({ locations: [{ ...e7(CONNAUGHT), timestamp: "2026-02-02T03:00:00Z", activity: [{ place: e7(INDIA_GATE) }] }] });
    const { output, stats } = cleanString(doc, [HOLE], BASE);
    expect(JSON.parse(output).locations).toEqual([]);
    expect(stats.removed.inHole).toBe(1);
  });

  it("hole-checks and blurs a trip memory kept with removeIds off", () => {
    const mem = (where: string) => ({ startTime: ist(2, "08:07"), endTime: ist(2, "18:07"), timelineMemory: { destinations: [{ identifier: { placeId: "ChIJ_INVENTED" }, where }] } });
    const doc = JSON.stringify([mem(geo(INDIA_GATE)), mem(geo(CONNAUGHT))]);
    const { output, stats } = cleanString(doc, [HOLE], { ...BASE, removeIds: false, blurMinutes: 15 });
    const out = JSON.parse(output);
    expect(out).toHaveLength(1);
    expect(out[0].startTime).toBe(ist(2, "08:00"));
    expect(stats.removed.inHole).toBe(1);
  });

  it("drops a visit or trip claiming to last more than 31 days", () => {
    const doc = JSON.stringify([{ startTime: ist(2, "08:00"), endTime: "2026-04-02T08:00:00.000+05:30", visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } }]);
    const { output, stats } = cleanString(doc, [], BASE);
    expect(JSON.parse(output)).toEqual([]);
    expect(stats.removed.unchecked).toBe(1);
  });

  it("drops a CSV row whose time is missing or unreadable, without writing 'undefined'", () => {
    const csv = `user_id,timestamp,lat,lng\na,,${CONNAUGHT.lat},${CONNAUGHT.lng}\na,not a time,${CONNAUGHT.lat},${CONNAUGHT.lng}\na,${ist(2, "08:00")},${CONNAUGHT.lat},${CONNAUGHT.lng}\n`;
    const { output, stats } = cleanString(csv, [], { ...BASE, blurMinutes: 15 });
    expect(output).not.toContain("undefined");
    expect(output.trim().split("\n")).toHaveLength(2);
    expect(stats.removed.unchecked).toBe(2);
  });

  it("writes valid JSON when a file is cut off inside an array that is being dropped", () => {
    const doc = JSON.stringify({ semanticSegments: [], rawSignals: [{ position: { LatLng: "28.63°, 77.21°", timestamp: ist(2, "08:00") } }, { position: {} }] });
    const cut = doc.slice(0, doc.length - 20);
    expect(() => JSON.parse(cleanString(cut, [], BASE).output)).not.toThrow();
  });
});

describe("overnight removal", () => {
  const visit = (from: string, to: string) => ({ startTime: from, endTime: to, visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } });
  const trip = (from: string, to: string) => ({ startTime: from, endTime: to, activity: { start: geo(CONNAUGHT), end: geo({ lat: 28.65, lng: 77.24 }) } });
  const kept = (seg: object) => JSON.parse(cleanString(JSON.stringify([seg]), [], { ...BASE, removeOvernight: true }).output).length === 1;

  it("drops a visit only once it overlaps the night by a full hour, summed across nights", () => {
    expect(kept(visit(ist(2, "21:30"), ist(2, "22:59")))).toBe(true);
    expect(kept(visit(ist(2, "21:30"), ist(2, "23:00")))).toBe(false);
    expect(kept(visit(ist(3, "05:30"), ist(3, "22:30")))).toBe(false); // 30 + 30 minutes
    expect(kept(visit(ist(3, "06:00"), ist(3, "22:00")))).toBe(true);
  });

  it("drops a trip that runs through the night even when it starts and ends in the day", () => {
    expect(kept(trip(ist(2, "21:00"), ist(3, "07:00")))).toBe(false);
    expect(kept(trip(ist(2, "14:00"), ist(2, "15:00")))).toBe(true);
  });
});

describe("GPX", () => {
  const wrap = (body: string) => `<?xml version="1.0"?><gpx version="1.1">${body}</gpx>`;
  const pt = (tag: string, p: { lat: number; lng: number }, time = "") => `<${tag} lat="${p.lat}" lon="${p.lng}">${time ? `<time>${time}</time>` : ""}</${tag}>`;

  it("drops points that arrive out of GPX order instead of writing an invalid file", () => {
    const text = wrap(pt("wpt", CONNAUGHT) + `<trk><trkseg>${pt("trkpt", CONNAUGHT, "2026-02-02T03:00:00Z")}</trkseg></trk>` + pt("wpt", INDIA_GATE) + `<rte>${pt("rtept", INDIA_GATE)}</rte>`);
    const { output, stats } = cleanString(text, [], { ...BASE, removeIds: false });
    expect(output.indexOf("<wpt")).toBeLessThan(output.indexOf("<trk>"));
    expect(output).not.toContain(String(INDIA_GATE.lng));
    expect(output).not.toContain("<rte>");
    expect(stats.removed.unchecked).toBe(2);
  });

  it("skips an element that never closes instead of buffering the rest of the file", () => {
    const s = new GpxScanner(100);
    const ev = [...s.feed('<gpx><trk><trkseg><trkpt lat="28.6" lon="77.2">' + "x".repeat(300)), ...s.feed(`<wpt lat="28.63" lon="77.21"/>`), ...s.end().events];
    expect(ev.map((e) => e.type)).toEqual(["segment", "oversize", "point"]);
  });

  it("skips a start tag that never ends", () => {
    const s = new GpxScanner(100);
    const ev = [...s.feed('<gpx><wpt lat="28.6" lon="77.2" ' + "x".repeat(300)), ...s.end().events];
    expect(ev.map((e) => e.type)).toEqual(["oversize"]);
  });

  it("counts a skipped oversize element as a skipped record", () => {
    const text = wrap('<trk><trkseg><trkpt lat="28.6" lon="77.2">' + "x".repeat(1_100_000));
    const r = parseString(text);
    expect(r.stats.skippedByReason.bad_row).toBe(1);
    const c = new Cleaner([], BASE, "gpx");
    c.push(text);
    c.finish();
    expect(c.stats.removed.unchecked).toBe(1);
  });
});
