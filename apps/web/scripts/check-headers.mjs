#!/usr/bin/env node
/**
 * Check the security headers a deployed copy of the site really sends.
 *   node apps/web/scripts/check-headers.mjs https://whereleak.example.workers.dev [/tiles/india.pmtiles]
 * Run by CI straight after each deploy, and usable against `wrangler dev`.
 * With a map path, also checks the map file is served by range, safely.
 * Exits 1 and lists every problem found.
 */
const [base, tiles] = process.argv.slice(2);
const origin = URL.canParse(base ?? "") && /^https?:\/\/[^/]/.test(base) ? new URL(base).origin : null;
if (!origin || (tiles !== undefined && !/^\/tiles\/[a-z0-9][a-z0-9._-]*\.pmtiles$/i.test(tiles))) {
  console.error("Usage: check-headers.mjs <site address, e.g. https://whereleak.example.workers.dev> [map path, e.g. /tiles/india.pmtiles]");
  process.exit(2);
}
const https = origin.startsWith("https:");
const problems = [];
const fail = (where, what) => problems.push(`${where}: ${what}`);

const EXACT = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};
const DENIED = ["camera", "geolocation", "microphone", "payment", "usb", "browsing-topics"];

async function get(path) {
  const res = await fetch(new URL(path, origin), { redirect: "manual", headers: { "user-agent": "whereleak-header-check" } });
  return { res, body: await res.text() };
}

/** The connect-src a page may use: nothing, this site, or one https tile host. */
function connectOk(policy) {
  const m = /(?:^|;\s*)connect-src ([^;]*)/.exec(policy);
  if (!m) return false;
  const v = m[1].trim();
  return v === "'none'" || v === "'self'" || /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/.test(v);
}

function checkSecurity(where, res, body) {
  for (const [name, want] of Object.entries(EXACT)) {
    const got = res.headers.get(name);
    if (got !== want) fail(where, `${name} is ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }
  const perms = res.headers.get("permissions-policy") ?? "";
  for (const f of DENIED) if (!perms.includes(`${f}=()`)) fail(where, `permissions-policy doesn't deny ${f}`);
  if (https && !/max-age=\d{7,}/.test(res.headers.get("strict-transport-security") ?? "")) fail(where, "no strict-transport-security with a long max-age");

  const csp = res.headers.get("content-security-policy") ?? "";
  if (!csp) return fail(where, "no content-security-policy header");
  for (const d of ["default-src 'none'", "frame-ancestors 'none'", "form-action 'none'", "base-uri 'none'", "script-src 'self'"]) {
    if (!csp.includes(d)) fail(where, `content-security-policy lacks ${d}`);
  }
  if (!connectOk(csp)) fail(where, `connect-src allows more than nothing, this site or one https tile host: ${csp}`);
  // The page's own <meta> policy must say the same, apart from frame-ancestors (which only a header can set).
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(body)?.[1]?.replaceAll("&#39;", "'");
  if (meta !== undefined && csp !== `${meta}; frame-ancestors 'none'`) fail(where, `header and <meta> policies differ:\n    header: ${csp}\n    meta:   ${meta}`);
}

let firstScript = null;
for (const path of ["/", "/business/", "/pricing/", "/book/"]) {
  const { res, body } = await get(path);
  if (res.status !== 200) {
    fail(path, `status ${res.status}`);
    continue;
  }
  if (!body.includes('http-equiv="Content-Security-Policy"')) fail(path, "the page has no <meta> policy");
  checkSecurity(path, res, body);
  firstScript ??= /src="(\/assets\/[^"]+\.js)"/.exec(body)?.[1] ?? null;
}

if (firstScript) {
  const { res } = await get(firstScript);
  if (res.status !== 200 || !/javascript/.test(res.headers.get("content-type") ?? ""))
    fail(firstScript, `status ${res.status}, content-type ${JSON.stringify(res.headers.get("content-type"))}, want 200 JavaScript`);
} else fail("/", "no /assets/*.js script found to check");

{
  // A missing file must not be cached for long, or a rollback can't fix it in browsers that saw the 404.
  const path = `/assets/no-such-file-${Date.now()}.js`;
  const { res } = await get(path);
  const cache = res.headers.get("cache-control") ?? "";
  const maxAge = Number(/max-age=(\d+)/.exec(cache)?.[1] ?? 0);
  if (res.status !== 404) fail(path, `status ${res.status}, want 404`);
  if (/immutable/.test(cache) || maxAge > 3600) fail(path, `a missing file is cached: ${JSON.stringify(cache)}`);
}

{
  const { res, body } = await get("/no-such-page-" + Date.now());
  if (res.status !== 404) fail("missing page", `status ${res.status}, want 404`);
  else checkSecurity("missing page", res, body);
}

for (const path of ["/_headers", "/.assetsignore"]) {
  const { res } = await get(path);
  if (res.status === 200) fail(path, "is served publicly");
}

if (tiles) {
  // The map file: one range, as the street map asks for it, with the site's protections and no CORS opening.
  const res = await fetch(new URL(tiles, origin), { headers: { range: "bytes=0-126", "user-agent": "whereleak-header-check" } });
  const body = new Uint8Array(await res.arrayBuffer());
  if (res.status !== 206) fail(tiles, `status ${res.status} for a range, want 206`);
  else {
    if (!/^bytes 0-126\/\d+$/.test(res.headers.get("content-range") ?? "")) fail(tiles, `content-range is ${JSON.stringify(res.headers.get("content-range"))}`);
    if (new TextDecoder().decode(body.subarray(0, 7)) !== "PMTiles") fail(tiles, "isn't a PMTiles map file");
  }
  if (res.headers.get("x-content-type-options") !== "nosniff") fail(tiles, "no nosniff");
  if (res.headers.get("cross-origin-resource-policy") !== "same-origin") fail(tiles, "cross-origin-resource-policy isn't same-origin");
  if (res.headers.get("access-control-allow-origin") !== null) fail(tiles, "sends access-control-allow-origin");
  const post = await fetch(new URL(tiles, origin), { method: "POST", body: "x" });
  await post.arrayBuffer();
  if (post.status !== 405) fail(tiles, `POST got ${post.status}, want 405 (no uploads)`);
}

if (problems.length) {
  console.error(`Header check failed for ${origin}:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`Header check passed for ${origin}: 4 pages, a script, the 404 page, an uncached missing file, ${tiles ? "the map file, " : ""}and no config files served.`);
