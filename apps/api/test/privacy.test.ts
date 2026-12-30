/**
 * The business API's privacy rules, checked: process uploads in memory,
 * store results only, delete uploads straight away, never log coordinates.
 * Files with known coordinates, user ids and names are sent; then the logs,
 * every stored row, and any new temp file are searched for them.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { account, fixture, makeApp, multipart, returnQuery } from "./helpers";

const csv = fixture("sample-company-20-users.csv").toString("utf8");
const gpx = fixture("sample-track.gpx").toString("utf8");
const FILE_NAME = "acme-riders-2027-secret.csv";

/** Distinctive things from the uploads: coordinates (as written and as E7), user ids, the file name. */
function secrets(): string[] {
  const coords = [...new Set([...csv.matchAll(/-?\d{1,3}\.\d{4,}/g)].map((m) => m[0]))].slice(0, 300);
  const userIds = [...new Set(csv.split("\n").slice(1, 2000).map((l) => l.split(",")[0]!).filter(Boolean))];
  const e7 = coords.map((c) => String(Math.round(Number(c) * 1e7)));
  const short = coords.map((c) => Number(c).toFixed(4));
  return [...coords, ...e7, ...short, ...userIds, FILE_NAME, "secret.csv"];
}

const tmpFiles = () => new Set(readdirSync(tmpdir()));

describe("business API privacy", () => {
  it("keeps coordinates, user ids and file names out of logs, storage and temp files", async () => {
    const t = await makeApp();
    const { key, auth } = account(t);
    const before = tmpFiles();

    // Successful runs in both modes, a rejected file, an oversize-free bad request and a bad tz.
    for (const parts of [
      [{ name: "file", content: csv, filename: FILE_NAME }],
      [
        { name: "file", content: csv, filename: FILE_NAME },
        { name: "original", content: csv, filename: "original-" + FILE_NAME },
      ],
      [{ name: "file", content: gpx, filename: "ride-" + FILE_NAME }],
      [{ name: "file", content: csv.slice(0, 5000) + "\nnot,a,row,at,all", filename: FILE_NAME }],
      [{ name: "file", content: "lat,lng\n12.3456789,77.6543210\n", filename: FILE_NAME }],
    ]) {
      const b = await multipart(parts);
      await t.app.inject({ method: "POST", url: "/v1/leak-tests?rows=1&tz=Asia/Kolkata", headers: { ...auth, ...b.headers }, payload: b.payload });
    }
    const b = await multipart([{ name: "file", content: csv, filename: FILE_NAME }]);
    await t.app.inject({ method: "POST", url: "/v1/leak-tests?tz=Not/AZone", headers: { ...auth, ...b.headers }, payload: b.payload });
    await t.app.inject({ method: "GET", url: `/v1/nothing-here?lat=12.9716123&file=${FILE_NAME}` });
    await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery("plink_x", "ref_x") });

    const logs = t.logs();
    const stored = t.store.dump();
    expect(logs.length).toBeGreaterThan(0);
    expect(stored).toContain("lt_");

    const all = [...secrets(), "12.3456789", "77.6543210", "12.9716123", key];
    for (const s of all) {
      expect(logs.includes(s), `log contains ${s}`).toBe(false);
      expect(stored.includes(s), `storage contains ${s}`).toBe(false);
    }
    // No coordinate-looking number at all, anywhere stored or logged.
    expect(stored).not.toMatch(/-?\d{1,3}\.\d{4,}/);
    expect(logs).not.toMatch(/-?\d{1,3}\.\d{4,}/);
    // Logs carry route templates, not the URLs that were asked for.
    expect(logs).not.toMatch(/nothing-here|tz=|rows=1/);

    // Nothing from the uploads was written to the temp folder.
    for (const name of tmpFiles()) {
      if (before.has(name)) continue;
      const path = join(tmpdir(), name);
      if (!statSync(path).isFile()) continue;
      const text = readFileSync(path, "utf8");
      for (const s of secrets().slice(0, 50)) expect(text.includes(s), `${name} contains upload data`).toBe(false);
    }
    await t.app.close();
  });

  it("stores only a hash of each API key", async () => {
    const t = await makeApp();
    const { key } = account(t);
    expect(t.store.dump()).not.toContain(key);
    expect(t.store.dump()).not.toContain(key.slice(3));
    await t.app.close();
  });
});
