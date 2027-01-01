/**
 * scripts/check-headers.mjs, run for real (as CI runs it after a deploy)
 * against small local servers that serve a correct copy of the site, or one
 * with a single thing wrong. Each wrong thing must make it exit 1 and say what.
 */
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer as createHttp, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttps } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { contentSecurityPolicy, headersFile } from "../security";

const script = fileURLToPath(new URL("../../scripts/check-headers.mjs", import.meta.url));

/** The headers Cloudflare sends for "/*", taken from the real _headers file. */
function siteHeaders(policy: string): Record<string, string> {
  const out: Record<string, string> = {};
  const file = headersFile(policy);
  for (const line of file.split("\n").slice(1)) {
    const m = /^\s+([^:]+): (.*)$/.exec(line);
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

interface Site {
  /** Headers on every response, before `tweak`. */
  headers: Record<string, string>;
  /** The policy in each page's <meta>; null for none. */
  meta: string | null;
  script: string | null;
  assetCache: string;
  missingStatus: number;
  configStatus: number;
  /** Last word on a response: change status, headers or body. */
  tweak?: (path: string, r: { status: number; headers: Record<string, string>; body: string }, method: string) => void;
}

function goodSite(tiles?: string): Site {
  const policy = contentSecurityPolicy(tiles);
  return { headers: siteHeaders(policy), meta: policy, script: "/assets/index-AbC123.js", assetCache: "public, max-age=0, must-revalidate", missingStatus: 404, configStatus: 404 };
}

const page = (s: Site, title: string) =>
  `<!doctype html><html><head>${s.meta === null ? "" : `<meta http-equiv="Content-Security-Policy" content="${s.meta.replaceAll("'", "&#39;")}">`}<meta charset="UTF-8" /><title>${title}</title>${s.script ? `<script type="module" crossorigin src="${s.script}"></script>` : ""}</head><body></body></html>`;

function handler(s: Site) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url!, "http://x").pathname;
    const r: { status: number; headers: Record<string, string>; body: string } = { status: 200, headers: { ...s.headers, "content-type": "text/html; charset=utf-8" }, body: "" };
    if (["/", "/business/", "/pricing/", "/book/"].includes(path)) r.body = page(s, path);
    else if (s.script && path === s.script) {
      r.headers["content-type"] = "text/javascript";
      r.headers["cache-control"] = s.assetCache;
      r.body = "export {};";
    } else if (path === "/tiles/india.pmtiles") {
      // Like the Worker: ranges only by GET, nothing accepted by POST.
      if (req.method !== "GET" && req.method !== "HEAD") {
        r.status = 405;
        r.body = "Method not allowed\n";
      } else {
        r.status = req.headers.range ? 206 : 200;
        r.headers["content-type"] = "application/octet-stream";
        if (req.headers.range) r.headers["content-range"] = "bytes 0-126/1000";
        r.body = "PMTiles".padEnd(127, "x");
      }
    } else if (path === "/_headers" || path === "/.assetsignore") {
      r.status = s.configStatus;
      r.body = s.configStatus === 200 ? "/*\n  X: y\n" : page(s, "404");
    } else {
      r.status = s.missingStatus;
      r.body = page(s, "404");
    }
    s.tweak?.(path, r, req.method!);
    res.writeHead(r.status, r.headers);
    res.end(r.body);
  };
}

const servers: Server[] = [];
afterAll(async () => {
  await Promise.all(servers.map((s) => new Promise((ok) => s.close(ok))));
});

async function serve(s: Site, tls?: { key: string; cert: string }): Promise<string> {
  const server = tls ? createHttps(tls, handler(s)) : createHttp(handler(s));
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  return `${tls ? "https" : "http"}://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Run the script asynchronously (the servers live in this process, so a sync spawn would deadlock). */
function check(args: string[], env: NodeJS.ProcessEnv = {}): Promise<Run> {
  return new Promise((ok) => {
    execFile(process.execPath, [script, ...args], { env: { ...process.env, ...env }, timeout: 60_000 }, (err, stdout, stderr) => {
      // On a non-zero exit, err.code is the exit status; on a timeout it is null (killed).
      const code = err ? (err as unknown as { code: number | null }).code : 0;
      ok({ code, stdout, stderr });
    });
  });
}

async function checkSite(s: Site): Promise<Run> {
  return check([await serve(s)]);
}

describe("check-headers.mjs", { timeout: 90_000 }, () => {
  for (const tiles of [undefined, "/tiles/x.pmtiles", "https://tiles.example.org/a.pmtiles", "https://tiles.example.org:8443/a.pmtiles"]) {
    it(`passes a correct copy of the site, with tiles ${tiles ?? "unset"}`, async () => {
      const r = await checkSite(goodSite(tiles));
      expect(r.stderr).toBe("");
      expect(r.code).toBe(0);
      expect(r.stdout).toMatch(/^Header check passed for http:\/\/127\.0\.0\.1:\d+: /);
    });
  }

  it("passes when given a page address with a path, checking from the origin", async () => {
    const base = await serve(goodSite());
    const r = await check([`${base}/business/?x=1#y`]);
    expect(r.code).toBe(0);
  });

  describe("the map file (second argument)", () => {
    const withTiles = async (s: Site) => check([await serve(s), "/tiles/india.pmtiles"]);

    it("passes a map file served by range with the site's protections, and says so", async () => {
      const r = await withTiles(goodSite("/tiles/india.pmtiles"));
      expect(r.stderr).toBe("");
      expect(r.code).toBe(0);
      expect(r.stdout).toContain("the map file, ");
    });

    const broken: [string, Site["tweak"], string][] = [
      ["a missing map file", (p, r) => p.startsWith("/tiles/") && ((r.status = 404), (r.body = "Not found")), "status 404 for a range, want 206"],
      ["a range answered with the whole file", (p, r) => p.startsWith("/tiles/") && r.status === 206 && ((r.status = 200), delete r.headers["content-range"]), "status 200 for a range, want 206"],
      ["a file that isn't PMTiles (an HTML page)", (p, r) => p.startsWith("/tiles/") && (r.body = "<!doctype html>".padEnd(127)), "isn't a PMTiles map file"],
      ["a wrong content-range", (p, r) => p.startsWith("/tiles/") && (r.headers["content-range"] = "bytes 0-999/1000"), "content-range is"],
      ["an open CORS header", (p, r) => p.startsWith("/tiles/") && (r.headers["access-control-allow-origin"] = "*"), "sends access-control-allow-origin"],
      ["no nosniff", (p, r) => p.startsWith("/tiles/") && delete r.headers["X-Content-Type-Options"], "no nosniff"],
      ["an accepted upload", (p, r, m) => p.startsWith("/tiles/") && m === "POST" && ((r.status = 201), (r.body = "")), "POST got 201, want 405"],
    ];
    for (const [what, tweak, message] of broken) {
      it(`reports ${what}`, async () => {
        const s = goodSite("/tiles/india.pmtiles");
        s.tweak = tweak;
        const r = await withTiles(s);
        expect(r.code).toBe(1);
        expect(r.stderr).toContain(message);
      });
    }

    for (const tiles of ["/x.pmtiles", "/tiles/sub/x.pmtiles", "/tiles/x.txt", "https://tiles.example.org/x.pmtiles", ""]) {
      it(`exits 2 with the usage line for the map path ${JSON.stringify(tiles)}`, async () => {
        const r = await check(["http://127.0.0.1:1", tiles]);
        expect(r.code).toBe(2);
        expect(r.stderr).toMatch(/^Usage: check-headers\.mjs/);
      });
    }
  });

  describe("usage", () => {
    for (const args of [[], [""], ["whereleak.example"], ["ftp://whereleak.example"], ["//whereleak.example"]]) {
      it(`exits 2 with the usage line for ${JSON.stringify(args)}`, async () => {
        const r = await check(args);
        expect(r.code).toBe(2);
        expect(r.stderr).toMatch(/^Usage: check-headers\.mjs/);
      });
    }

    it("exits 2 with the usage line for an address with no valid host", async () => {
      for (const bad of ["http://", "https://exa mple.org"]) {
        const r = await check([bad]);
        expect(r.code, bad).toBe(2);
        expect(r.stderr, bad).toMatch(/^Usage: check-headers\.mjs/);
      }
    });
  });

  it("fails, without claiming success, when nothing is listening", async () => {
    const server = createHttp();
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    const port = (server.address() as AddressInfo).port;
    await new Promise((ok) => server.close(ok));
    const r = await check([`http://127.0.0.1:${port}`]);
    expect(r.code).not.toBe(0);
    expect(r.stdout).not.toContain("passed");
  });

  it("fails a server that sends none of the headers (like vite preview), naming each", async () => {
    const s = goodSite();
    s.headers = {};
    s.assetCache = "no-cache";
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stdout).toBe("");
    for (const what of [
      '/: x-content-type-options is null, want "nosniff"',
      '/: referrer-policy is null, want "no-referrer"',
      '/: x-frame-options is null, want "DENY"',
      '/: cross-origin-opener-policy is null, want "same-origin"',
      '/: cross-origin-resource-policy is null, want "same-origin"',
      "/: permissions-policy doesn't deny geolocation",
      "/: no content-security-policy header",
      "/book/: no content-security-policy header",
      "missing page: no content-security-policy header",
    ]) expect(r.stderr).toContain(what);
    // "no-cache" (revalidate every time) is fine for a script now; only a long cache on a 404 is a problem.
    expect(r.stderr).not.toContain("/assets/index-AbC123.js");
  });

  it("reports a /_headers or /.assetsignore that is served publicly", async () => {
    const s = goodSite();
    s.configStatus = 200;
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("- /_headers: is served publicly");
    expect(r.stderr).toContain("- /.assetsignore: is served publicly");
  });

  it("reports a missing page that answers 200 (a single-page-app fallback)", async () => {
    const s = goodSite();
    s.missingStatus = 200;
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("missing page: status 200, want 404");
  });

  it("reports a 404 page sent without the headers", async () => {
    const s = goodSite();
    s.tweak = (path, r) => {
      if (path.startsWith("/no-such-page-")) delete r.headers["X-Frame-Options"];
    };
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('missing page: x-frame-options is null, want "DENY"');
  });

  it("reports a page that redirects instead of answering", async () => {
    const s = goodSite();
    s.tweak = (path, r) => {
      if (path === "/pricing/") Object.assign(r, { status: 307, headers: { ...r.headers, location: "/pricing" } });
    };
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("- /pricing/: status 307");
  });

  it("reports a page with no <meta> policy", async () => {
    const s = goodSite();
    s.tweak = (path, r) => {
      if (path === "/book/") r.body = r.body.replace(/<meta http-equiv[^>]*>/, "");
    };
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("/book/: the page has no <meta> policy");
  });

  it("reports a header policy that differs from the page's <meta> policy", async () => {
    const s = goodSite();
    s.meta = contentSecurityPolicy("/tiles/x.pmtiles"); // connect-src 'self' in the page, 'none' in the header
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("/: header and <meta> policies differ");
    expect(r.stderr).toContain("missing page: header and <meta> policies differ");
  });

  it("reports a header policy without frame-ancestors, form-action, base-uri, default-src or script-src", async () => {
    const s = goodSite();
    const csp = s.headers["Content-Security-Policy"]!;
    s.headers["Content-Security-Policy"] = csp
      .replace("; frame-ancestors 'none'", "")
      .replace("form-action 'none'", "form-action 'self'")
      .replace("base-uri 'none'", "base-uri 'self'")
      .replace("default-src 'none'", "default-src 'self'")
      .replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
    s.meta = null;
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    for (const d of ["frame-ancestors 'none'", "form-action 'none'", "base-uri 'none'", "default-src 'none'"]) expect(r.stderr).toContain(`content-security-policy lacks ${d}`);
  });

  for (const connect of ["*", "https:", "'self' https://tiles.example.org", "https://tiles.example.org https://other.example.org", "https://*.example.org", "http://tiles.example.org", "https://tiles.example.org/path", "data:"]) {
    it(`reports connect-src ${connect}`, async () => {
      const s = goodSite();
      const policy = contentSecurityPolicy(undefined).replace("connect-src 'none'", `connect-src ${connect}`);
      s.headers["Content-Security-Policy"] = `${policy}; frame-ancestors 'none'`;
      s.meta = policy; // header and meta agree, so only the connect-src rule can catch it
      const r = await checkSite(s);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("connect-src allows more than nothing, this site or one https tile host");
    });
  }

  it("reports a policy with no connect-src at all (default-src would then decide)", async () => {
    const s = goodSite();
    const policy = contentSecurityPolicy(undefined).replace("connect-src 'none'; ", "");
    s.headers["Content-Security-Policy"] = `${policy}; frame-ancestors 'none'`;
    s.meta = policy;
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("connect-src allows more than nothing");
  });

  it("reports pages without an /assets/ script", async () => {
    const s = goodSite();
    s.script = null;
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("/: no /assets/*.js script found to check");
  });

  it("reports a script that isn't served as JavaScript", async () => {
    const s = goodSite();
    s.tweak = (path, r) => {
      if (path === s.script) r.headers["content-type"] = "text/html; charset=utf-8";
    };
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("want 200 JavaScript");
  });

  for (const cache of ["public, max-age=31536000, immutable", "public, max-age=86400", "immutable"]) {
    it(`reports a missing /assets/ file whose 404 is cached (${cache})`, async () => {
      const s = goodSite();
      s.tweak = (path, r) => {
        if (path.startsWith("/assets/no-such-file-")) r.headers["cache-control"] = cache;
      };
      const r = await checkSite(s);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("a missing file is cached");
    });
  }

  it("reports a Permissions-Policy that allows one of the denied features", async () => {
    const s = goodSite();
    s.headers["Permissions-Policy"] = s.headers["Permissions-Policy"]!.replace("geolocation=()", "geolocation=(self)");
    const r = await checkSite(s);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("permissions-policy doesn't deny geolocation");
  });

  describe("over https", () => {
    const dir = mkdtempSync(join(tmpdir(), "whereleak-tls-"));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    const tls = async () => {
      await new Promise<void>((ok, no) =>
        execFile("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=127.0.0.1", "-days", "1", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem")], (e) => (e ? no(e) : ok())),
      );
      return { key: readFileSync(join(dir, "k.pem"), "utf8"), cert: readFileSync(join(dir, "c.pem"), "utf8") };
    };
    const insecure = { NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_NO_WARNINGS: "1" };

    it("passes with the long Strict-Transport-Security, and fails without it or with a short one", async () => {
      const keys = await tls();
      expect((await check([await serve(goodSite(), keys)], insecure)).code).toBe(0);

      const none = goodSite();
      delete none.headers["Strict-Transport-Security"];
      const r1 = await check([await serve(none, keys)], insecure);
      expect(r1.code).toBe(1);
      expect(r1.stderr).toContain("/: no strict-transport-security with a long max-age");

      const short = goodSite();
      short.headers["Strict-Transport-Security"] = "max-age=300";
      const r2 = await check([await serve(short, keys)], insecure);
      expect(r2.code).toBe(1);
      expect(r2.stderr).toContain("no strict-transport-security with a long max-age");
    });
  });
});
