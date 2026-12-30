import { describe, expect, it } from "vitest";
import { ZoneResolver, dayKey, formatIso, formatLike, hourOfWeek, localParts, nightKey, parseTime, resolveTime } from "../src/time";

describe("parseTime", () => {
  it("keeps the stated offset", () => {
    const p = parseTime("2026-02-02T08:30:00.000+05:30")!;
    expect(p.off).toBe(330);
    expect(new Date(p.t).toISOString()).toBe("2026-02-02T03:00:00.000Z");
  });

  it("treats Z as an instant with unknown local offset", () => {
    expect(parseTime("2026-02-02T03:00:00Z")).toEqual({ t: Date.UTC(2026, 1, 2, 3), off: null, floating: false });
  });

  it("reads epoch seconds and milliseconds", () => {
    expect(parseTime("1770000000000")!.t).toBe(1770000000000);
    expect(parseTime(1770000000)!.t).toBe(1770000000000);
  });

  it("marks wall-clock times without a zone as floating", () => {
    expect(parseTime("2026-02-02 08:30:00")!.floating).toBe(true);
  });

  it("rejects junk without throwing", () => {
    for (const v of ["", "soon", "2026-13-40T99:99", null, undefined, {}, -5, "2026-02-02T08:30+25:00"]) {
      expect(parseTime(v)).toBeNull();
    }
  });
});

describe("local time", () => {
  it("uses each record's own offset for hour and weekday", () => {
    // 2026-02-01T20:00Z is Mon 01:30 in India but Sun 20:00 in London.
    const t = Date.UTC(2026, 1, 1, 20, 0);
    expect(localParts(t, 330)).toMatchObject({ hour: 1, minute: 30, weekday: 0 });
    expect(localParts(t, 0)).toMatchObject({ hour: 20, weekday: 6 });
    expect(hourOfWeek(t, 330)).toBe(1);
  });

  it("assigns times after midnight to the previous evening's night", () => {
    const t = Date.UTC(2026, 1, 4, 20, 30); // 02:00 on the 5th in India
    expect(dayKey(t, 330)).toBe("2026-02-05");
    expect(nightKey(t, 330)).toBe("2026-02-04");
  });

  it("follows daylight saving with an IANA zone (London, 29 Mar 2026)", () => {
    const z = new ZoneResolver("Europe/London");
    expect(z.offsetAt(Date.UTC(2026, 2, 28, 12))).toBe(0);
    expect(z.offsetAt(Date.UTC(2026, 2, 30, 12))).toBe(60);
    const r = resolveTime(parseTime("2026-03-30T08:00:00")!, z);
    expect(r).toMatchObject({ off: 60, assumed: true });
    expect(new Date(r.t).toISOString()).toBe("2026-03-30T07:00:00.000Z");
  });

  it("formats in the record's own offset and keeps the source's style", () => {
    const t = Date.UTC(2026, 1, 2, 3, 0);
    expect(formatIso(t, 330)).toBe("2026-02-02T08:30:00.000+05:30");
    expect(formatIso(t, -300, false)).toBe("2026-02-01T22:00:00-05:00");
    expect(formatLike("2026-02-02T03:07:00Z", t, 330)).toBe("2026-02-02T03:00:00Z");
    expect(formatLike("1770001620000", t, 330)).toBe(String(t));
  });
});
