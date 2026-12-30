/**
 * Edge and failure cases for the streaming cleaner (src/clean/cleaner.ts,
 * src/clean/context.ts). Every record here is hand-written and sits at a
 * public landmark in Delhi or London; none of it describes a real person.
 */
import { describe, expect, it } from "vitest";
import { Cleaner, FormatError, cleanString, distance, localParts, parseString, type CleanOptions, type FormatId, type Hole } from "../src/index";

const INDIA_GATE = { lat: 28.612912, lng: 77.22951 };
const CONNAUGHT = { lat: 28.631451, lng: 77.216667 };
const RED_FORT = { lat: 28.656159, lng: 77.24102 };
const QUTUB = { lat: 28.524428, lng: 77.185456 };

/** A hole centred on India Gate; every other landmark here is kilometres away. */
const HOLE: Hole = { ...INDIA_GATE, radiusM: 300 };
const BASE: CleanOptions = { places: [], timeZone: "Asia/Kolkata" };

const geo = (p: { lat: number; lng: number }) => `geo:${p.lat},${p.lng}`;
const deg = (p: { lat: number; lng: number }) => `${p.lat}°, ${p.lng}°`;

// Strings that break naive scanners: braces, brackets, quotes, backslashes, unicode.
const NASTY = 'brace } bracket ] quote " backslash \\ slash-quote \\" उदाहरण ✓ é';

const DOCS: Record<FormatId, string> = {
  "google-ios": JSON.stringify(
    [
      {
        startTime: "2026-02-02T08:07:00.000+05:30",
        endTime: "2026-02-02T09:00:00.000+05:30",
        visit: { probability: "0.9", topCandidate: { placeID: "ChIJ_INVENTED_HOME", semanticType: "Home", placeLocation: geo(INDIA_GATE) } },
      },
      {
        startTime: "2026-02-02T10:07:00.000+05:30",
        endTime: "2026-02-02T11:00:00.000+05:30",
        activity: { start: geo(CONNAUGHT), end: geo(RED_FORT), distanceMeters: "3000", topCandidate: { type: "in passenger vehicle" } },
      },
      {
        startTime: "2026-02-02T11:00:00.000+05:30",
        endTime: "2026-02-02T12:00:00.000+05:30",
        timelinePath: [
          { point: geo(RED_FORT), durationMinutesOffsetFromStartTime: "7" },
          { point: geo(INDIA_GATE), durationMinutesOffsetFromStartTime: "22" },
          { point: geo(QUTUB), durationMinutesOffsetFromStartTime: "52" },
        ],
      },
      {
        note: NASTY,
        startTime: "2026-02-02T13:00:00.000+05:30",
        endTime: "2026-02-02T14:00:00.000+05:30",
        visit: { topCandidate: { semanticType: "Searched Address", placeLocation: geo(QUTUB) } },
      },
    ],
    null,
    1,
  ),
  "google-android": JSON.stringify({
    semanticSegments: [
      {
        startTime: "2026-02-02T08:07:00.000+05:30",
        endTime: "2026-02-02T09:00:00.000+05:30",
        startTimeTimezoneUtcOffsetMinutes: 330,
        visit: { topCandidate: { placeId: "ChIJ_INVENTED_HOME", semanticType: "HOME", placeLocation: { latLng: deg(INDIA_GATE) } } },
      },
      {
        startTime: "2026-02-02T11:00:00.000+05:30",
        endTime: "2026-02-02T12:00:00.000+05:30",
        timelinePath: [
          { point: deg(RED_FORT), time: "2026-02-02T11:07:00.000+05:30" },
          { point: deg(INDIA_GATE), time: "2026-02-02T11:22:00.000+05:30" },
        ],
      },
      { note: NASTY, startTime: "2026-02-02T13:00:00.000+05:30", endTime: "2026-02-02T14:00:00.000+05:30", visit: { topCandidate: { placeLocation: { latLng: deg(QUTUB) } } } },
    ],
    rawSignals: [
      { position: { LatLng: deg(CONNAUGHT), timestamp: "2026-02-02T15:07:00.000+05:30", source: NASTY } },
      { wifiScan: { deliveryTime: "2026-02-02T15:08:00.000+05:30", devicesRecords: [{ mac: 1, rawRssi: -50 }] } },
    ],
    userLocationProfile: { frequentPlaces: [{ placeId: "ChIJ_INVENTED_HOME", placeLocation: deg(INDIA_GATE), label: "HOME" }] },
  }),
  "google-records": JSON.stringify({
    locations: [
      { latitudeE7: 286129120, longitudeE7: 772295100, timestampMs: "1770001620000", deviceTag: 42 },
      { latitudeE7: 286314510, longitudeE7: 772166670, timestamp: "2026-02-02T03:07:00Z", source: NASTY },
      { latitudeE7: 286561590, longitudeE7: 772410200, timestampMs: 1770002520000 },
    ],
  }),
  "google-semantic": JSON.stringify({
    timelineObjects: [
      {
        placeVisit: {
          location: { latitudeE7: 286129120, longitudeE7: 772295100, placeId: "ChIJ_INVENTED_HOME", semanticType: "TYPE_HOME", address: NASTY },
          duration: { startTimestamp: "2026-02-02T02:37:00Z", endTimestamp: "2026-02-02T03:30:00Z" },
        },
      },
      {
        activitySegment: {
          startLocation: { latitudeE7: 286314510, longitudeE7: 772166670 },
          endLocation: { latitudeE7: 286561590, longitudeE7: 772410200 },
          duration: { startTimestampMs: "1770004620000", endTimestampMs: "1770006420000" },
          waypointPath: { waypoints: [{ latE7: 286314510, lngE7: 772166670 }, { latE7: 286129120, lngE7: 772295100 }] },
          simplifiedRawPath: { points: [{ latE7: 286400000, lngE7: 772300000, timestampMs: "1770005000000" }] },
        },
      },
    ],
  }),
  gpx:
    "<?xml version='1.0'?>\n<gpx version='1.1' creator='hand'>\n" +
    "<wpt lat='28.524428' lon='77.185456'><name>Caf&amp;eacute; &lt;stop&gt;</name></wpt>\n" +
    "<trk><name>day</name><trkseg>\n" +
    "<trkpt lat='28.631451' lon='77.216667'><ele>216</ele><time><![CDATA[2026-02-02T03:07:00Z]]></time></trkpt>\n" +
    '<trkpt lat="28.612912" lon="77.22951"><time>2026-02-02T03:22:00Z</time></trkpt>\n' +
    '<trkpt lat="28.656159" lon="77.24102"/>\n' +
    "</trkseg><trkseg>\n" +
    "<trkpt lon='77.185456' lat='28.524428'><time>2026-02-02T04:07:00Z</time></trkpt>\n" +
    "</trkseg></trk>\n" +
    '<rte><rtept lat="28.631451" lon="77.216667"><name>Red, "Fort"</name></rtept></rte>\n' +
    "</gpx>\n",
  csv:
    "\uFEFFuser_id,timestamp,lat,lng,note\r\n" +
    'a,2026-02-02T08:07:00+05:30,28.631451,77.216667,"line one\r\nline two"\r\n' +
    'a,1770001620,28.612912,77.22951,"has ""quotes"", commas"\r\n' +
    "b,2026-02-02 08:37:00,28.656159,77.24102,plain\r\n" +
    "b,1770004620000,28.524428,77.185456,\r\n",
};

const ALL = Object.keys(DOCS) as FormatId[];
const OPTS: CleanOptions = { ...BASE, precisionDecimals: 3, blurMinutes: 15, thinSeconds: 60 };

function cleanChunked(text: string, size: number, format: FormatId | undefined, opts = OPTS, holes: Hole[] = [HOLE]): string {
  const c = new Cleaner(holes, opts, format);
  let out = "";
  for (let i = 0; i < text.length; i += size) out += c.push(text.slice(i, i + size));
  return out + c.finish();
}

function allFixes(text: string, tz = "Asia/Kolkata") {
  return parseString(text, { timeZone: tz }).datasets.flatMap((d) =>
    Array.from({ length: d.fixes.n }, (_, i) => ({ user: d.userId, t: d.fixes.t[i]!, off: d.fixes.off[i]!, lat: d.fixes.lat[i]!, lng: d.fixes.lng[i]! })),
  );
}

describe.each(ALL)("chunk boundaries: %s", (fmt) => {
  const text = DOCS[fmt];
  const whole = cleanString(text, [HOLE], OPTS, fmt).output;

  it("hand-written doc is read as this format and cleans to the same format", () => {
    expect(parseString(text).format).toBe(fmt);
    expect(parseString(whole, { timeZone: "Asia/Kolkata" }).format).toBe(fmt);
  });

  it("gives identical output for every chunk size from 1 to 64 characters", () => {
    for (let size = 1; size <= 64; size++) expect(cleanChunked(text, size, fmt), `chunk ${size}`).toBe(whole);
  });

  it("gives identical output when splitting at every single offset into two pieces", () => {
    for (let cut = 0; cut <= text.length; cut++) {
      const c = new Cleaner([HOLE], OPTS, fmt);
      const out = c.push(text.slice(0, cut)) + c.push(text.slice(cut)) + c.finish();
      expect(out, `cut at ${cut}: ${JSON.stringify(text.slice(Math.max(0, cut - 8), cut + 8))}`).toBe(whole);
    }
  });

  it("gives identical output when the format is detected rather than given", () => {
    expect(cleanChunked(text, 7, undefined)).toBe(whole);
  });

  it("leaves no fix inside the hole and keeps some outside it", () => {
    const left = allFixes(whole);
    expect(left.length).toBeGreaterThan(0);
    expect(left.filter((f) => distance(f.lat, f.lng, HOLE.lat, HOLE.lng) <= HOLE.radiusM)).toEqual([]);
  });

  it("does not lose the awkward strings it keeps (JSON formats)", () => {
    if (fmt === "gpx" || fmt === "csv") return;
    if (fmt === "google-semantic") {
      // The only nasty string is the address of a visit inside the hole.
      expect(whole).not.toContain("backslash");
      return;
    }
    // Survives a round-trip through JSON intact, escapes and all.
    expect(whole).toContain(JSON.stringify(NASTY));
  });
});

describe("JSON writer", () => {
  it("writes valid JSON when an iPhone file is cut off mid-element", () => {
    const text = DOCS["google-ios"];
    const cut = text.slice(0, text.lastIndexOf("timelinePath") + 20);
    const { output } = cleanString(cut, [], BASE, "google-ios");
    expect(() => JSON.parse(output)).not.toThrow();
    expect(JSON.parse(output)).toHaveLength(2);
  });

  // Regression (fixed): Cleaner.finish() (src/clean/cleaner.ts:73-76) closes an object root with "}" but never
  // closes the key array it was writing into, so a truncated Android / Records / Semantic file
  // is cleaned into invalid JSON such as {"locations":[{...}}.
  it("writes valid JSON when an object-rooted file is cut off inside an array", () => {
    for (const fmt of ["google-android", "google-records", "google-semantic"] as const) {
      const text = DOCS[fmt];
      const cut = text.slice(0, Math.floor(text.length * 0.6));
      const { output } = cleanString(cut, [], { ...BASE, stripAndroidExtras: false }, fmt);
      expect(() => JSON.parse(output), `${fmt}: ${output}`).not.toThrow();
    }
  });

  it("writes an empty but valid document when every element is removed", () => {
    const ios = JSON.stringify([{ startTime: "2026-02-02T08:00:00.000+05:30", endTime: "2026-02-02T09:00:00.000+05:30", visit: { topCandidate: { placeLocation: geo(INDIA_GATE) } } }]);
    expect(JSON.parse(cleanString(ios, [HOLE], BASE).output)).toEqual([]);
    const rec = JSON.stringify({ locations: [{ latitudeE7: 286129120, longitudeE7: 772295100, timestamp: "2026-02-02T03:00:00Z" }] });
    expect(JSON.parse(cleanString(rec, [HOLE], BASE).output)).toEqual({ locations: [] });
  });

  it("keeps commas right when the first top-level key is dropped (rawSignals first)", () => {
    const doc = JSON.stringify({
      rawSignals: [{ position: { LatLng: deg(CONNAUGHT), timestamp: "2026-02-02T15:07:00.000+05:30" } }],
      userLocationProfile: { frequentPlaces: [] },
      semanticSegments: [{ startTime: "2026-02-02T13:00:00.000+05:30", endTime: "2026-02-02T14:00:00.000+05:30", visit: { topCandidate: { placeLocation: { latLng: deg(QUTUB) } } } }],
    });
    const { output, stats } = cleanString(doc, [], BASE);
    const j = JSON.parse(output);
    expect(Object.keys(j)).toEqual(["semanticSegments"]);
    expect(stats.removed.androidExtras).toBe(2);
  });

  it("returns only a newline for an empty JSON file of a known format", () => {
    const c = new Cleaner([], BASE, "google-ios");
    expect(c.finish()).toBe("\n");
  });

  it("throws FormatError when nothing was pushed and no format was given", () => {
    expect(() => new Cleaner([], BASE).finish()).toThrow(FormatError);
    expect(() => cleanString("just some notes", [], BASE)).toThrow(FormatError);
  });
});

describe("iPhone timelinePath with durationMinutesOffsetFromStartTime", () => {
  const seg = (startTime: string, offsets: (string | number)[], points = offsets.map(() => geo(CONNAUGHT))) =>
    JSON.stringify([
      {
        startTime,
        endTime: "2026-02-03T00:00:00.000+05:30",
        timelinePath: offsets.map((o, i) => ({ point: points[i], durationMinutesOffsetFromStartTime: o })),
      },
    ]);

  it("rounds offsets to the blur step and keeps string vs number types", () => {
    const { output } = cleanString(seg("2026-02-02T08:07:00.000+05:30", ["7", "8", 22, 23, "0"]), [], { ...BASE, blurMinutes: 15 });
    const [s] = JSON.parse(output);
    expect(s.startTime).toBe("2026-02-02T08:00:00.000+05:30");
    expect(s.timelinePath.map((p: { durationMinutesOffsetFromStartTime: unknown }) => p.durationMinutesOffsetFromStartTime)).toEqual(["0", "15", 15, 30, "0"]);
  });

  it("leaves offsets alone when blur is off", () => {
    const { output } = cleanString(seg("2026-02-02T08:07:00.000+05:30", ["7", 22]), [], BASE);
    expect(JSON.parse(output)[0].timelinePath.map((p: { durationMinutesOffsetFromStartTime: unknown }) => p.durationMinutesOffsetFromStartTime)).toEqual(["7", 22]);
  });

  it("uses start + offset for overnight removal", () => {
    // 21:50 start: +5 → 21:55 (kept), +15 → 22:05 (night), +490 → 06:00 next day (kept).
    const { output, stats } = cleanString(seg("2026-02-02T21:50:00.000+05:30", ["5", "15", "490"]), [], { ...BASE, removeOvernight: true });
    expect(JSON.parse(output)[0].timelinePath.map((p: { durationMinutesOffsetFromStartTime: string }) => p.durationMinutesOffsetFromStartTime)).toEqual(["5", "490"]);
    expect(stats.removed.overnight).toBe(1);
  });

  it("uses start + offset for thinning", () => {
    const { output, stats } = cleanString(seg("2026-02-02T10:00:00.000+05:30", ["0", "1", "2", "10", "11"]), [], { ...BASE, thinSeconds: 300 });
    expect(JSON.parse(output)[0].timelinePath.map((p: { durationMinutesOffsetFromStartTime: string }) => p.durationMinutesOffsetFromStartTime)).toEqual(["0", "10"]);
    expect(stats.removed.thinned).toBe(3);
  });

  it("drops the whole segment when every point is in a hole, and still applies holes without a start time", () => {
    const inHole = cleanString(seg("2026-02-02T10:00:00.000+05:30", ["0", "5"], [geo(INDIA_GATE), geo(INDIA_GATE)]), [HOLE], BASE);
    expect(JSON.parse(inHole.output)).toEqual([]);
    expect(inHole.stats.removed.inHole).toBe(2);

    const noStart = JSON.stringify([{ timelinePath: [{ point: geo(INDIA_GATE), durationMinutesOffsetFromStartTime: "0" }, { point: geo(QUTUB), durationMinutesOffsetFromStartTime: "5" }] }]);
    const r = cleanString(noStart, [HOLE], { ...BASE, removeOvernight: true, thinSeconds: 3600 });
    expect(JSON.parse(r.output)[0].timelinePath).toEqual([{ point: geo(QUTUB), durationMinutesOffsetFromStartTime: "5" }]);
  });

  it("reduces precision of path points", () => {
    const { output } = cleanString(seg("2026-02-02T10:00:00.000+05:30", ["0"], ["geo:28.631451,77.216667"]), [], { ...BASE, precisionDecimals: 3 });
    expect(JSON.parse(output)[0].timelinePath[0].point).toBe("geo:28.631,77.217");
  });

  it("treats a visit overlapping the night by under an hour as a day visit and by exactly an hour as overnight", () => {
    const visit = (start: string, end: string) =>
      JSON.stringify([{ startTime: start, endTime: end, visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } }]);
    const keep = cleanString(visit("2026-02-02T21:30:00.000+05:30", "2026-02-02T22:45:00.000+05:30"), [], { ...BASE, removeOvernight: true });
    expect(JSON.parse(keep.output)).toHaveLength(1);
    const drop = cleanString(visit("2026-02-02T21:30:00.000+05:30", "2026-02-02T23:00:00.000+05:30"), [], { ...BASE, removeOvernight: true });
    expect(JSON.parse(drop.output)).toEqual([]);
  });

  // Regression (fixed): CleanContext.overlapsNight (src/clean/context.ts:85-92) samples the visit in 15-minute
  // steps from its start time and counts each step as all-night or all-day. A visit starting
  // off the quarter hour, 21:59 → 23:00 local (60 minutes inside 22:00-06:00), is measured as
  // 46 minutes, so it is kept even though removeOvernight promises to drop stays overlapping
  // the night by an hour or more.
  it("drops a visit overlapping the night by exactly an hour when it starts off the quarter hour", () => {
    const doc = JSON.stringify([{ startTime: "2026-02-02T21:59:00.000+05:30", endTime: "2026-02-02T23:00:00.000+05:30", visit: { topCandidate: { placeLocation: geo(CONNAUGHT) } } }]);
    expect(JSON.parse(cleanString(doc, [], { ...BASE, removeOvernight: true }).output)).toEqual([]);
  });
});

describe("Android extras", () => {
  const doc = JSON.stringify({
    semanticSegments: [],
    rawSignals: [
      { position: { LatLng: deg(INDIA_GATE), timestamp: "2026-02-02T08:00:00.000+05:30" } },
      { position: { LatLng: "28.631451°, 77.216667°", timestamp: "2026-02-02T08:07:00.000+05:30" } },
      { position: { LatLng: "not a coordinate", timestamp: "2026-02-02T08:09:00.000+05:30" } },
      { wifiScan: { deliveryTime: "2026-02-02T08:10:00.000+05:30" } },
      { activityRecord: { probableActivities: [] } },
    ],
    userLocationProfile: { frequentPlaces: [{ placeId: "ChIJ_INVENTED_HOME", placeLocation: deg(INDIA_GATE), label: "HOME" }] },
  });

  // Wi-Fi scans are always dropped: access points can be looked up to an address.
  it("keeps rawSignals when stripAndroidExtras=false, but still applies holes, precision and blur", () => {
    const { output, stats } = cleanString(doc, [HOLE], { ...BASE, stripAndroidExtras: false, precisionDecimals: 3, blurMinutes: 15 });
    const j = JSON.parse(output);
    expect(j.rawSignals).toEqual([
      { position: { LatLng: "28.631°, 77.217°", timestamp: "2026-02-02T08:00:00.000+05:30" } },
      { activityRecord: { probableActivities: [] } },
    ]);
    expect(stats.removed.inHole).toBe(1);
    expect(stats.removed.androidExtras).toBe(2); // the Wi-Fi scan, and the profile because removeIds defaults to true
    expect(j.userLocationProfile).toBeUndefined();
    expect(parseString(output).stats.hasRawSignals).toBe(true);
  });

  it("strips every rawSignal (in or out of a hole) by default and counts them", () => {
    const { output, stats } = cleanString(doc, [HOLE], BASE);
    expect(JSON.parse(output)).toEqual({ semanticSegments: [] });
    expect(stats.removed.androidExtras).toBe(6);
    expect(stats.removed.inHole).toBe(0);
  });

  // Regression (fixed): with stripAndroidExtras=false and removeIds=false the cleaner writes userLocationProfile
  // verbatim (src/clean/cleaner.ts:136-143 copies top-level non-array values unchanged). Holes and
  // precisionDecimals are never applied to it, so the exact hidden place (here the hole centre)
  // survives in frequentPlaces[].placeLocation, while the same point in rawSignals is removed.
  it("never leaves a coordinate inside a hole in a kept userLocationProfile", () => {
    const { output } = cleanString(doc, [HOLE], { ...BASE, stripAndroidExtras: false, removeIds: false, precisionDecimals: 3 });
    expect(output).not.toContain(deg(INDIA_GATE));
  });

  it("uses startTimeTimezoneUtcOffsetMinutes for floating segment times", () => {
    const seg = JSON.stringify({
      semanticSegments: [
        {
          startTime: "2026-02-02T22:30:00",
          endTime: "2026-02-02T23:59:00",
          startTimeTimezoneUtcOffsetMinutes: 330,
          visit: { topCandidate: { placeLocation: { latLng: deg(CONNAUGHT) } } },
        },
      ],
    });
    // In UTC this visit would be 17:00-18:29 (day); the hint makes it 22:30-23:59 IST (night).
    const r = cleanString(seg, [], { places: [], timeZone: "UTC", removeOvernight: true });
    expect(JSON.parse(r.output).semanticSegments).toEqual([]);
    expect(r.stats.removed.overnight).toBe(1);
  });
});

describe("Records.json", () => {
  const rec = (locs: unknown[]) => JSON.stringify({ locations: locs });
  const at = (ms: number, extra: object = {}) => ({ latitudeE7: 286314510, longitudeE7: 772166670, timestampMs: String(ms), ...extra });
  const T0 = Date.UTC(2026, 1, 2, 3, 7); // 08:37 IST

  it("blurs timestampMs and keeps it a millisecond string, or a number when it was one", () => {
    const { output } = cleanString(rec([at(T0), { latitudeE7: 286314510, longitudeE7: 772166670, timestampMs: T0 + 60_000 }]), [], { ...BASE, blurMinutes: 15 });
    const [a, b] = JSON.parse(output).locations;
    expect(a.timestampMs).toBe(String(Date.UTC(2026, 1, 2, 3, 0)));
    expect(b.timestampMs).toBe(Date.UTC(2026, 1, 2, 3, 0));
  });

  it("thins and removes overnight fixes using timestampMs alone", () => {
    const night = Date.UTC(2026, 1, 2, 17, 0); // 22:30 IST
    const { output, stats } = cleanString(rec([at(T0), at(T0 + 30_000), at(T0 + 120_000), at(night)]), [], { ...BASE, thinSeconds: 60, removeOvernight: true });
    expect(JSON.parse(output).locations.map((l: { timestampMs: string }) => Number(l.timestampMs))).toEqual([T0, T0 + 120_000]);
    expect(stats).toMatchObject({ fixesIn: 4, fixesOut: 2, removed: { thinned: 1, overnight: 1 } });
  });

  it("rounds E7 values, fixing the old unsigned overflow on the way", () => {
    const lngE7 = 4_294_967_296 - 1_259_000; // -0.1259 (London) written as unsigned 32-bit
    const { output } = cleanString(rec([{ latitudeE7: 515007290, longitudeE7: lngE7, timestamp: "2026-02-02T03:00:00Z" }]), [], { ...BASE, precisionDecimals: 3 });
    const [l] = JSON.parse(output).locations;
    expect(l).toMatchObject({ latitudeE7: 515010000, longitudeE7: -1260000 });
  });

  // The cleaner fails closed: a record it cannot check (no coordinates, no time, not an object)
  // is dropped and counted, never copied as it is.
  it("drops records without usable coordinates or time, and junk, and counts them", () => {
    const { output, stats } = cleanString(
      rec([
        { timestamp: "2026-02-02T03:00:00Z" },
        { latitudeE7: 286129120, longitudeE7: 772295100, timestamp: "2026-02-02T03:00:00Z" },
        { latitudeE7: 286314510, longitudeE7: 772166670 },
        at(T0),
        "junk",
      ]),
      [HOLE],
      { ...BASE, removeOvernight: true, thinSeconds: 60 },
    );
    expect(JSON.parse(output).locations).toEqual([at(T0)]);
    expect(stats.removed.inHole).toBe(1);
    expect(stats.removed.unchecked).toBe(3);
  });

  it("removes deviceTag inside locations with removeIds and counts it", () => {
    const { output, stats } = cleanString(rec([at(T0, { deviceTag: -12345, platformType: "ANDROID" })]), [], BASE);
    expect(JSON.parse(output).locations[0]).toEqual(at(T0));
    expect(stats.identifiersRemoved).toBe(2);
  });
});

describe("GPX", () => {
  const wrap = (body: string) => `<?xml version="1.0"?><gpx version="1.1">${body}</gpx>`;

  it("reads single-quoted attributes in either order", () => {
    const r = parseString(wrap("<trk><trkseg><trkpt lon='77.216667' lat='28.631451'><time>2026-02-02T03:00:00Z</time></trkpt></trkseg></trk>"));
    expect([r.datasets[0]!.fixes.lat[0], r.datasets[0]!.fixes.lng[0]]).toEqual([28.631451, 77.216667]);
  });

  it("unwraps CDATA in time and name", () => {
    const r = parseString(wrap("<wpt lat='28.612912' lon='77.22951'><name><![CDATA[Home]]></name></wpt><trk><trkseg><trkpt lat='28.6' lon='77.2'><time><![CDATA[2026-02-02T03:00:00Z]]></time></trkpt></trkseg></trk>"));
    expect(r.labels.map((l) => l.label)).toEqual(["Home"]);
    expect(r.stats.records).toBe(1);
    expect(r.stats.skipped).toBe(0);
  });

  // Regression (fixed): child() in src/formats/gpx.ts:22-24 strips the CDATA markers before trimming, so a
  // pretty-printed <time>\n  <![CDATA[...]]>\n</time> keeps the markers: the time does not parse
  // (counted as missing_time) and a waypoint named that way is labelled "<![CDATA[Home]]>".
  it("unwraps CDATA surrounded by whitespace", () => {
    const r = parseString(wrap("<wpt lat='28.612912' lon='77.22951'><name>\n  <![CDATA[Home]]>\n</name></wpt><trk><trkseg><trkpt lat='28.6' lon='77.2'><time>\n  <![CDATA[2026-02-02T03:00:00Z]]>\n</time></trkpt></trkseg></trk>"));
    expect(r.labels.map((l) => l.label)).toEqual(["Home"]);
    expect(r.stats.records).toBe(1);
  });

  it("removes waypoint names like 'Home' with removeIds, and keeps them escaped otherwise", () => {
    const text = wrap("<wpt lat='28.524428' lon='77.185456'><name>Home &amp; &lt;family&gt;</name></wpt>");
    expect(parseString(text).labels.map((l) => l.label)).toEqual(["Home & <family>"]);

    const removed = cleanString(text, [], BASE);
    expect(removed.output).not.toMatch(/<name>/);
    expect(removed.stats.identifiersRemoved).toBe(1);
    expect(parseString(removed.output).labels).toEqual([]);

    const kept = cleanString(text, [], { ...BASE, removeIds: false });
    expect(kept.output).toContain("<name>Home &amp; &lt;family&gt;</name>");
    expect(parseString(kept.output).labels.map((l) => l.label)).toEqual(["Home & <family>"]);
  });

  it("drops a 'Home' waypoint inside a hole even though it has no time", () => {
    const { output, stats } = cleanString(wrap("<wpt lat='28.612912' lon='77.22951'><name>Home</name></wpt>"), [HOLE], { ...BASE, removeIds: false });
    expect(output).not.toContain("wpt");
    expect(stats.removed.inHole).toBe(1);
  });

  it("keeps a self-closing trkpt outside a hole and drops one inside", () => {
    const { output } = cleanString(wrap("<trk><trkseg><trkpt lat='28.612912' lon='77.22951'/><trkpt lat='28.631451' lon='77.216667' /></trkseg></trk>"), [HOLE], BASE);
    expect(output).toContain('<trkpt lat="28.631451" lon="77.216667"></trkpt>');
    expect(output).not.toContain("77.22951");
  });

  it("does not write empty segments when a whole segment falls in a hole", () => {
    const pt = (p: { lat: number; lng: number }, m: number) => `<trkpt lat="${p.lat}" lon="${p.lng}"><time>2026-02-02T03:${String(m).padStart(2, "0")}:00Z</time></trkpt>`;
    const text = wrap(`<trk><trkseg>${pt(CONNAUGHT, 0)}</trkseg><trkseg>${pt(INDIA_GATE, 1)}${pt(INDIA_GATE, 2)}</trkseg><trkseg>${pt(QUTUB, 3)}</trkseg></trk>`);
    const { output } = cleanString(text, [HOLE], BASE);
    expect(output.match(/<trkseg>/g)).toHaveLength(2);
    expect(output).not.toMatch(/<trkseg>\s*<\/trkseg>/);
  });

  it("closes its tags when the input is cut off mid-point", () => {
    const text = DOCS.gpx;
    const cut = text.slice(0, text.indexOf("<trkpt lon=") + 20);
    const { output } = cleanString(cut, [], BASE);
    expect(output.trimEnd().endsWith("</trkseg>\n</trk>\n</gpx>")).toBe(true);
    expect(parseString(output).stats.skipped).toBe(1); // the self-closing point without a time
  });

  it("writes a valid empty GPX for an empty file of known format", () => {
    const out = new Cleaner([], BASE, "gpx").finish();
    expect(out).toMatch(/^<\?xml[^>]*>\n<gpx [^>]*>\n<\/gpx>\n$/);
  });
});

describe("CSV", () => {
  it("keeps the BOM and header, and quotes fields that need it", () => {
    // removeIds off keeps the free-text column, so its quoting is exercised.
    const { output } = cleanString(DOCS.csv, [], { ...BASE, removeIds: false });
    const lines = output.split("\n");
    expect(lines[0]).toBe("\uFEFFuser_id,timestamp,lat,lng,note");
    expect(output).toContain('"line one\r\nline two"');
    expect(output).toContain('"has ""quotes"", commas"');
    const r = parseString(output, { timeZone: "Asia/Kolkata" });
    expect(r.format).toBe("csv");
    expect(r.stats.records).toBe(4);
    expect(r.stats.skipped).toBe(0);
  });

  it("drops columns it does not recognise (such as free-text notes) by default", () => {
    const { output, stats } = cleanString(DOCS.csv, [], BASE);
    expect(output.split("\n")[0]).toBe("\uFEFFuser_id,timestamp,lat,lng");
    expect(output).not.toContain("quotes");
    expect(stats.identifiersRemoved).toBe(1);
    expect(parseString(output, { timeZone: "Asia/Kolkata" }).stats.records).toBe(4);
  });

  it("reads a BOM header with quoted newlines as one record per row", () => {
    const r = parseString(DOCS.csv, { timeZone: "Asia/Kolkata" });
    expect(r.stats.elements).toBe(4);
    expect(r.datasets.map((d) => [d.userId, d.fixes.n])).toEqual([
      ["a", 2],
      ["b", 2],
    ]);
  });

  it("blurs epoch seconds as epoch seconds and epoch ms as epoch ms", () => {
    const csv = "user_id,timestamp,lat,lng\na,1770001620,28.631451,77.216667\na,1770004620000,28.631451,77.216667\n";
    const rows = cleanString(csv, [], { ...BASE, blurMinutes: 15 }).output.trim().split("\n").slice(1).map((l) => l.split(",")[1]);
    expect(rows).toEqual([String(Date.UTC(2026, 1, 2, 3, 0) / 1000), String(Date.UTC(2026, 1, 2, 3, 45))]);
  });

  // Regression (fixed): formatLike (src/time.ts:181-182) only keeps the epoch style for digit-only strings, so a
  // fractional epoch-seconds timestamp ("1770001620.5", as written by many scripts) is rewritten
  // as an ISO string by blurMinutes, changing the column's format in the "same format" copy.
  it("keeps fractional epoch seconds as epoch seconds when blurring", () => {
    const csv = "user_id,timestamp,lat,lng\na,1770001620.5,28.631451,77.216667\n";
    const row = cleanString(csv, [], { ...BASE, blurMinutes: 15 }).output.trim().split("\n")[1]!;
    expect(row.split(",")[1]).toMatch(/^\d+(\.\d+)?$/);
  });

  it("blurs floating local times in the given zone and keeps them floating", () => {
    const csv = "user_id,timestamp,lat,lng\na,2026-02-02 08:07:00,28.631451,77.216667\na,2026-02-02T08:52:30,28.631451,77.216667\n";
    const rows = cleanString(csv, [], { ...BASE, blurMinutes: 15 }).output.trim().split("\n").slice(1).map((l) => l.split(",")[1]);
    expect(rows).toEqual(["2026-02-02 08:00:00", "2026-02-02T08:45:00"]);
  });

  it("uses the timeZone option for overnight removal of UTC and floating times", () => {
    // 17:00Z is 22:30 in India but 17:00 in UTC.
    const csv = "user_id,timestamp,lat,lng\na,2026-02-02T17:00:00Z,28.631451,77.216667\na,2026-02-02 23:00:00,28.631451,77.216667\n";
    expect(cleanString(csv, [], { places: [], timeZone: "Asia/Kolkata", removeOvernight: true }).stats.removed.overnight).toBe(2);
    expect(cleanString(csv, [], { places: [], timeZone: "UTC", removeOvernight: true }).stats.removed.overnight).toBe(1);
  });

  it("falls back to UTC for an unknown time zone instead of throwing", () => {
    const csv = "user_id,timestamp,lat,lng\na,2026-02-02T17:00:00Z,28.631451,77.216667\n";
    const r = cleanString(csv, [], { places: [], timeZone: "Mars/Olympus_Mons", removeOvernight: true });
    expect(r.stats.removed.overnight).toBe(0);
  });

  it("throws FormatError for a CSV whose header has no lat/lng/time columns", () => {
    expect(() => cleanString("name,city\nx,y\n", [], BASE, "csv")).toThrow(FormatError);
  });

  it("drops rows with missing or broken coordinates without throwing", () => {
    const csv = "user_id,timestamp,lat,lng\na,2026-02-02T08:00:00+05:30\na,2026-02-02T08:00:00+05:30,95,10\na,2026-02-02T08:00:00+05:30,28.631451,77.216667\n";
    const { output, stats } = cleanString(csv, [], BASE);
    expect(output.trim().split("\n")).toHaveLength(2);
    expect(stats).toMatchObject({ elementsIn: 3, elementsOut: 1 });
  });
});

describe("holes per userId", () => {
  const csv =
    "user_id,timestamp,lat,lng\n" +
    "a,2026-02-02T08:00:00+05:30,28.612912,77.22951\n" +
    "b,2026-02-02T08:00:00+05:30,28.612912,77.22951\n" +
    ",2026-02-02T08:00:00+05:30,28.612912,77.22951\n" +
    "a,2026-02-02T09:00:00+05:30,28.631451,77.216667\n";
  const users = (out: string) => out.trim().split("\n").slice(1).map((l) => l.split(",")[0]);

  it("applies a user's hole only to that user", () => {
    const { output, stats } = cleanString(csv, [{ ...HOLE, userId: "a" }], BASE);
    expect(users(output)).toEqual(["b", "", "a"]);
    expect(stats.removed.inHole).toBe(1);
  });

  it("applies a hole without userId (or with null) to everyone, including rows with no user", () => {
    expect(users(cleanString(csv, [HOLE], BASE).output)).toEqual(["a"]);
    expect(users(cleanString(csv, [{ ...HOLE, userId: null }], BASE).output)).toEqual(["a"]);
  });

  it("does not match a user id by prefix, case or surrounding spaces", () => {
    const c = "user_id,timestamp,lat,lng\nA,2026-02-02T08:00:00+05:30,28.612912,77.22951\n aa ,2026-02-02T08:00:00+05:30,28.612912,77.22951\n a ,2026-02-02T08:00:00+05:30,28.612912,77.22951\n";
    // " a " is trimmed to "a" for matching, so only that row is removed.
    expect(users(cleanString(c, [{ ...HOLE, userId: "a" }], BASE).output)).toEqual(["A", " aa "]);
  });

  it("thins each user's stream independently", () => {
    const c =
      "user_id,timestamp,lat,lng\n" +
      "a,2026-02-02T08:00:00+05:30,28.631451,77.216667\n" +
      "b,2026-02-02T08:00:10+05:30,28.631451,77.216667\n" +
      "a,2026-02-02T08:00:20+05:30,28.631451,77.216667\n" +
      "b,2026-02-02T08:00:30+05:30,28.631451,77.216667\n";
    const { output } = cleanString(c, [], { ...BASE, thinSeconds: 60 });
    expect(users(output)).toEqual(["a", "b"]);
  });
});

describe("overnight removal across the London clock changes", () => {
  const LONDON = "51.5007,-0.1246"; // Westminster, a public landmark
  const rows = (times: string[]) => "user_id,timestamp,lat,lng\n" + times.map((t) => `a,${t},${LONDON}`).join("\n") + "\n";
  const keptTimes = (times: string[]) =>
    cleanString(rows(times), [], { places: [], timeZone: "Europe/London", removeOvernight: true })
      .output.trim()
      .split("\n")
      .slice(1)
      .map((l) => l.split(",")[1]);

  it("uses BST after the spring change (29 March 2026)", () => {
    expect(
      keptTimes([
        "2026-03-28T05:15:00Z", // 05:15 GMT: night
        "2026-03-29T05:15:00Z", // 06:15 BST: day
        "2026-03-29 05:30:00", // 05:30 BST: night
        "2026-03-29 06:30:00", // 06:30 BST: day
        "2026-03-29T21:30:00Z", // 22:30 BST: night
      ]),
    ).toEqual(["2026-03-29T05:15:00Z", "2026-03-29 06:30:00"]);
  });

  it("uses GMT after the autumn change (25 October 2026)", () => {
    expect(
      keptTimes([
        "2026-10-24T05:15:00Z", // 06:15 BST: day
        "2026-10-25T05:15:00Z", // 05:15 GMT: night
        "2026-10-25 06:15:00", // 06:15 GMT: day
        "2026-10-25T21:30:00Z", // 21:30 GMT: day
      ]),
    ).toEqual(["2026-10-24T05:15:00Z", "2026-10-25 06:15:00", "2026-10-25T21:30:00Z"]);
  });

  it("counts every fix of a night that crosses the change exactly once", () => {
    // Every 30 minutes from 21:00 GMT on 28 March to 08:00 BST on 29 March.
    const times: string[] = [];
    for (let t = Date.UTC(2026, 2, 28, 21); t <= Date.UTC(2026, 2, 29, 7); t += 30 * 60_000) times.push(new Date(t).toISOString());
    const { output, stats } = cleanString(rows(times), [], { places: [], timeZone: "Europe/London", removeOvernight: true });
    const kept = parseString(output, { timeZone: "Europe/London" }).datasets[0]!.fixes;
    for (let i = 0; i < kept.n; i++) {
      const h = localParts(kept.t[i]!, kept.off[i]!).hour;
      expect(h >= 22 || h < 6).toBe(false);
    }
    // 22:00-00:30 GMT is 6 fixes; 01:00 GMT does not exist (it is 02:00 BST); 02:00-05:30 BST is 8.
    expect(stats.removed.overnight).toBe(14);
    expect(stats.fixesIn).toBe(times.length);
  });
});
