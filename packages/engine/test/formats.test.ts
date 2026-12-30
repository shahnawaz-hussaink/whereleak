import { simulate, WRITERS, type SampleFormat } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { FormatError, Parser, detectFormat, parseString, type FormatId } from "../src/index";

const person = simulate({ seed: 21, persona: "office", days: 14 });
const FORMATS = Object.keys(WRITERS) as SampleFormat[];
const NO_OFFSET: FormatId[] = ["google-records", "google-semantic", "gpx"];

function parseChunked(text: string, size: number, opts = {}) {
  const p = new Parser(opts);
  for (let i = 0; i < text.length; i += size) p.push(text.slice(i, i + size));
  return p.finish();
}

describe.each(FORMATS)("%s", (fmt) => {
  const text = WRITERS[fmt](person);

  it("is detected from the first 64 KB", () => {
    expect(detectFormat(text.slice(0, 65536))).toBe(fmt);
  });

  it("parses every record without skipping any", () => {
    const r = parseString(text, { timeZone: "Asia/Kolkata" });
    expect(r.format).toBe(fmt);
    expect(r.datasets).toHaveLength(1);
    expect(r.stats.skipped).toBe(0);
    expect(r.datasets[0]!.fixes.n).toBeGreaterThan(500);
  });

  it("gives the same result when the file arrives in small chunks", () => {
    const whole = parseString(text, { timeZone: "Asia/Kolkata" });
    const chunked = parseChunked(text, 997, { timeZone: "Asia/Kolkata" });
    expect(chunked.stats).toEqual(whole.stats);
    expect(chunked.datasets[0]!.fixes.n).toBe(whole.datasets[0]!.fixes.n);
    expect(chunked.datasets[0]!.stays.length).toBe(whole.datasets[0]!.stays.length);
  });

  it("keeps each record's local offset (India is +05:30)", () => {
    const r = parseString(text, { timeZone: "Asia/Kolkata" });
    expect(new Set(r.datasets[0]!.fixes.off)).toEqual(new Set([330]));
    expect(r.stats.timeZoneAssumed).toBe(NO_OFFSET.includes(fmt));
  });

  if (NO_OFFSET.includes(fmt)) {
    it("warns when it has to assume a time zone", () => {
      const r = parseString(text);
      expect(r.warnings.map((w) => w.code)).toContain("time_zone_assumed");
      expect(r.stats.assumedTimeZone).toBe("UTC");
    });
  }
});

describe("labels and extras the file states outright", () => {
  it("finds Google's Home/Work labels in iPhone, Android and Takeout exports", () => {
    for (const fmt of ["google-ios", "google-android", "google-semantic"] as const) {
      const labels = parseString(WRITERS[fmt](person)).labels.map((l) => l.label.toLowerCase());
      expect(labels.some((l) => l.includes("home")), fmt).toBe(true);
      // Files repeat a label on every visit; each place is reported once.
      expect(new Set(labels).size, fmt).toBe(labels.length);
      expect(labels.length, fmt).toBe(2);
    }
  });

  it("notices Android raw signals and the location profile", () => {
    const r = parseString(WRITERS["google-android"](person));
    expect(r.stats.hasRawSignals).toBe(true);
    expect(r.stats.hasProfile).toBe(true);
  });
});

describe("London across the clock change", () => {
  it("switches offset from 0 to +60 on 29 March 2026", () => {
    const london = simulate({ seed: 4, persona: "london", days: 63 });
    const r = parseString(WRITERS["google-android"](london));
    const f = r.datasets[0]!.fixes;
    const before = f.off[f.t.findIndex((t) => t > Date.UTC(2026, 2, 28))];
    const after = f.off[f.t.findIndex((t) => t > Date.UTC(2026, 2, 30))];
    expect([before, after]).toEqual([0, 60]);
  });
});

describe("broken files never crash", () => {
  it("counts each kind of broken iPhone record", () => {
    const doc = JSON.stringify([
      { startTime: "2026-02-02T08:00:00.000+05:30", endTime: "2026-02-02T09:00:00.000+05:30", visit: { topCandidate: { placeLocation: "geo:28.6,77.2" } } },
      { startTime: "2026-02-02T08:00:00.000+05:30", endTime: "2026-02-02T09:00:00.000+05:30", visit: { topCandidate: {} } },
      { endTime: "2026-02-02T09:00:00.000+05:30", visit: { topCandidate: { placeLocation: "geo:28.6,77.2" } } },
      { startTime: "2026-02-02T08:00:00.000+05:30", activity: { start: "geo:999,999", end: "geo:28.6,77.2" } },
      { startTime: "2026-02-02T08:00:00.000+05:30", timelinePath: [{ point: "geo:28.6,77.2", durationMinutesOffsetFromStartTime: "5" }, { point: "nonsense" }, 7] },
      { somethingElse: true },
      "not an object",
    ]);
    const r = parseString(doc);
    expect(r.stats.records).toBe(2);
    expect(r.stats.skippedByReason).toEqual({ missing_coords: 1, missing_time: 2, bad_coords: 1, unknown_element: 3 });
  });

  it("keeps what it could read from a truncated file and warns", () => {
    const text = WRITERS["google-ios"](person);
    const r = parseString(text.slice(0, Math.floor(text.length / 2)));
    expect(r.warnings.map((w) => w.code)).toContain("file_truncated");
    expect(r.datasets[0]!.fixes.n).toBeGreaterThan(100);
  });

  it("skips malformed JSON elements and continues", () => {
    const r = parseString('{"locations":[{"latitudeE7":286000000,"longitudeE7":772000000,"timestamp":"2026-02-02T03:00:00Z"},{"latitudeE7":oops},{"latitudeE7":286000000,"longitudeE7":772000000,"timestampMs":"1770001200000"}]}');
    expect(r.stats.records).toBe(2);
    expect(r.stats.skippedByReason.malformed_json).toBe(1);
  });

  it("fixes the old E7 overflow for negative coordinates", () => {
    // -0.128 longitude written as an unsigned 32-bit overflow
    const lngE7 = 4_294_967_296 - 1_280_000;
    const r = parseString(`{"locations":[{"latitudeE7":515080000,"longitudeE7":${lngE7},"timestamp":"2026-02-02T03:00:00Z"}]}`);
    expect(r.datasets[0]!.fixes.lng[0]).toBeCloseTo(-0.128, 6);
  });

  it("rejects Null Island and out-of-range points", () => {
    const csv = "user_id,timestamp,lat,lng\na,2026-02-02T08:00:00+05:30,0,0\na,2026-02-02T08:00:00+05:30,95,10\na,2026-02-02T08:00:00+05:30,28.6,77.2\na,yesterday,28.6,77.2\na,2026-02-02T08:00:00+05:30\n";
    const r = parseString(csv);
    expect(r.stats.records).toBe(1);
    expect(r.stats.skippedByReason).toEqual({ bad_coords: 2, missing_time: 1, bad_row: 1 });
  });

  it("handles quoted CSV fields, CRLF and extra columns", () => {
    const csv = 'Latitude,Longitude,TS,User_ID,note\r\n28.6,77.2,2026-02-02T08:00:00+05:30,"rider, 1","said ""hi"""\r\n';
    const r = parseString(csv);
    expect(r.datasets[0]!.userId).toBe("rider, 1");
  });

  it("splits a multi-user CSV into one dataset per person", () => {
    const r = parseString(WRITERS.csv(person) + WRITERS.csv(simulate({ seed: 22, persona: "student", days: 7 })).split("\n").slice(1).join("\n"));
    expect(r.datasets.map((d) => d.userId).sort()).toEqual(["invented-office-21", "invented-student-22"]);
    expect(r.warnings.map((w) => w.code)).toContain("multiple_users");
  });

  it("counts GPX points without time and a cut-off final point", () => {
    const gpx = '<gpx><trk><trkseg><trkpt lat="28.6" lon="77.2"><time>2026-02-02T03:00:00Z</time></trkpt><trkpt lat="28.6" lon="77.2"></trkpt><trkpt lat="28.6" lon="77';
    const r = parseString(gpx);
    expect(r.stats.records).toBe(1);
    expect(r.stats.skippedByReason).toEqual({ missing_time: 1, truncated: 1 });
  });

  it("throws a clear error for files that aren't location data", () => {
    for (const bad of ["", "hello world", "{\"name\":\"not location\"}", "<html></html>", "[1,2,3]"]) {
      expect(() => parseString(bad), bad).toThrow(FormatError);
    }
  });
});
