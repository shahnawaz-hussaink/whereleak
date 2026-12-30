import { analyseAll, cleanString, parseString, planHoles, seededRandom, type SensitivePlace } from "@whereleak/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANS } from "../src/plans";
import { account, fixture, makeApp, multipart, type TestApp } from "./helpers";

const csv = fixture("sample-company-20-users.csv").toString("utf8");

/** The 20-user sample with whereleak's default holes around each home and work. */
function maskedCsv(): string {
  const original = parseString(csv, { fileName: "users.csv" });
  const places: SensitivePlace[] = [];
  for (const r of analyseAll(original)) {
    if (r.home) places.push({ lat: r.home.lat, lng: r.home.lng, radiusM: 500, label: "home", userId: r.userId });
    if (r.work) places.push({ lat: r.work.lat, lng: r.work.lng, radiusM: 400, label: "work", userId: r.userId });
  }
  return cleanString(csv, planHoles(places, seededRandom(9)), { places, removeIds: true }, "csv").output;
}

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.app.close();
});

describe("API basics and access", () => {
  it("answers health checks without a key", async () => {
    const r = await t.app.inject({ method: "GET", url: "/health" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("refuses requests without a valid key", async () => {
    expect((await t.app.inject({ method: "GET", url: "/v1/account" })).statusCode).toBe(401);
    expect((await t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization: "Bearer wl_nope" } })).statusCode).toBe(401);
    expect((await t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization: "Basic abc" } })).statusCode).toBe(401);
  });

  it("refuses an account whose paid access has ended, before reading any upload", async () => {
    const { auth } = account(t, "business", 1);
    t.clock.t += 2 * 86_400_000;
    const body = await multipart([{ name: "file", content: csv }]);
    const r = await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...auth, ...body.headers }, payload: body.payload });
    t.clock.t -= 2 * 86_400_000;
    expect(r.statusCode).toBe(402);
  });

  it("shows the plan and this month's use", async () => {
    const { auth } = account(t, "check");
    const r = await t.app.inject({ method: "GET", url: "/v1/account", headers: auth });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ plan: "check", testsThisMonth: 0, testsPerMonth: PLANS.check.testsPerMonth });
  });
});

describe("leak tests", () => {
  it("one file: returns totals, and per-user rows only when asked", async () => {
    const { auth } = account(t);
    const body = await multipart([{ name: "file", content: csv, filename: "users.csv" }]);
    const r = await t.app.inject({ method: "POST", url: "/v1/leak-tests?tz=Asia/Kolkata", headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(r.statusCode).toBe(201);
    const j = r.json();
    expect(j.id).toMatch(/^lt_[0-9a-f]{32}$/);
    expect(j.mode).toBe("single");
    expect(j.users).toBe(20);
    expect(j.home.share).toBeGreaterThan(0);
    expect(j.rows).toBeUndefined();

    const withRows = await t.app.inject({ method: "POST", url: "/v1/leak-tests?rows=1", headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(withRows.json().rows).toHaveLength(20);
  });

  it("compare mode: attacks the masked data against the original", async () => {
    const { auth } = account(t);
    const body = await multipart([
      { name: "file", content: maskedCsv(), filename: "masked.csv" },
      { name: "original", content: csv, filename: "users.csv" },
    ]);
    const r = await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(r.statusCode).toBe(201);
    const j = r.json();
    expect(j.mode).toBe("compare");
    expect(Object.keys(j.byAttack)).toHaveLength(6);
    expect(j.home.share).toBeLessThan(1);
  });

  it("stores the result for its own account only, and makes an audit report", async () => {
    const owner = account(t);
    const other = account(t);
    const body = await multipart([{ name: "file", content: csv }]);
    const id = (await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...owner.auth, ...body.headers }, payload: body.payload })).json().id;

    const got = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}`, headers: owner.auth });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toMatchObject({ id, users: 20, mode: "single" });
    expect(got.json().rows).toBeUndefined();
    expect((await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}`, headers: other.auth })).statusCode).toBe(404);

    const report = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}/report`, headers: owner.auth });
    expect(report.statusCode).toBe(200);
    expect(report.headers["content-type"]).toMatch(/text\/html/);
    expect(report.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(report.body).toMatch(/Location leak test/);
    expect(report.body).toMatch(/20 users/);
    expect(report.body).toMatch(/not legal advice/);
    expect(report.body).not.toMatch(/-?\d{1,3}\.\d{4,}/);
  });

  it("enforces the monthly quota", async () => {
    const { account: a, auth } = account(t, "check");
    for (let i = 0; i < PLANS.check.testsPerMonth; i++) t.store.addLeakTest(`lt_quota${i}`, a.id, {}, t.clock.t);
    const body = await multipart([{ name: "file", content: csv }]);
    const r = await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(r.statusCode).toBe(429);
    // A new month starts fresh.
    t.clock.t += 40 * 86_400_000;
    const later = account(t, "check", 90);
    for (let i = 0; i < 3; i++) t.store.addLeakTest(`lt_old${i}`, later.account.id, {}, t.clock.t - 40 * 86_400_000);
    const ok = await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...later.auth, ...body.headers }, payload: body.payload });
    t.clock.t -= 40 * 86_400_000;
    expect(ok.statusCode).toBe(201);
  });

  it("rejects bad requests clearly", async () => {
    const { auth } = account(t);
    const send = async (parts: Parameters<typeof multipart>[0], url = "/v1/leak-tests") => {
      const b = await multipart(parts);
      return t.app.inject({ method: "POST", url, headers: { ...auth, ...b.headers }, payload: b.payload });
    };
    expect((await t.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...auth, "content-type": "text/csv" }, payload: csv })).statusCode).toBe(415);
    expect((await send([{ name: "original", content: csv }])).statusCode).toBe(400);
    expect((await send([{ name: "other", content: csv }])).statusCode).toBe(400);
    expect((await send([{ name: "file", content: csv }], "/v1/leak-tests?tz=Mars/Base")).statusCode).toBe(400);
    const junk = await send([{ name: "file", content: "hello,world\n1,2\n" }]);
    expect(junk.statusCode).toBe(422);
    expect(junk.json().error).toMatch(/doesn't look like location data/);
  });

  it("rejects an upload over the size limit", async () => {
    const small = await makeApp({ maxUploadMb: 0.5 });
    const { auth } = account(small);
    const b = await multipart([{ name: "file", content: csv }]);
    const r = await small.app.inject({ method: "POST", url: "/v1/leak-tests", headers: { ...auth, ...b.headers }, payload: b.payload });
    expect(r.statusCode).toBe(413);
    await small.app.close();
  });
});
