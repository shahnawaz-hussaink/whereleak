/**
 * The only code this site runs on Cloudflare: it reads street-map files from a
 * private R2 bucket, by byte range, for GET and HEAD on /tiles/<name>.pmtiles.
 * Nothing else reaches it (wrangler.jsonc routes only /tiles/* here), it
 * accepts no uploads, and it logs nothing.
 *
 * Conditional requests (If-Match, If-None-Match, the date forms and If-Range)
 * are decided here, by HTTP's rules, rather than by R2: R2 can't say which
 * condition failed, and it ignores If-Range.
 *
 * The bucket is described by the small interfaces below (the parts of R2 used
 * here), so the handler runs in tests with a fake bucket.
 */
import { SITE_HEADERS } from "../security";

/** A byte range as R2 takes it: from an offset (for a length, or to the end), or the last N bytes. */
export type ByteRange = { offset: number; length?: number } | { suffix: number };

/** What R2 returns for a stored object. */
export interface TileObject {
  size: number;
  httpEtag: string;
  /** When the file was stored; R2 always gives it. */
  uploaded?: Date;
  body?: ReadableStream | null;
}

export interface TileBucket {
  get(key: string, options: { range?: ByteRange; onlyIf?: Headers }): Promise<TileObject | null>;
  head(key: string): Promise<TileObject | null>;
}

/**
 * Read a Range header into one byte range. Null when there is none, or it isn't a
 * single well-formed bytes range (the whole file is sent then, as HTTP allows);
 * "several" for more than one range, which map files never need. Numbers too big
 * to hold exactly are treated as "beyond any file".
 */
export function parseRange(header: string | null): ByteRange | "several" | null {
  if (!header) return null;
  const m = /^bytes=\s*(\d*)-(\d*)\s*$/i.exec(header);
  if (!m) return /^bytes=.*,/i.test(header) ? "several" : null;
  const [, a, b] = m;
  if (a === "" && b === "") return null;
  const big = (digits: string) => {
    const n = Number(digits);
    return Number.isSafeInteger(n) ? n : Number.MAX_SAFE_INTEGER;
  };
  if (a === "") return { suffix: big(b!) };
  const start = big(a!);
  if (b === "") return { offset: start };
  const end = Number(b);
  if (!Number.isSafeInteger(end)) return { offset: start };
  if (end < start) return null;
  return { offset: start, length: end - start + 1 };
}

/** Where a range starts and how long it is in a file of `size` bytes, never past the end. */
export function byteSpan(range: ByteRange, size: number): { offset: number; length: number } {
  if ("suffix" in range) {
    const length = Math.min(range.suffix, size);
    return { offset: size - length, length };
  }
  const length = Math.min(range.length ?? size - range.offset, size - range.offset);
  return { offset: range.offset, length };
}

/** A range that can't be met in a file of `size` bytes: starting at or past the end, or empty. */
const unsatisfiable = (range: ByteRange, size: number) => ("offset" in range ? range.offset >= size : range.suffix === 0 || size === 0);

const tagList = (value: string) => value.split(",").map((t) => t.trim()).filter(Boolean);
const httpDate = (value: string | null) => (value === null ? NaN : Date.parse(value));
/** HTTP dates have whole seconds. */
const seconds = (d: Date | undefined) => (d ? Math.floor(d.getTime() / 1000) * 1000 : NaN);

/** HTTP's order for preconditions (RFC 9110, 13.2.2): "ok" to go on, or the status to answer with. */
export function preconditions(h: Headers, etag: string, uploaded: Date | undefined): "ok" | 304 | 412 {
  const changed = seconds(uploaded);
  const ifMatch = h.get("If-Match");
  if (ifMatch !== null) {
    // Strong comparison: a weak tag never matches.
    if (ifMatch.trim() !== "*" && !tagList(ifMatch).includes(etag)) return 412;
  } else {
    const since = httpDate(h.get("If-Unmodified-Since"));
    if (!Number.isNaN(since) && !Number.isNaN(changed) && changed > since) return 412;
  }
  const ifNoneMatch = h.get("If-None-Match");
  if (ifNoneMatch !== null) {
    // Weak comparison: W/"x" matches "x".
    if (ifNoneMatch.trim() === "*" || tagList(ifNoneMatch).some((t) => t.replace(/^W\//, "") === etag)) return 304;
  } else {
    const since = httpDate(h.get("If-Modified-Since"));
    if (!Number.isNaN(since) && !Number.isNaN(changed) && changed <= since) return 304;
  }
  return "ok";
}

/** If-Range: send only the piece if the file is still the one the browser has; otherwise the whole file. */
function rangeStillValid(h: Headers, etag: string, uploaded: Date | undefined): boolean {
  const ifRange = h.get("If-Range");
  if (ifRange === null) return true;
  const v = ifRange.trim();
  if (v.startsWith('"') || v.startsWith("W/")) return v === etag;
  const date = httpDate(v);
  return !Number.isNaN(date) && seconds(uploaded) === date;
}

/** A map file's name: letters, digits, dot, dash, underscore; no folders, no escapes. */
const NAME = /^\/tiles\/([a-z0-9][a-z0-9._-]{0,99}\.pmtiles)$/i;

/** Browsers may keep a piece for a day; a changed file gets a new ETag, which PMTiles checks. */
const CACHE = "public, max-age=86400";

function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({ ...SITE_HEADERS, "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'", ...extra });
}

const plain = (status: number, text: string, extra: Record<string, string> = {}) =>
  new Response(text, { status, headers: headers({ "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra }) });

/** The Worker's answer when something unexpected fails: no details, the usual protections. */
export const failure = () => plain(500, "Something went wrong\n");

const cancel = async (obj: TileObject) => {
  await obj.body?.cancel();
};

export async function serveTile(request: Request, bucket: TileBucket): Promise<Response | null> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/tiles/")) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "Method not allowed\n", { Allow: "GET, HEAD" });
  const name = NAME.exec(url.pathname)?.[1];
  if (!name) return plain(404, "Not found\n");

  const h = request.headers;
  const common = { "Content-Type": "application/octet-stream", "Cache-Control": CACHE, "Accept-Ranges": "bytes" };
  const verdictResponse = (verdict: 304 | 412, etag: string) =>
    verdict === 304
      ? new Response(null, { status: 304, headers: headers({ ...common, ETag: etag }) })
      : new Response(null, { status: 412, headers: headers({ ETag: etag, "Cache-Control": "no-store" }) });

  if (request.method === "HEAD") {
    const obj = await bucket.head(name);
    if (!obj) return plain(404, "Not found\n");
    const verdict = preconditions(h, obj.httpEtag, obj.uploaded);
    if (verdict !== "ok") return verdictResponse(verdict, obj.httpEtag);
    return new Response(null, { status: 200, headers: headers({ ...common, ETag: obj.httpEtag, "Content-Length": String(obj.size) }) });
  }

  const asked = parseRange(h.get("Range"));
  if (asked === "several") return badRange(bucket, name);

  let obj: TileObject | null;
  try {
    obj = await bucket.get(name, { range: asked ?? undefined });
  } catch (e) {
    // R2 refuses some impossible ranges (real R2 with "(10039)", local R2 sometimes with "(0)").
    // Check the size: past the end is a 416; anything else is a real failure.
    // (A missing file comes back as null, not an error, so an error with no file behind it is a real failure.)
    if (!asked) throw e;
    const meta = await bucket.head(name);
    if (meta && unsatisfiable(asked, meta.size)) return plain(416, "Range not satisfiable\n", { "Content-Range": `bytes */${meta.size}` });
    throw e;
  }
  if (!obj) return plain(404, "Not found\n");

  const verdict = preconditions(h, obj.httpEtag, obj.uploaded);
  if (verdict !== "ok") {
    await cancel(obj);
    return verdictResponse(verdict, obj.httpEtag);
  }

  let range = asked;
  if (range && !rangeStillValid(h, obj.httpEtag, obj.uploaded)) {
    // The browser's copy is of an older file: send the whole current one.
    await cancel(obj);
    range = null;
    obj = await bucket.get(name, {});
    if (!obj) return plain(404, "Not found\n");
  }

  if (!range) {
    return new Response(obj.body ?? null, { status: 200, headers: headers({ ...common, ETag: obj.httpEtag, "Content-Length": String(obj.size) }) });
  }
  // Local R2 returns the whole file instead of refusing; either way, an impossible range is a 416.
  if (unsatisfiable(range, obj.size)) {
    await cancel(obj);
    return plain(416, "Range not satisfiable\n", { "Content-Range": `bytes */${obj.size}` });
  }
  const { offset, length } = byteSpan(range, obj.size);
  return new Response(obj.body ?? null, {
    status: 206,
    headers: headers({ ...common, ETag: obj.httpEtag, "Content-Length": String(length), "Content-Range": `bytes ${offset}-${offset + length - 1}/${obj.size}` }),
  });
}

async function badRange(bucket: TileBucket, name: string): Promise<Response> {
  const obj = await bucket.head(name);
  if (!obj) return plain(404, "Not found\n");
  return plain(416, "Range not satisfiable\n", { "Content-Range": `bytes */${obj.size}` });
}
