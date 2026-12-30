import { crowd, toCsv } from "@whereleak/sample";
import { describe, expect, it } from "vitest";
import { ATTACK_IDS, FOUND_M, analyseAll, cleanString, leakSummary, leakTest, parseString, planHoles, seededRandom, type SensitivePlace } from "../src/index";

// Eight invented office workers and students, two weeks each.
const people = crowd(4, 500, ["office", "student"], 21);
const csv = toCsv(people);
const original = parseString(csv, { fileName: "users.csv" });

/** Mask with whereleak's own default holes around each user's home and work. */
function masked(removeOvernight = false) {
  const reports = analyseAll(original);
  const places: SensitivePlace[] = [];
  for (const r of reports) {
    if (r.home) places.push({ lat: r.home.lat, lng: r.home.lng, radiusM: 500, label: "home", userId: r.userId });
    if (r.work) places.push({ lat: r.work.lat, lng: r.work.lng, radiusM: 400, label: "work", userId: r.userId });
  }
  const holes = planHoles(places, seededRandom(3));
  const { output } = cleanString(csv, holes, { places, removeOvernight, removeIds: true }, "csv");
  return parseString(output, { fileName: "masked.csv" });
}

describe("leakTest, one file", () => {
  const r = leakTest(original);

  it("finds a confident home for every invented user in the raw file", () => {
    expect(r.mode).toBe("single");
    expect(r.users).toBe(people.length);
    expect(r.home.eligible).toBe(people.length);
    expect(r.home.exposed).toBe(people.length);
    expect(r.home.share).toBe(1);
    expect(r.byAttack).toBeNull();
  });

  it("has one row per user with no coordinates anywhere", () => {
    expect(r.rows.map((u) => u.userId).sort()).toEqual(people.map((p) => p.id).sort());
    const text = JSON.stringify(r);
    expect(text).not.toMatch(/"(lat|lng)"/);
    expect(text).not.toMatch(/-?\d{1,3}\.\d{4,}/);
  });
});

describe("leakTest, original and masked", () => {
  const plain = leakTest(masked(), original);
  const nights = leakTest(masked(true), original);

  it("compares every user and counts homes per attack", () => {
    expect(plain.mode).toBe("compare");
    expect(plain.users).toBe(people.length);
    expect(plain.home.eligible).toBe(people.length);
    expect(Object.keys(plain.byAttack!).sort()).toEqual([...ATTACK_IDS].sort());
    for (const u of plain.rows) {
      expect(["found", "close", "missed", "nothing"]).toContain(u.home!.verdict);
      expect(u.home!.exposed).toBe(u.home!.verdict === "found");
    }
    expect(plain.home.exposed + plain.home.close).toBeLessThanOrEqual(plain.home.eligible);
  });

  it("masking lowers exposure compared with the raw file", () => {
    expect(plain.home.share).toBeLessThan(1);
    expect(nights.home.share).toBeLessThanOrEqual(plain.home.share);
  });

  it("rounds errors to 10 m and keeps coordinates out", () => {
    for (const u of plain.rows) if (u.home?.bestErrorM != null) expect(u.home.bestErrorM % 10).toBe(0);
    const text = JSON.stringify(plain);
    expect(text).not.toMatch(/"(lat|lng)"/);
    expect(text).not.toMatch(/-?\d{1,3}\.\d{4,}/);
    expect(plain.foundM).toBe(FOUND_M);
  });

  it("counts a user missing from the masked copy as removed, not exposed", () => {
    const lastId = people.at(-1)!.id;
    const fewer = parseString(toCsv(people.slice(0, -1)), { fileName: "fewer.csv" });
    const r = leakTest(fewer, original);
    const row = r.rows.find((u) => u.userId === lastId)!;
    expect(row.removed).toBe(true);
    expect(row.home).toEqual({ confidence: null, verdict: "nothing", bestErrorM: null, exposed: false });
    expect(r.removedUsers).toBe(1);
  });

  it("the summary drops per-user rows", () => {
    const s = leakSummary(plain);
    expect("rows" in s).toBe(false);
    expect(s.home).toEqual(plain.home);
  });
});
