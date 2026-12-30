/**
 * Edge and failure cases for auth, uploads, stored results and the audit report.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashKey, keyHint, newId, newKey } from "../src/keys";
import { account, fixture, makeApp, multipart, type TestApp } from "./helpers";

const oneUser = fixture("sample-one-user.csv").toString("utf8");
const DAY = 86_400_000;

let t: TestApp;
beforeAll(async () => {
  t = await makeApp();
});
afterAll(async () => {
  await t.app.close();
});

const getAccount = (authorization: string) => t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization } });

async function upload(auth: Record<string, string>, parts: Parameters<typeof multipart>[0], url = "/v1/leak-tests") {
  const b = await multipart(parts);
  return t.app.inject({ method: "POST", url, headers: { ...auth, ...b.headers }, payload: b.payload });
}

describe("auth header variants", () => {
  it("accepts extra spaces between the scheme and the key, and trailing spaces", async () => {
    const { key } = account(t);
    expect((await getAccount(`Bearer    ${key}`)).statusCode).toBe(200);
    expect((await getAccount(`Bearer ${key}   `)).statusCode).toBe(200);
  });

  // RFC 7235 section 2.1: the auth scheme is case-insensitive.
  it("accepts the scheme in any case ('bearer', 'BEARER')", async () => {
    const { key } = account(t);
    expect((await getAccount(`bearer ${key}`)).statusCode).toBe(200);
    expect((await getAccount(`BEARER ${key}`)).statusCode).toBe(200);
  });

  it("refuses a bare key, an empty bearer, and a key with junk after it", async () => {
    const { key } = account(t);
    for (const h of [key, "Bearer", "Bearer ", "Bearer    ", `Bearer ${key}x`, `Bearer ${key} ${key}`, `Bearer ${key.slice(0, -1)}`])
      expect((await getAccount(h)).statusCode, JSON.stringify(h.slice(0, 12))).toBe(401);
  });

  it("refuses a revoked key, while another live key on the same account still works", async () => {
    const { account: a, key } = account(t);
    const spare = newKey();
    t.store.addKey(hashKey(spare), a.id, keyHint(spare), t.clock.t);
    t.store.db.prepare("update api_keys set revoked_at = ? where hash = ?").run(t.clock.t, hashKey(key));
    expect((await getAccount(`Bearer ${key}`)).statusCode).toBe(401);
    expect((await getAccount(`Bearer ${spare}`)).statusCode).toBe(200);
    expect(t.store.keyCount(a.id)).toBe(1);
  });

  it("refuses a plan that ends exactly now (402), and allows it 1 ms before", async () => {
    const { account: a, key } = account(t, "check", 1);
    const saved = t.clock.t;
    t.clock.t = a.paidUntil;
    const atEnd = await getAccount(`Bearer ${key}`);
    t.clock.t = a.paidUntil - 1;
    const justBefore = await getAccount(`Bearer ${key}`);
    t.clock.t = saved;
    expect(atEnd.statusCode).toBe(402);
    expect(justBefore.statusCode).toBe(200);
  });

  it("refuses an account created with zero days of access", async () => {
    const { key } = account(t, "business", 0);
    expect((await getAccount(`Bearer ${key}`)).statusCode).toBe(402);
  });

  it("checks auth before the upload and before the time zone", async () => {
    const r = await upload({ authorization: "Bearer wl_nope" }, [{ name: "file", content: oneUser }], "/v1/leak-tests?tz=Mars/Base");
    expect(r.statusCode).toBe(401);
  });
});

describe("multipart edge cases", () => {
  it("refuses two 'file' parts with 400 and stores nothing", async () => {
    const { account: a, auth } = account(t);
    const r = await upload(auth, [
      { name: "file", content: oneUser },
      { name: "file", content: oneUser },
    ]);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/only one 'file'/);
    expect(t.store.testsThisMonth(a.id, t.clock.t)).toBe(0);
  });

  it("refuses two 'original' parts", async () => {
    const { auth } = account(t);
    const r = await upload(auth, [
      { name: "original", content: oneUser },
      { name: "original", content: oneUser },
    ]);
    expect(r.statusCode).toBe(400);
  });

  it("refuses more file parts than the limit with 413", async () => {
    const { auth } = account(t);
    const r = await upload(auth, [
      { name: "file", content: oneUser },
      { name: "original", content: oneUser },
      { name: "file", content: oneUser },
    ]);
    expect(r.statusCode).toBe(413);
  });

  it("an empty file part is 422, not 500", async () => {
    const { account: a, auth } = account(t);
    const r = await upload(auth, [{ name: "file", content: "" }]);
    expect(r.statusCode).toBe(422);
    expect(t.store.testsThisMonth(a.id, t.clock.t)).toBe(0);
  });

  it("a whitespace-only or header-only file is 422", async () => {
    const { auth } = account(t);
    expect((await upload(auth, [{ name: "file", content: "  \n\n\t" }])).statusCode).toBe(422);
    expect((await upload(auth, [{ name: "file", content: "user_id,timestamp,lat,lng\n" }])).statusCode).toBe(422);
  });

  it("a text field named 'file' does not count as the dataset", async () => {
    const { auth } = account(t);
    const fd = new FormData();
    fd.append("file", oneUser);
    const req = new Request("http://local/", { method: "POST", body: fd });
    const r = await t.app.inject({
      method: "POST",
      url: "/v1/leak-tests",
      headers: { ...auth, "content-type": req.headers.get("content-type")! },
      payload: Buffer.from(await req.arrayBuffer()),
    });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/'file' part/);
  });

  it("a text field next to a real file is ignored", async () => {
    const { auth } = account(t);
    const fd = new FormData();
    fd.append("note", "hello");
    fd.append("file", new Blob([oneUser]), "one.csv");
    const req = new Request("http://local/", { method: "POST", body: fd });
    const r = await t.app.inject({
      method: "POST",
      url: "/v1/leak-tests",
      headers: { ...auth, "content-type": req.headers.get("content-type")! },
      payload: Buffer.from(await req.arrayBuffer()),
    });
    expect(r.statusCode).toBe(201);
    expect(r.json().users).toBe(1);
  });

  it("a multipart body with no parts at all is 400", async () => {
    const { auth } = account(t);
    const req = new Request("http://local/", { method: "POST", body: new FormData() });
    const r = await t.app.inject({
      method: "POST",
      url: "/v1/leak-tests",
      headers: { ...auth, "content-type": req.headers.get("content-type")! },
      payload: Buffer.from(await req.arrayBuffer()),
    });
    expect(r.statusCode).toBe(400);
  });

  it("reads a Google Timeline (Android) JSON export", async () => {
    const { auth } = account(t);
    const r = await upload(auth, [{ name: "file", content: fixture("sample-android-timeline-export.json"), filename: "Timeline.json" }]);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ mode: "single", users: 1 });
  });

  it("reads a GPX track, with or without a file name", async () => {
    const { auth } = account(t);
    const gpx = fixture("sample-track.gpx");
    const named = await upload(auth, [{ name: "file", content: gpx, filename: "ride.gpx" }]);
    expect(named.statusCode).toBe(201);
    expect(named.json().users).toBe(1);
    const unnamed = await upload(auth, [{ name: "file", content: gpx, filename: "" }]);
    expect(unnamed.statusCode).toBe(201);
    expect(unnamed.json().users).toBe(1);
  });

  it("a UTF-8 BOM at the start of a CSV gives the same result as without", async () => {
    const { auth } = account(t);
    const plain = await upload(auth, [{ name: "file", content: oneUser }]);
    const bom = await upload(auth, [{ name: "file", content: "\uFEFF" + oneUser }]);
    expect(bom.statusCode).toBe(201);
    const strip = (j: Record<string, unknown>) => ({ ...j, id: undefined });
    expect(strip(bom.json())).toEqual(strip(plain.json()));
  });

  it("a UTF-8 BOM at the start of a JSON export is read", async () => {
    const { auth } = account(t);
    const json = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fixture("sample-android-timeline-export.json")]);
    const r = await upload(auth, [{ name: "file", content: json, filename: "Timeline.json" }]);
    expect(r.statusCode).toBe(201);
  });

  it("keeps multi-byte user ids intact when they cross stream chunk boundaries", async () => {
    const { auth } = account(t);
    // About 1.5 MB, so the upload arrives in many chunks; every line carries 3- and 4-byte characters.
    const lines = fixture("sample-company-20-users.csv").toString("utf8").split("\n");
    const ids = new Set<string>();
    const out = [lines[0]];
    for (const l of lines.slice(1)) {
      if (!l) continue;
      const comma = l.indexOf(",");
      const id = `कर्मचारी-😀-${l.slice(0, comma)}`;
      ids.add(id);
      out.push(id + l.slice(comma));
    }
    const r = await upload(auth, [{ name: "file", content: Buffer.from(out.join("\n"), "utf8") }], "/v1/leak-tests?rows=1");
    expect(r.statusCode).toBe(201);
    expect(r.json().users).toBe(ids.size);
    const got = new Set((r.json().rows as { userId: string }[]).map((x) => x.userId));
    expect(got).toEqual(ids);
  });

  it("repeated query values (tz twice) are refused, not a 500", async () => {
    const { auth } = account(t);
    const r = await upload(auth, [{ name: "file", content: oneUser }], "/v1/leak-tests?tz=UTC&tz=Asia/Kolkata");
    expect(r.statusCode).toBe(400);
  });

  it("an empty tz value is refused", async () => {
    const { auth } = account(t);
    const r = await upload(auth, [{ name: "file", content: oneUser }], "/v1/leak-tests?tz=");
    expect(r.statusCode).toBe(400);
  });

  it("rows=0 or rows=true does not return per-user rows", async () => {
    const { auth } = account(t);
    for (const v of ["0", "true", ""]) {
      const r = await upload(auth, [{ name: "file", content: oneUser }], `/v1/leak-tests?rows=${v}`);
      expect(r.statusCode).toBe(201);
      expect(r.json().rows).toBeUndefined();
    }
  });

  it("a binary file is 422, not 500", async () => {
    const { auth } = account(t);
    const bin = Buffer.alloc(64 * 1024);
    for (let i = 0; i < bin.length; i++) bin[i] = (i * 7919) % 256;
    const r = await upload(auth, [{ name: "file", content: bin, filename: "x.bin" }]);
    expect(r.statusCode).toBe(422);
  });

  it("the last test of the monthly quota is allowed, the next is refused", async () => {
    const { account: a, auth } = account(t, "check");
    for (let i = 0; i < 19; i++) t.store.addLeakTest(newId("lt"), a.id, {}, t.clock.t);
    expect((await upload(auth, [{ name: "file", content: oneUser }])).statusCode).toBe(201);
    expect((await upload(auth, [{ name: "file", content: oneUser }])).statusCode).toBe(429);
  });

  it("a refused upload (422) does not use up quota", async () => {
    const { account: a, auth } = account(t, "check");
    await upload(auth, [{ name: "file", content: "hello,world\n1,2\n" }]);
    await upload(auth, [{ name: "file", content: "" }]);
    expect(t.store.testsThisMonth(a.id, t.clock.t)).toBe(0);
  });
});

describe("stored results: odd ids", () => {
  it("SQL-injection-looking ids find nothing and break nothing", async () => {
    const owner = account(t);
    const id = (await upload(owner.auth, [{ name: "file", content: oneUser }])).json().id as string;
    const evil = [
      "' OR '1'='1",
      `${id}' OR '1'='1`,
      `${id}' --`,
      "1; drop table leak_tests; --",
      '" OR ""="',
      "%",
      "_",
      "*",
      `${id}%00`,
      "lt_😀",
    ];
    for (const e of evil) {
      for (const suffix of ["", "/report"]) {
        const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${encodeURIComponent(e)}${suffix}`, headers: owner.auth });
        expect(r.statusCode, e + suffix).toBe(404);
      }
    }
    // The table is still there and the real id still works.
    expect((await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}`, headers: owner.auth })).statusCode).toBe(200);
  });

  it("a very long id is a 4xx (414), not 500", async () => {
    const { auth } = account(t);
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${"a".repeat(5000)}`, headers: auth });
    expect(r.statusCode).toBe(414);
    const r2 = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${"a".repeat(90)}`, headers: auth });
    expect(r2.statusCode).toBe(404);
  });

  it("another account's id stays hidden even with an injection-looking suffix", async () => {
    const owner = account(t);
    const other = account(t);
    const id = (await upload(owner.auth, [{ name: "file", content: oneUser }])).json().id as string;
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${encodeURIComponent(`${id}' OR account_id != '`)}`, headers: other.auth });
    expect(r.statusCode).toBe(404);
  });
});

describe("audit report escaping", () => {
  it("escapes HTML in the stored id", async () => {
    const owner = account(t);
    const real = (await upload(owner.auth, [{ name: "file", content: oneUser }])).json().id as string;
    const summary = t.store.leakTest(real, owner.account.id)!.summary;
    const evil = `lt_"><img src=x onerror=alert(1)>&'`;
    t.store.addLeakTest(evil, owner.account.id, summary, t.clock.t);
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${encodeURIComponent(evil)}/report`, headers: owner.auth });
    expect(r.statusCode).toBe(200);
    expect(r.body).not.toContain("<img");
    expect(r.body).not.toContain("onerror=alert(1)>");
    expect(r.body).toContain("lt_&quot;&gt;&lt;img src=x onerror=alert(1)&gt;&amp;&#39;");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("the JSON view of the same id returns it unchanged", async () => {
    const owner = account(t);
    const real = (await upload(owner.auth, [{ name: "file", content: oneUser }])).json().id as string;
    const summary = t.store.leakTest(real, owner.account.id)!.summary;
    const evil = `lt_<b>x</b>`;
    t.store.addLeakTest(evil, owner.account.id, summary, t.clock.t);
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${encodeURIComponent(evil)}`, headers: owner.auth });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toMatch(/application\/json/);
    expect(r.json().id).toBe(evil);
  });

  it("a compare-mode report lists all six attacks and no coordinates", async () => {
    const owner = account(t);
    const csv = fixture("sample-company-20-users.csv").toString("utf8");
    const id = (
      await upload(owner.auth, [
        { name: "file", content: csv },
        { name: "original", content: csv },
      ])
    ).json().id as string;
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}/report`, headers: owner.auth });
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatch(/Homes found by each attack/);
    expect((r.body.match(/<tr><td>/g) ?? []).length).toBe(2 + 6);
    expect(r.body).not.toMatch(/undefined|NaN/);
    expect(r.body).not.toMatch(/-?\d{1,3}\.\d{4,}/);
  });

  it("an expired account can't read its old reports", async () => {
    const owner = account(t, "check", 1);
    const id = (await upload(owner.auth, [{ name: "file", content: oneUser }])).json().id as string;
    t.clock.t += 2 * DAY;
    const r = await t.app.inject({ method: "GET", url: `/v1/leak-tests/${id}/report`, headers: owner.auth });
    t.clock.t -= 2 * DAY;
    expect(r.statusCode).toBe(402);
  });
});
