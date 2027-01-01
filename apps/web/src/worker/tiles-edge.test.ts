/**
 * Edge cases for the tiles Worker: conditional requests, HEAD, odd Range headers, odd paths,
 * and the headers on every kind of answer.
 *
 * The fake bucket below copies what R2 does, as seen by calling the real local R2 (wrangler
 * 4.177.0 / miniflare 5.20261217.1) through `wrangler dev`:
 * - onlyIf: If-Match (strong compare, "*"), If-None-Match (weak compare, "*", lists),
 *   If-Unmodified-Since, If-Modified-Since (ignored when If-None-Match is there). A failed
 *   condition returns the object without a body. If-Range is not read at all.
 * - ranges, local R2: start == size throws "(10039)" with no length and "Unspecified error (0)"
 *   with a length; start > size returns the whole file; any range on a 0-byte file throws,
 *   "(10039)" with no length and "(0)" with one.
 * - ranges, real R2 (as the Worker assumes): start >= size throws "(10039)"; an end past the
 *   file is cut at the end.
 */
import { describe, expect, it, vi } from "vitest";
import { SITE_HEADERS } from "../security";
import worker from "./index";
import { byteSpan, parseRange, serveTile, type ByteRange, type TileBucket } from "./tiles";

const UPLOADED = new Date("2026-12-31T00:00:00Z");
const etagOf = (k: string) => `"etag-${k}"`;

function tags(list: string): string[] {
  return list.split(",").map((t) => t.trim()).filter(Boolean);
}

/** Whether R2 would send the body for these conditions (RFC 9110 section 13.2.2 order). */
function passes(h: Headers | undefined, etag: string): boolean {
  if (!h) return true;
  const im = h.get("If-Match");
  if (im !== null) {
    if (im.trim() !== "*" && !tags(im).includes(etag)) return false;
  } else {
    const ius = h.get("If-Unmodified-Since");
    if (ius !== null && UPLOADED.getTime() > Date.parse(ius)) return false;
  }
  const inm = h.get("If-None-Match");
  if (inm !== null) {
    if (inm.trim() === "*" || tags(inm).some((t) => t.replace(/^W\//, "") === etag)) return false;
  } else {
    const ims = h.get("If-Modified-Since");
    if (ims !== null && UPLOADED.getTime() <= Date.parse(ims)) return false;
  }
  return true;
}

interface Opts {
  local?: boolean;
  /** Called with each body handed out, to watch it being cancelled. */
  onBody?: (cancel: ReturnType<typeof vi.fn>) => void;
}

function r2(files: Record<string, Uint8Array>, { local = false, onBody }: Opts = {}) {
  const calls: string[] = [];
  const ranges: (ByteRange | undefined)[] = [];
  const bucket: TileBucket = {
    async head(key) {
      calls.push(`head ${key}`);
      const data = files[key];
      return data ? { size: data.length, httpEtag: etagOf(key), uploaded: UPLOADED } : null;
    },
    async get(key, { range, onlyIf }) {
      calls.push(`get ${key}`);
      ranges.push(range);
      const data = files[key];
      if (!data) return null;
      const meta = { size: data.length, httpEtag: etagOf(key), uploaded: UPLOADED };
      if (!passes(onlyIf, meta.httpEtag)) return meta;
      let bytes = data;
      if (range) {
        const size = data.length;
        const start = "offset" in range ? range.offset : size - Math.min(range.suffix, size);
        const hasLength = "offset" in range && range.length !== undefined;
        if (size === 0 || start >= size) {
          if (local && start > size && size > 0) {
            bytes = data; // local R2 sends the whole file
          } else if (local && hasLength) {
            throw new Error("get: Unspecified error (0)");
          } else {
            throw new Error("get: The requested range is not satisfiable (10039)");
          }
        } else {
          const { offset, length } = byteSpan(range, size);
          bytes = data.subarray(offset, offset + length);
        }
      }
      const cancel = vi.fn();
      onBody?.(cancel);
      const copy = new Uint8Array(bytes);
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(copy);
          c.close();
        },
        cancel,
      });
      return { ...meta, body };
    },
  };
  return { bucket, calls, ranges };
}

const FILE = new Uint8Array(1000).map((_, i) => (i * 7) % 256);
const files = { "india.pmtiles": FILE, "empty.pmtiles": new Uint8Array(0) };
const req = (path: string, init: RequestInit = {}) => new Request(`https://whereleak.example${path}`, init);
const bytes = async (r: Response) => new Uint8Array(await r.arrayBuffer());
const E = etagOf("india.pmtiles");
const assets = () => ({ fetch: vi.fn(async () => new Response("page")) });

async function tile(path: string, headers: Record<string, string> = {}, opts: Opts & { method?: string } = {}) {
  const { bucket } = r2(files, opts);
  return (await serveTile(req(path, { method: opts.method ?? "GET", headers }), bucket))!;
}

describe("conditional GETs", () => {
  it("says 304 for a matching If-None-Match: exact, weak, '*', or in a list; with the ETag and no body", async () => {
    for (const inm of [E, `W/${E}`, "*", `"other", ${E}`]) {
      const r = await tile("/tiles/india.pmtiles", { "If-None-Match": inm, Range: "bytes=0-9" });
      expect(r.status, inm).toBe(304);
      expect(r.headers.get("ETag"), inm).toBe(E);
      expect(r.body, inm).toBeNull();
    }
  });

  it("sends the range for an If-None-Match that doesn't match", async () => {
    const r = await tile("/tiles/india.pmtiles", { "If-None-Match": '"other"', Range: "bytes=0-9" });
    expect(r.status).toBe(206);
    expect(await bytes(r)).toEqual(FILE.subarray(0, 10));
  });

  it("sends the range when If-Match matches or is '*', and 412 when it doesn't (including a weak tag)", async () => {
    for (const im of [E, "*"]) expect((await tile("/tiles/india.pmtiles", { "If-Match": im, Range: "bytes=0-9" })).status, im).toBe(206);
    for (const im of ['"other"', `W/${E}`]) {
      const r = await tile("/tiles/india.pmtiles", { "If-Match": im, Range: "bytes=0-9" });
      expect(r.status, im).toBe(412);
      expect(r.body, im).toBeNull();
    }
  });

  it("says 412 for If-Unmodified-Since before the upload, and sends the range for one after it", async () => {
    expect((await tile("/tiles/india.pmtiles", { "If-Unmodified-Since": "Thu, 01 Jan 1970 00:00:00 GMT", Range: "bytes=0-9" })).status).toBe(412);
    expect((await tile("/tiles/india.pmtiles", { "If-Unmodified-Since": "Fri, 01 Jan 2100 00:00:00 GMT", Range: "bytes=0-9" })).status).toBe(206);
  });

  it("sends the range for If-Modified-Since before the upload", async () => {
    expect((await tile("/tiles/india.pmtiles", { "If-Modified-Since": "Thu, 01 Jan 1970 00:00:00 GMT", Range: "bytes=0-9" })).status).toBe(206);
  });

  // tiles.ts:89 picks 304 or 412 from whether an If-None-Match header is present, not from which
  // condition failed. Same answer from the real local runtime (wrangler dev): 412 here.
  it("says 304, not 412, when only If-Modified-Since fails (the file hasn't changed since)", async () => {
    const r = await tile("/tiles/india.pmtiles", { "If-Modified-Since": "Fri, 01 Jan 2100 00:00:00 GMT", Range: "bytes=0-9" });
    expect(r.status).toBe(304);
  });

  // tiles.ts:89 again: If-Match failed, but an unrelated If-None-Match turns the answer into 304
  // ("your copy is current") when the client's copy is not the current file. wrangler dev: 304.
  it("says 412, not 304, when If-Match fails and If-None-Match (not matching) is also sent", async () => {
    const r = await tile("/tiles/india.pmtiles", { "If-Match": '"old"', "If-None-Match": '"old"', Range: "bytes=0-9" });
    expect(r.status).toBe(412);
  });

  it("sends the range when If-Range names the current ETag", async () => {
    const r = await tile("/tiles/india.pmtiles", { "If-Range": E, Range: "bytes=0-9" });
    expect(r.status).toBe(206);
  });

  // RFC 9110 section 13.1.5: a server that supports ranges MUST evaluate If-Range; when it doesn't
  // match, the whole current file is sent (200). tiles.ts never reads If-Range and R2's onlyIf
  // ignores it, so a client resuming/combining pieces of an older file gets a piece of the new one
  // stitched onto it. wrangler dev: 206 for If-Range "old".
  it("sends the whole file (200), not a piece, when If-Range names an old ETag or date", async () => {
    for (const ir of ['"old"', "Thu, 01 Jan 1970 00:00:00 GMT"]) {
      const r = await tile("/tiles/india.pmtiles", { "If-Range": ir, Range: "bytes=0-9" });
      expect(r.status, ir).toBe(200);
      expect(r.headers.get("Content-Length"), ir).toBe("1000");
    }
  });
});

describe("HEAD", () => {
  it("ignores Range (HTTP defines ranges for GET only) and answers 200 with the full size and no body", async () => {
    const r = await tile("/tiles/india.pmtiles", { Range: "bytes=0-9" }, { method: "HEAD" });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Length")).toBe("1000");
    expect(r.headers.get("Content-Range")).toBeNull();
    expect(r.body).toBeNull();
  });

  it("says 404 for a missing file, with the protective headers, without reading anything", async () => {
    const { bucket, calls } = r2(files);
    const r = (await serveTile(req("/tiles/world.pmtiles", { method: "HEAD" }), bucket))!;
    expect(r.status).toBe(404);
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(calls).toEqual(["head world.pmtiles"]);
  });

  it("answers HEAD on a 0-byte file with Content-Length 0", async () => {
    const r = await tile("/tiles/empty.pmtiles", {}, { method: "HEAD" });
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Length")).toBe("0");
  });

  // tiles.ts:69-73: HEAD uses bucket.head() and never looks at conditions. RFC 9110 section 13.1.2:
  // a matching If-None-Match on GET or HEAD MUST get 304; a failing If-Match MUST get 412
  // (section 13.1.1). wrangler dev: 200 for both. Low impact (the street map never sends HEAD).
  it("applies If-None-Match (304) and If-Match (412) to HEAD as to GET", async () => {
    expect((await tile("/tiles/india.pmtiles", { "If-None-Match": E }, { method: "HEAD" })).status).toBe(304);
    expect((await tile("/tiles/india.pmtiles", { "If-Match": '"other"' }, { method: "HEAD" })).status).toBe(412);
  });
});

describe("Range header forms", () => {
  it("reads a space after '=' and leading zeros", async () => {
    const spaced = await tile("/tiles/india.pmtiles", { Range: "bytes= 0-9" });
    expect(spaced.status).toBe(206);
    expect(spaced.headers.get("Content-Range")).toBe("bytes 0-9/1000");
    const zeros = await tile("/tiles/india.pmtiles", { Range: "bytes=007-009" });
    expect(zeros.headers.get("Content-Range")).toBe("bytes 7-9/1000");
    expect(await bytes(zeros)).toEqual(FILE.subarray(7, 10));
  });

  it("sends the whole file with 200 (allowed) for forms it doesn't read: spaces around '-', a space before '='", async () => {
    for (const range of ["bytes=0 - 9", "bytes =0-9", "bytes=0-9;x"]) {
      const r = await tile("/tiles/india.pmtiles", { Range: range });
      expect(r.status, range).toBe(200);
      expect(r.headers.get("Content-Length"), range).toBe("1000");
      expect(r.headers.get("Content-Range"), range).toBeNull();
    }
  });

  it("sends the whole file as 206 0-999 for a suffix larger than the file, and the last byte alone", async () => {
    const big = await tile("/tiles/india.pmtiles", { Range: "bytes=-5000" });
    expect(big.status).toBe(206);
    expect(big.headers.get("Content-Range")).toBe("bytes 0-999/1000");
    expect(big.headers.get("Content-Length")).toBe("1000");
    const last = await tile("/tiles/india.pmtiles", { Range: "bytes=999-999" });
    expect(last.headers.get("Content-Range")).toBe("bytes 999-999/1000");
    expect(await bytes(last)).toEqual(FILE.subarray(999));
  });

  for (const local of [false, true]) {
    const kind = local ? "local R2" : "real R2";
    it(`says 416 for 'bytes=-00' and for starts beyond Number.MAX_SAFE_INTEGER (${kind})`, async () => {
      for (const range of ["bytes=-00", "bytes=99999999999999999999-", "bytes=9007199254740993-9007199254740995", `bytes=${"9".repeat(400)}-`]) {
        const r = await tile("/tiles/india.pmtiles", { Range: range }, { local });
        expect(r.status, range).toBe(416);
        expect(r.headers.get("Content-Range"), range).toBe("bytes */1000");
      }
    });

    it(`says 416 with 'bytes */0' for an open or suffix range on a 0-byte file, and 200 for no range (${kind})`, async () => {
      for (const range of ["bytes=0-", "bytes=-10", "bytes=0-1,2-3"]) {
        const r = await tile("/tiles/empty.pmtiles", { Range: range }, { local });
        expect(r.status, range).toBe(416);
        expect(r.headers.get("Content-Range"), range).toBe("bytes */0");
      }
      const whole = await tile("/tiles/empty.pmtiles", {}, { local });
      expect(whole.status).toBe(200);
      expect(whole.headers.get("Content-Length")).toBe("0");
    });

    it(`cuts an end far past the file (beyond Number.MAX_SAFE_INTEGER) at the end (${kind})`, async () => {
      const r = await tile("/tiles/india.pmtiles", { Range: "bytes=0-99999999999999999999" }, { local });
      expect(r.status).toBe(206);
      expect(r.headers.get("Content-Range")).toBe("bytes 0-999/1000");
      expect(r.headers.get("Content-Length")).toBe("1000");
    });
  }

  // The live local run (wrangler dev) answered 500 "Something went wrong" for both requests:
  // local R2 throws "get: Unspecified error (0)" (a miniflare assertion) for a range that starts
  // exactly at the end and has an end, and for any bounded range on a 0-byte file. tiles.ts:58
  // only turns "(10039)" into a 416. Real R2 probably throws (10039) here, but that is not
  // verified, and the header comment says local R2 is handled.
  it("(local R2) says 416, not 500, for 'bytes=1000-1003' on a 1000-byte file and 'bytes=0-0' on a 0-byte file", async () => {
    const { bucket } = r2(files, { local: true });
    for (const [path, range] of [["/tiles/india.pmtiles", "bytes=1000-1003"], ["/tiles/empty.pmtiles", "bytes=0-0"]] as const) {
      const r = await worker.fetch(req(path, { headers: { Range: range } }), { TILES: bucket, ASSETS: assets() });
      expect(r.status, `${path} ${range}`).toBe(416);
    }
  });

  it("cancels local R2's whole-file stream when it answers 416 for a start past the end", async () => {
    const cancels: ReturnType<typeof vi.fn>[] = [];
    const r = await tile("/tiles/india.pmtiles", { Range: "bytes=5000-" }, { local: true, onBody: (c) => cancels.push(c) });
    expect(r.status).toBe(416);
    expect(r.headers.get("Content-Range")).toBe("bytes */1000");
    expect(cancels).toHaveLength(1);
    expect(cancels[0]).toHaveBeenCalledOnce();
  });

  // parseRange (tiles.ts:38-41) turns digits with Number(): 400 nines become Infinity, and
  // 20 digits lose precision. The Infinity/unsafe value goes to R2 as the length (in JSON,
  // Infinity becomes null). Local R2 tolerates it; real R2 is not verified. Low severity.
  it("gives R2 only safe whole numbers, whatever the size of the digits", async () => {
    const { bucket, ranges } = r2(files);
    for (const range of [`bytes=0-${"9".repeat(400)}`, `bytes=-${"9".repeat(400)}`, "bytes=0-99999999999999999999"]) {
      await serveTile(req("/tiles/india.pmtiles", { headers: { Range: range } }), bucket);
    }
    for (const r of ranges) {
      for (const v of Object.values(r ?? {})) expect(Number.isSafeInteger(v), JSON.stringify(r, (_, x) => (x === Infinity ? "Infinity" : x))).toBe(true);
    }
  });

  it("parseRange: leading zeros, a space after '=', several ranges even with junk, and no unit other than 'bytes='", () => {
    expect(parseRange("bytes=007-009")).toEqual({ offset: 7, length: 3 });
    expect(parseRange("bytes= 5-")).toEqual({ offset: 5 });
    expect(parseRange("bytes=0-1,abc")).toBe("several");
    expect(parseRange("bytes=-00")).toEqual({ suffix: 0 });
    expect(parseRange("bytes=0-0")).toEqual({ offset: 0, length: 1 });
    for (const bad of ["bytes=1-2-3", "bytes=--1", "bytes=+1-2", "bytes=1e3-", "bytes=0x10-", "bytes=١-٢"]) expect(parseRange(bad), bad).toBeNull();
  });
});

describe("tile paths", () => {
  it("serves the file with a query string or fragment on the address (the path is what counts)", async () => {
    for (const p of ["/tiles/india.pmtiles?x=1", "/tiles/india.pmtiles?v=2&tiles/../x", "/tiles/india.pmtiles#f"]) {
      const r = await tile(p, { Range: "bytes=0-9" });
      expect(r.status, p).toBe(206);
    }
  });

  it("says 404, without touching the bucket, for a trailing slash, double slashes, escapes, unicode and other junk", async () => {
    const { bucket, calls } = r2(files);
    for (const p of [
      "/tiles/india.pmtiles/",
      "/tiles//india.pmtiles",
      "/tiles/indi%61.pmtiles",
      "/tiles/%C4%B1ndia.pmtiles",
      "/tiles/ındia.pmtiles",
      "/tiles/india.pmtiles%00",
      "/tiles/india.pmtiles;x",
      "/tiles/india.pmtiles%20",
      "/tiles/india .pmtiles",
      "/tiles/-india.pmtiles",
      "/tiles/_india.pmtiles",
      "/tiles/.pmtiles",
    ]) {
      const r = (await serveTile(req(p, { headers: { Range: "bytes=0-9" } }), bucket))!;
      expect(r.status, p).toBe(404);
      expect(r.headers.get("Content-Type"), p).toBe("text/plain; charset=utf-8");
    }
    expect(calls).toEqual([]);
  });

  it("normalises dot segments and backslashes like the URL parser, so they reach the same file and nothing else", async () => {
    const { bucket, calls } = r2(files);
    for (const p of ["/tiles/./india.pmtiles", "/tiles/%2e/india.pmtiles", "/x/../tiles/india.pmtiles", "/tiles\\india.pmtiles"]) {
      const r = (await serveTile(req(p, { headers: { Range: "bytes=0-9" } }), bucket))!;
      expect(r.status, p).toBe(206);
    }
    expect(new Set(calls)).toEqual(new Set(["get india.pmtiles"]));
  });

  it("looks up a name with its case kept (R2 keys are case-sensitive), so INDIA.PMTILES is a 404", async () => {
    const { bucket, calls } = r2(files);
    const r = (await serveTile(req("/tiles/INDIA.PMTILES"), bucket))!;
    expect(r.status).toBe(404);
    expect(calls).toEqual(["get INDIA.PMTILES"]);
  });

  it("looks up a name with a 100-character stem (the longest allowed) and refuses 101", async () => {
    const { bucket, calls } = r2(files);
    const ok = `${"a".repeat(100)}.pmtiles`;
    expect((await serveTile(req(`/tiles/${ok}`), bucket))!.status).toBe(404);
    expect(calls).toEqual([`get ${ok}`]);
    calls.length = 0;
    expect((await serveTile(req(`/tiles/a${ok}`), bucket))!.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("leaves '//tiles/...', '/TILES/...', '/tiles' and dot segments that climb out of /tiles/ to the static site", async () => {
    const { bucket } = r2(files);
    for (const p of ["//tiles/india.pmtiles", "/TILES/india.pmtiles", "/tiles", "/tiles%2Findia.pmtiles", "/tiles/%2e%2e/india.pmtiles", "/tiles/../../etc"]) expect(await serveTile(req(p), bucket), p).toBeNull();
  });

  it("refuses other methods before looking at the name (405 even for a bad name), with Allow", async () => {
    const r = await tile("/tiles/a/b.txt", {}, { method: "PUT" });
    expect(r.status).toBe(405);
    expect(r.headers.get("Allow")).toBe("GET, HEAD");
  });
});

/** The headers every answer from this site carries (security.ts SITE_HEADERS plus the Worker's CSP). */
const PROTECTIVE = { ...SITE_HEADERS, "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" };

function expectProtected(r: Response, what: string) {
  for (const [k, v] of Object.entries(PROTECTIVE)) expect(r.headers.get(k), `${what}: ${k}`).toBe(v);
  for (const k of ["Access-Control-Allow-Origin", "Access-Control-Allow-Methods", "Access-Control-Allow-Headers", "Access-Control-Expose-Headers", "Access-Control-Allow-Credentials"]) {
    expect(r.headers.get(k), `${what}: ${k}`).toBeNull();
  }
}

describe("headers on every answer", () => {
  const origin = { Origin: "https://evil.example" };
  const cases: [string, string, Record<string, string>, Opts & { method?: string }][] = [
    ["206", "/tiles/india.pmtiles", { ...origin, Range: "bytes=0-9" }, {}],
    ["200", "/tiles/india.pmtiles", origin, {}],
    ["304", "/tiles/india.pmtiles", { ...origin, "If-None-Match": E }, {}],
    ["412", "/tiles/india.pmtiles", { ...origin, "If-Match": '"x"' }, {}],
    ["404", "/tiles/nope.pmtiles", origin, {}],
    ["404 bad name", "/tiles/a/b.pmtiles", origin, {}],
    ["405", "/tiles/india.pmtiles", origin, { method: "POST" }],
    ["405 preflight", "/tiles/india.pmtiles", { ...origin, "Access-Control-Request-Method": "GET" }, { method: "OPTIONS" }],
    ["416 real", "/tiles/india.pmtiles", { ...origin, Range: "bytes=1000-" }, {}],
    ["416 local", "/tiles/india.pmtiles", { ...origin, Range: "bytes=5000-" }, { local: true }],
    ["416 several", "/tiles/india.pmtiles", { ...origin, Range: "bytes=0-1,4-5" }, {}],
    ["HEAD 200", "/tiles/india.pmtiles", origin, { method: "HEAD" }],
    ["HEAD 404", "/tiles/nope.pmtiles", origin, { method: "HEAD" }],
  ];
  for (const [what, path, headers, opts] of cases) {
    it(`${what}: nosniff, CORP same-origin, HSTS, the Worker's CSP, and no CORS headers even for a cross-origin request`, async () => {
      const r = await tile(path, headers, opts);
      expect(r.status).toBe(Number(what.match(/\d{3}/)![0]));
      expectProtected(r, what);
    });
  }

  it("never lets a piece or a not-found be stored as anything but bytes: 404/405/416 are no-store", async () => {
    for (const [path, headers, opts] of [
      ["/tiles/nope.pmtiles", {}, {}],
      ["/tiles/india.pmtiles", {}, { method: "POST" }],
      ["/tiles/india.pmtiles", { Range: "bytes=1000-" }, {}],
    ] as const) {
      expect((await tile(path, headers, opts)).headers.get("Cache-Control"), path).toBe("no-store");
    }
  });

  // index.ts:18 builds its own headers: only Content-Type, Cache-Control and nosniff. Worker
  // responses don't get _headers (that file applies to static assets only), so a 500 goes out
  // without HSTS, CSP, CORP, X-Frame-Options, Referrer-Policy... Seen live: wrangler dev's 500
  // had no Strict-Transport-Security, and check-headers.mjs reported "cross-origin-resource-policy
  // isn't same-origin" for it.
  it("the Worker's 500 carries the same protective headers as its other answers", async () => {
    const broken: TileBucket = {
      get: async () => {
        throw new Error("boom");
      },
      head: async () => null,
    };
    const r = await worker.fetch(req("/tiles/india.pmtiles", { headers: { Range: "bytes=0-9" } }), { TILES: broken, ASSETS: assets() });
    expect(r.status).toBe(500);
    expectProtected(r, "500");
  });
});

describe("the Worker entry", () => {
  it("sends every non-/tiles/ path to the static site untouched, including '//tiles/' and '/tiles'", async () => {
    const { bucket, calls } = r2(files);
    for (const p of ["/", "/tiles", "//tiles/india.pmtiles", "/TILES/india.pmtiles", "/tilesx", "/assets/tiles/x.pmtiles"]) {
      const a = assets();
      const request = req(p);
      const r = await worker.fetch(request, { TILES: bucket, ASSETS: a });
      expect(await r.text(), p).toBe("page");
      expect(a.fetch, p).toHaveBeenCalledWith(request);
    }
    expect(calls).toEqual([]);
  });

  it("answers a plain 500 with no details when the static site itself fails, and logs nothing", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { bucket } = r2(files);
    const r = await worker.fetch(req("/"), {
      TILES: bucket,
      ASSETS: {
        fetch: async () => {
          throw new Error("assets internal /secret/path");
        },
      },
    });
    expect(r.status).toBe(500);
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(await r.text()).toBe("Something went wrong\n");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("turns a head() failure during a 416 into a plain 500", async () => {
    const bucket: TileBucket = {
      get: async () => {
        throw new Error("get: The requested range is not satisfiable (10039)");
      },
      head: async () => {
        throw new Error("head down");
      },
    };
    const r = await worker.fetch(req("/tiles/india.pmtiles", { headers: { Range: "bytes=5000-" } }), { TILES: bucket, ASSETS: assets() });
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("head down");
  });
});
