import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import { byteSpan, parseRange, serveTile, type TileBucket } from "./tiles";

/**
 * A stand-in for R2: reads the byte range asked for and honours If-None-Match. Past the end, real
 * R2 throws (10039); local R2 (wrangler dev) returns the whole file instead. `local` picks which.
 */
function fakeBucket(files: Record<string, Uint8Array>, local = false) {
  const calls: string[] = [];
  const etag = (k: string) => `"etag-${k}"`;
  const bucket: TileBucket = {
    async head(key) {
      calls.push(`head ${key}`);
      const data = files[key];
      return data ? { size: data.length, httpEtag: etag(key) } : null;
    },
    async get(key, { range, onlyIf }) {
      calls.push(`get ${key}`);
      const data = files[key];
      if (!data) return null;
      const meta = { size: data.length, httpEtag: etag(key) };
      if (onlyIf?.get("If-None-Match") === etag(key)) return meta;
      let bytes = data;
      if (range) {
        const past = "offset" in range && range.offset >= data.length;
        if (past && !local) throw new Error("get: The requested range is not satisfiable (10039)");
        if (!past) {
          const { offset, length } = byteSpan(range, data.length);
          bytes = data.subarray(offset, offset + length);
        }
      }
      return { ...meta, body: new Blob([new Uint8Array(bytes)]).stream() };
    },
  };
  return { bucket, calls };
}

const FILE = new Uint8Array(1000).map((_, i) => i % 251);
const { bucket, calls } = fakeBucket({ "india.pmtiles": FILE });
const req = (path: string, init: RequestInit = {}) => new Request(`https://whereleak.example${path}`, init);
const bytes = async (r: Response) => new Uint8Array(await r.arrayBuffer());

afterEach(() => {
  calls.length = 0;
});

describe("serveTile", () => {
  it("leaves every other path to the static site", async () => {
    for (const p of ["/", "/business/", "/tiles", "/assets/x.js", "/tilesx/india.pmtiles"]) expect(await serveTile(req(p), bucket), p).toBeNull();
  });

  it("answers a byte range with 206 and exactly those bytes", async () => {
    const r = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=0-126" } }), bucket))!;
    expect(r.status).toBe(206);
    expect(r.headers.get("Content-Range")).toBe("bytes 0-126/1000");
    expect(r.headers.get("Content-Length")).toBe("127");
    expect(r.headers.get("Accept-Ranges")).toBe("bytes");
    expect(r.headers.get("ETag")).toBe('"etag-india.pmtiles"');
    expect(await bytes(r)).toEqual(FILE.subarray(0, 127));
  });

  it("handles an open-ended range, a suffix range, and an end past the file", async () => {
    const open = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=990-" } }), bucket))!;
    expect(open.headers.get("Content-Range")).toBe("bytes 990-999/1000");
    expect(await bytes(open)).toEqual(FILE.subarray(990));
    const suffix = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=-10" } }), bucket))!;
    expect(suffix.headers.get("Content-Range")).toBe("bytes 990-999/1000");
    const past = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=995-5000" } }), bucket))!;
    expect(past.status).toBe(206);
    expect(past.headers.get("Content-Range")).toBe("bytes 995-999/1000");
    expect(past.headers.get("Content-Length")).toBe("5");
  });

  it("sends the whole file with 200 when no range is asked for", async () => {
    const r = (await serveTile(req("/tiles/india.pmtiles"), bucket))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Length")).toBe("1000");
    expect(await bytes(r)).toEqual(FILE);
  });

  for (const [kind, b] of [["real R2", bucket], ["local R2", fakeBucket({ "india.pmtiles": FILE }, true).bucket]] as const) {
    it(`says 416 for a range past the end, several ranges, or an empty suffix, with the file's size (${kind})`, async () => {
      for (const range of ["bytes=1000-1001", "bytes=1000-", "bytes=999999999-", "bytes=0-1,5-6", "bytes=-0"]) {
        const r = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: range } }), b))!;
        expect(r.status, range).toBe(416);
        expect(r.headers.get("Content-Range"), range).toBe("bytes */1000");
      }
    });
  }

  it("sends the whole file for a Range header it can't read, as HTTP allows", async () => {
    for (const range of ["bytes=5-2", "items=0-9", "bytes=-", "bytes=abc"]) {
      const r = (await serveTile(req("/tiles/india.pmtiles", { headers: { Range: range } }), bucket))!;
      expect(r.status, range).toBe(200);
      expect(r.headers.get("Content-Length"), range).toBe("1000");
    }
  });

  it("answers HEAD with the size and no body, without reading the file", async () => {
    const r = (await serveTile(req("/tiles/india.pmtiles", { method: "HEAD" }), bucket))!;
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Length")).toBe("1000");
    expect(r.body).toBeNull();
    expect(calls).toEqual(["head india.pmtiles"]);
  });

  it("says 304 when the browser's copy is current", async () => {
    const r = (await serveTile(req("/tiles/india.pmtiles", { headers: { "If-None-Match": '"etag-india.pmtiles"', Range: "bytes=0-9" } }), bucket))!;
    expect(r.status).toBe(304);
    expect(r.body).toBeNull();
  });

  it("refuses anything but GET and HEAD, so nothing can be uploaded", async () => {
    for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"]) {
      const r = (await serveTile(req("/tiles/india.pmtiles", { method }), bucket))!;
      expect(r.status, method).toBe(405);
      expect(r.headers.get("Allow")).toBe("GET, HEAD");
    }
    expect(calls).toEqual([]);
  });

  it("finds only plain .pmtiles names: no folders, escapes, hidden or other files", async () => {
    for (const p of [
      "/tiles/",
      "/tiles/sub/india.pmtiles",
      "/tiles/%2e%2e%2fsecret.pmtiles",
      "/tiles/india%2Epmtiles",
      "/tiles/.hidden.pmtiles",
      "/tiles/india.txt",
      "/tiles/india.pmtiles.bak",
      `/tiles/${"a".repeat(101)}.pmtiles`,
    ]) {
      const r = (await serveTile(req(p), bucket))!;
      expect(r.status, p).toBe(404);
    }
    expect(calls).toEqual([]);
  });

  it("says 404 for a file that isn't in the bucket", async () => {
    const r = (await serveTile(req("/tiles/world.pmtiles", { headers: { Range: "bytes=0-9" } }), bucket))!;
    expect(r.status).toBe(404);
  });

  it("sends the site's security headers on every answer, and no CORS opening", async () => {
    const answers = await Promise.all([
      serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=0-9" } }), bucket),
      serveTile(req("/tiles/india.pmtiles", { method: "HEAD" }), bucket),
      serveTile(req("/tiles/nope.pmtiles"), bucket),
      serveTile(req("/tiles/india.pmtiles", { method: "POST" }), bucket),
      serveTile(req("/tiles/india.pmtiles", { headers: { Range: "bytes=5000-" } }), bucket),
    ]);
    for (const r of answers) {
      expect(r!.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(r!.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
      expect(r!.headers.get("Strict-Transport-Security")).toMatch(/^max-age=\d{8}$/);
      expect(r!.headers.get("Content-Security-Policy")).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(r!.headers.get("Access-Control-Allow-Origin")).toBeNull();
    }
  });
});

describe("parseRange", () => {
  it("reads one bytes range, and nothing else", () => {
    expect(parseRange(null)).toBeNull();
    expect(parseRange("bytes=0-126")).toEqual({ offset: 0, length: 127 });
    expect(parseRange("bytes=100-")).toEqual({ offset: 100 });
    expect(parseRange("bytes=-16384")).toEqual({ suffix: 16384 });
    expect(parseRange("bytes=0-0,5-6")).toBe("several");
    for (const bad of ["bytes=5-2", "bytes=-", "items=0-9", "bytes=a-b", "0-9", ""]) expect(parseRange(bad), bad).toBeNull();
  });
});

describe("byteSpan", () => {
  it("turns R2's three range shapes into a start and a length, never past the end", () => {
    expect(byteSpan({ offset: 10, length: 5 }, 100)).toEqual({ offset: 10, length: 5 });
    expect(byteSpan({ offset: 90 }, 100)).toEqual({ offset: 90, length: 10 });
    expect(byteSpan({ suffix: 30 }, 100)).toEqual({ offset: 70, length: 30 });
    expect(byteSpan({ suffix: 300 }, 100)).toEqual({ offset: 0, length: 100 });
    expect(byteSpan({ offset: 95, length: 50 }, 100)).toEqual({ offset: 95, length: 5 });
  });
});

describe("the Worker", () => {
  const assets = { fetch: vi.fn(async () => new Response("page")) };

  it("passes anything outside /tiles/ back to the static site", async () => {
    const r = await worker.fetch(req("/business/"), { TILES: bucket, ASSETS: assets });
    expect(await r.text()).toBe("page");
    expect(assets.fetch).toHaveBeenCalledOnce();
  });

  it("hides the details of a bucket failure and logs nothing", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const broken: TileBucket = {
      get: async () => {
        throw new Error("secret internal detail");
      },
      head: async () => null,
    };
    const r = await worker.fetch(req("/tiles/india.pmtiles", { headers: { Range: "bytes=0-9" } }), { TILES: broken, ASSETS: assets });
    expect(r.status).toBe(500);
    expect(await r.text()).not.toContain("secret");
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    for (const s of spies) s.mockRestore();
  });
});
