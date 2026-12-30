/**
 * Edge and failure cases for Parser and analyse(). Hand-written records at
 * public landmarks only (India Gate, Connaught Place, Westminster).
 */
import { WRITERS, simulate, type SampleFormat } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { FormatError, Parser, ZoneResolver, analyse, nightKey, parseString, type Dataset, type FormatId, type Stay } from "../src/index";

const INDIA_GATE = { lat: 28.612912, lng: 77.22951 };
const WESTMINSTER = { lat: 51.5007, lng: -0.1246 };

function columns(fixes: { t: number; off: number; lat: number; lng: number }[]): Dataset["fixes"] {
  return {
    n: fixes.length,
    t: Float64Array.from(fixes.map((f) => f.t)),
    lat: Float64Array.from(fixes.map((f) => f.lat)),
    lng: Float64Array.from(fixes.map((f) => f.lng)),
    off: Int16Array.from(fixes.map((f) => f.off)),
  };
}

/** A dataset made of file-stated stays, each also giving its two endpoint fixes (as ParseSink does). */
function fromStays(stays: Stay[]): Dataset {
  return {
    userId: null,
    stays,
    moves: [],
    fixes: columns(stays.flatMap((s) => [{ t: s.start, off: s.off, lat: s.lat, lng: s.lng }, { t: s.end, off: s.endOff ?? s.off, lat: s.lat, lng: s.lng }])),
  };
}

describe("Parser.finish() with no pushes", () => {
  it("throws FormatError when no format was given", () => {
    expect(() => new Parser().finish()).toThrow(FormatError);
    expect(() => new Parser({ fileName: "track.gpx" }).finish()).toThrow(FormatError);
  });

  it.each(["google-ios", "google-android", "google-records", "google-semantic"] as FormatId[])("returns an empty, truncated result for %s", (format) => {
    const r = new Parser({ format }).finish();
    expect(r.format).toBe(format);
    expect(r.datasets).toEqual([]);
    expect(r.labels).toEqual([]);
    expect(r.stats.records).toBe(0);
    // Not even the opening bracket arrived, so the JSON document is incomplete.
    expect(r.warnings.map((w) => w.code)).toEqual(["file_truncated"]);
  });

  it.each(["gpx", "csv"] as FormatId[])("returns an empty result without warnings for %s", (format) => {
    const r = new Parser({ format }).finish();
    expect(r).toMatchObject({ format, datasets: [], labels: [], warnings: [] });
    expect(r.stats.elements).toBe(0);
  });

  it("behaves the same after pushing only empty strings", () => {
    const p = new Parser({ format: "gpx" });
    p.push("");
    p.push("");
    expect(p.consumed).toBe(0);
    expect(p.finish().datasets).toEqual([]);
    const q = new Parser();
    q.push("");
    expect(() => q.finish()).toThrow(FormatError);
  });

  it("counts consumed characters across pushes, before and after detection", () => {
    const p = new Parser();
    p.push("user_id,timestamp,");
    p.push("lat,lng\na,2026-02-02T08:00:00+05:30,28.612912,77.22951\n");
    expect(p.consumed).toBe(18 + 55);
    expect(p.finish().stats.records).toBe(1);
  });

  it("throws FormatError for a header-only CSV with unrecognised columns when the format is forced", () => {
    const p = new Parser({ format: "csv" });
    expect(() => {
      p.push("name,city\n");
      p.finish();
    }).toThrow(FormatError);
  });
});

describe("format details", () => {
  it("reads Records.json with only timestampMs, as a string or a number", () => {
    const r = parseString(JSON.stringify({ locations: [{ latitudeE7: 286129120, longitudeE7: 772295100, timestampMs: "1770001200000" }, { latitudeE7: 286129120, longitudeE7: 772295100, timestampMs: 1770004800000 }] }), { timeZone: "Asia/Kolkata" });
    expect(r.format).toBe("google-records");
    expect(Array.from(r.datasets[0]!.fixes.t)).toEqual([1770001200000, 1770004800000]);
    expect(Array.from(r.datasets[0]!.fixes.off)).toEqual([330, 330]);
  });

  it("reads iPhone path points timed by durationMinutesOffsetFromStartTime, in the start's offset", () => {
    const doc = JSON.stringify([{ startTime: "2026-02-02T08:00:00.000+05:30", endTime: "2026-02-02T09:00:00.000+05:30", timelinePath: [{ point: "geo:28.612912,77.22951", durationMinutesOffsetFromStartTime: "0" }, { point: "geo:28.631451,77.216667", durationMinutesOffsetFromStartTime: 45 }] }]);
    const f = parseString(doc).datasets[0]!.fixes;
    expect(Array.from(f.t)).toEqual([Date.UTC(2026, 1, 2, 2, 30), Date.UTC(2026, 1, 2, 3, 15)]);
    expect(Array.from(f.off)).toEqual([330, 330]);
  });

  it("skips iPhone path points with an offset but no segment start", () => {
    const doc = JSON.stringify([{ timelinePath: [{ point: "geo:28.612912,77.22951", durationMinutesOffsetFromStartTime: "0" }] }]);
    expect(parseString(doc).stats.skippedByReason).toEqual({ missing_time: 1 });
  });

  it("reads floating CSV times in the given zone and follows DST per row", () => {
    const csv = "user_id,timestamp,lat,lng\na,2026-03-28 12:00:00,51.5007,-0.1246\na,2026-03-30 12:00:00,51.5007,-0.1246\n";
    const r = parseString(csv, { timeZone: "Europe/London" });
    const f = r.datasets[0]!.fixes;
    expect(Array.from(f.off)).toEqual([0, 60]);
    expect(Array.from(f.t)).toEqual([Date.UTC(2026, 2, 28, 12), Date.UTC(2026, 2, 30, 11)]);
    expect(r.stats.timeZoneAssumed).toBe(true);
    expect(r.stats.assumedTimeZone).toBe("Europe/London");
  });

  it("reads epoch-second CSV timestamps", () => {
    const r = parseString("user_id,timestamp,lat,lng\na,1770001200,28.612912,77.22951\n");
    expect(r.datasets[0]!.fixes.t[0]).toBe(1770001200000);
  });

  it("falls back to UTC for an unknown time zone", () => {
    const r = parseString("user_id,timestamp,lat,lng\na,2026-02-02 08:00:00,28.612912,77.22951\n", { timeZone: "Nowhere/Atlantis" });
    expect(r.datasets[0]!.fixes.off[0]).toBe(0);
    expect(r.stats.assumedTimeZone).toBe("UTC");
  });

  it("detects a BOM-prefixed CSV and a BOM-prefixed JSON file", () => {
    expect(parseString("\uFEFFlatitude,longitude,time\n28.612912,77.22951,2026-02-02T08:00:00+05:30\n").stats.records).toBe(1);
    expect(parseString('\uFEFF[{"startTime":"2026-02-02T08:00:00.000+05:30","endTime":"2026-02-02T09:00:00.000+05:30","visit":{"topCandidate":{"placeLocation":"geo:28.612912,77.22951"}}}]').stats.records).toBe(1);
  });

  it("treats a quoted newline in a CSV field as part of the row, at any chunk size", () => {
    const csv = 'user_id,timestamp,lat,lng,note\n"a","2026-02-02T08:00:00+05:30","28.612912","77.22951","two\nlines"\nb,2026-02-02T08:00:00+05:30,28.631451,77.216667,x\n';
    for (const size of [1, 2, 3, 5, 8, 13]) {
      const p = new Parser({ format: "csv" });
      for (let i = 0; i < csv.length; i += size) p.push(csv.slice(i, i + size));
      const r = p.finish();
      expect(r.stats, `chunk ${size}`).toMatchObject({ elements: 2, records: 2, skipped: 0 });
      expect(r.datasets.map((d) => d.userId).sort()).toEqual(["a", "b"]);
    }
  });

  it("finds GPX points across every chunk size, with single quotes, CDATA and self-closing points", () => {
    const gpx =
      "<gpx><wpt lat='28.612912' lon='77.22951'><name><![CDATA[Home]]></name></wpt><trk><trkseg>" +
      "<trkpt lat='28.631451' lon='77.216667'><time><![CDATA[2026-02-02T03:00:00Z]]></time></trkpt>" +
      "<trkpt lat=\"28.631451\" lon=\"77.216667\"/>" +
      '<trkpt lat="28.6315" lon="77.2167"><time>2026-02-02T03:05:00Z</time></trkpt></trkseg></trk></gpx>';
    for (let size = 1; size <= 40; size++) {
      const p = new Parser({ format: "gpx" });
      for (let i = 0; i < gpx.length; i += size) p.push(gpx.slice(i, i + size));
      const r = p.finish();
      expect(r.stats, `chunk ${size}`).toMatchObject({ elements: 4, records: 2, skippedByReason: { missing_time: 1 } });
      expect(r.labels.map((l) => l.label)).toEqual(["Home"]);
    }
  });
});

describe("analyse() on tiny inputs", () => {
  const empty: Dataset = { userId: null, stays: [], moves: [], fixes: columns([]) };

  it("does not throw on an empty dataset and says it has no data", () => {
    const r = analyse(empty);
    expect(r.summary).toEqual({ days: 0, firstDay: null, lastDay: null, fixes: 0, stays: 0, places: 0, gapShare: 0 });
    expect(r).toMatchObject({ home: null, work: null, routine: null, trips: null, busiestDay: null, furthest: null });
    expect(r.nightsAway).toEqual({ count: 0, nightsWithData: 0, nights: [] });
    expect(r.predictability).toEqual({ insufficient: "too_few_days" });
    expect(r.warnings).toEqual([{ code: "little_data", values: { days: 0 } }]);
  });

  it("passes base warnings and labels through on an empty dataset", () => {
    const label = { ...INDIA_GATE, label: "HOME", userId: null };
    const r = analyse(empty, [label], [{ code: "file_truncated" }]);
    expect(r.labels).toEqual([label]);
    expect(r.warnings.map((w) => w.code)).toEqual(["file_truncated", "little_data"]);
  });

  it("handles a single fix", () => {
    const r = analyse({ ...empty, fixes: columns([{ t: Date.UTC(2026, 1, 2, 3), off: 330, ...INDIA_GATE }]) });
    expect(r.summary).toMatchObject({ days: 1, firstDay: "2026-02-02", lastDay: "2026-02-02", fixes: 1, stays: 0, places: 0, gapShare: 0 });
    expect(r.home).toBeNull();
    expect(r.busiestDay).toBeNull();
    expect(r.furthest).toEqual({ ...INDIA_GATE, kmFromHome: 0, day: "2026-02-02", fromHome: false });
  });

  it("handles two fixes at the same instant (zero time span)", () => {
    const t = Date.UTC(2026, 1, 2, 3);
    const r = analyse({ ...empty, fixes: columns([{ t, off: 330, ...INDIA_GATE }, { t, off: 330, lat: 28.631451, lng: 77.216667 }]) });
    expect(r.summary.gapShare).toBe(0);
    expect(r.busiestDay).not.toBeNull();
    expect(r.busiestDay!.km).toBe(0); // no time passed, so the jump is ignored
  });

  it("handles a single zero-length stay", () => {
    const t = Date.UTC(2026, 1, 2, 3);
    const r = analyse(fromStays([{ ...INDIA_GATE, start: t, end: t, off: 330, source: "file" }]));
    expect(r.home).toBeNull();
    expect(r.summary.places).toBe(1);
  });
});

describe("a stay spanning several days", () => {
  // Friday 2026-02-06 18:00 IST to Tuesday 2026-02-10 09:00 IST, one stated visit.
  const start = Date.UTC(2026, 1, 6, 12, 30);
  const end = Date.UTC(2026, 1, 10, 3, 30);
  const d = fromStays([{ ...INDIA_GATE, start, end, off: 330, source: "file" }]);

  it("counts each night of the stay once and finds home from it", () => {
    const r = analyse(d);
    expect(r.home).not.toBeNull();
    expect(r.home!.evidence.count).toBe(4); // nights of 6, 7, 8, 9 Feb
    expect(r.home!.evidence.outOf).toBe(4);
    expect(r.home!.evidence.hours).toBe(4 * 8); // 22:00-06:00 on four nights
    expect(r.home!.evidence.typicalArrive).toBe(18 * 60);
    expect(r.home!.evidence.typicalLeave).toBe(9 * 60);
    expect(r.home!.caveats).toContain("few_nights");
    expect(r.home!.lat).toBeCloseTo(INDIA_GATE.lat, 9);
  });

  it("counts the weekday daytime inside the stay as days at that place", () => {
    const r = analyse(d);
    // Mon 9 Feb 10:00-18:00 is the only full weekday workday inside the stay; Fri 6 Feb ended at 18:00 before the stay began.
    expect(r.work).toBeNull();
    expect(r.summary.days).toBe(2); // only the two endpoints are fixes
  });
});

describe("night counting across the London clock changes", () => {
  const z = new ZoneResolver("Europe/London");
  /** Stays from 23:00 local on each evening to 07:00 local the next morning. */
  function nightsFrom(evenings: [number, number, number][]): Stay[] {
    return evenings.map(([y, m, day]) => {
      const s = z.fromWall(Date.UTC(y, m - 1, day, 23));
      const e = z.fromWall(Date.UTC(y, m - 1, day + 1, 7));
      // Like ParseSink, a stay that crosses a clock change keeps its end offset too.
      return { ...WESTMINSTER, start: s.t, end: e.t, off: s.off, ...(e.off !== s.off ? { endOff: e.off } : {}), source: "file" as const };
    });
  }
  const span = (y: number, m: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => [y, m, from + i] as [number, number, number]);

  it("names each night by its evening and counts it once, in spring (29 March 2026)", () => {
    const stays = nightsFrom(span(2026, 3, 24, 31));
    expect(stays.map((s) => nightKey(s.start, s.off))).toEqual(span(2026, 3, 24, 31).map(([, , d]) => `2026-03-${d}`));
    const r = analyse(fromStays(stays));
    expect(r.home).not.toBeNull();
    expect(r.home!.evidence.count).toBe(8);
    expect(r.home!.evidence.outOf).toBe(8);
    expect(r.home!.evidence.typicalArrive).toBe(23 * 60);
    expect(r.home!.evidence.typicalLeave).toBe(7 * 60);
  });

  it("names each night by its evening and counts it once, in autumn (25 October 2026)", () => {
    const stays = nightsFrom(span(2026, 10, 21, 28));
    const r = analyse(fromStays(stays));
    expect(r.home!.evidence.count).toBe(8);
    expect(r.home!.evidence.outOf).toBe(8);
    expect(r.home!.evidence.typicalArrive).toBe(23 * 60);
    expect(r.home!.evidence.typicalLeave).toBe(7 * 60);
    expect(r.nightsAway.count).toBe(0);
    expect(r.nightsAway.nightsWithData).toBe(8);
  });

  it("parses an Android export across the spring change with each record's own offset", () => {
    const fmt = (t: number, off: number) => {
      const d = new Date(t + off * 60_000).toISOString().slice(0, 19);
      return `${d}.000${off === 60 ? "+01:00" : "+00:00"}`;
    };
    const stays = nightsFrom(span(2026, 3, 26, 30));
    const doc = JSON.stringify({
      semanticSegments: stays.map((s) => {
        const endOff = z.offsetAt(s.end);
        return {
          startTime: fmt(s.start, s.off),
          endTime: fmt(s.end, endOff),
          startTimeTimezoneUtcOffsetMinutes: s.off,
          endTimeTimezoneUtcOffsetMinutes: endOff,
          visit: { topCandidate: { placeLocation: { latLng: `${WESTMINSTER.lat}°, ${WESTMINSTER.lng}°` } } },
        };
      }),
    });
    const r = parseString(doc);
    const ds = r.datasets[0]!;
    expect(ds.stays.map((s) => s.off)).toEqual([0, 0, 0, 60, 60]);
    expect(ds.stays.map((s) => [s.start, s.end])).toEqual(stays.map((s) => [s.start, s.end]));
    expect(analyse(ds).home!.evidence.count).toBe(5);
  });

  // Regression: the end fix of a stay used to carry the start offset, so it read 06:00, not 07:00.
  it("keeps the stated end offset on the end fix of a visit that crosses the spring change", () => {
    const [s] = nightsFrom([[2026, 3, 28]]);
    const doc = JSON.stringify({
      semanticSegments: [
        {
          startTime: "2026-03-28T23:00:00.000+00:00",
          endTime: "2026-03-29T07:00:00.000+01:00",
          startTimeTimezoneUtcOffsetMinutes: 0,
          endTimeTimezoneUtcOffsetMinutes: 60,
          visit: { topCandidate: { placeLocation: { latLng: `${WESTMINSTER.lat}°, ${WESTMINSTER.lng}°` } } },
        },
      ],
    });
    const f = parseString(doc).datasets[0]!.fixes;
    expect(Array.from(f.t)).toEqual([s!.start, s!.end]);
    expect(Array.from(f.off)).toEqual([0, 60]);
  });

  // Regression: the leaving time used to be read with the start offset (06:00 instead of 07:00 BST).
  it("reports the local leaving time of nights that cross the spring change", () => {
    const stays = nightsFrom([
      [2026, 3, 28],
      [2027, 3, 27],
      [2028, 3, 25],
    ]);
    expect(stays.map((s) => z.offsetAt(s.end) - s.off)).toEqual([60, 60, 60]);
    expect(analyse(fromStays(stays)).home!.evidence.typicalLeave).toBe(7 * 60);
  });
});

describe("very short invented timelines in every format", () => {
  it.each([1, 2])("parses, analyses and cleans a %i-day person without skips or throws", (days) => {
    const p = simulate({ seed: 31, persona: "office", days });
    for (const fmt of Object.keys(WRITERS) as SampleFormat[]) {
      const text = WRITERS[fmt](p);
      const r = parseString(text, { timeZone: p.zone });
      expect(r.format, fmt).toBe(fmt);
      expect(r.stats.skipped, fmt).toBe(0);
      for (const d of r.datasets) {
        const rep = analyse(d);
        expect(rep.warnings.map((w) => w.code), fmt).toContain("little_data");
        expect(rep.predictability, fmt).toEqual({ insufficient: "too_few_days" });
      }
    }
  });
});
