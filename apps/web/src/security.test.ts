import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, headersFile } from "./security";

/** Parse Cloudflare's _headers format: a path in column 0, then indented "Name: value" lines. */
function parse(file: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | null = null;
  for (const line of file.split("\n")) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
    } else {
      const m = /^\s+([A-Za-z-]+): (.+)$/.exec(line);
      expect(m, `header line ${JSON.stringify(line)}`).not.toBeNull();
      current!.set(m![1]!, m![2]!);
    }
  }
  return rules;
}

describe("contentSecurityPolicy", () => {
  it("allows no outside connection without tiles", () => {
    const p = contentSecurityPolicy(undefined);
    expect(p).toContain("default-src 'none'");
    expect(p).toContain("connect-src 'none'");
    expect(p).toContain("form-action 'none'");
    expect(p).not.toMatch(/https?:/);
  });

  it("allows this site for tiles on a path, and only the tile host for a full address", () => {
    expect(contentSecurityPolicy("/tiles/hyderabad.pmtiles")).toContain("connect-src 'self';");
    expect(contentSecurityPolicy("https://tiles.example.org/india.pmtiles")).toContain("connect-src https://tiles.example.org;");
  });
});

describe("headersFile", () => {
  for (const tiles of [undefined, "/tiles/hyderabad.pmtiles", "https://tiles.example.org/india.pmtiles"]) {
    it(`sends the page's own policy plus frame-ancestors, with tiles ${tiles ?? "unset"}`, () => {
      const policy = contentSecurityPolicy(tiles);
      const all = parse(headersFile(policy)).get("/*")!;
      expect(all.get("Content-Security-Policy")).toBe(`${policy}; frame-ancestors 'none'`);
    });
  }

  it("sets every protective header on every path", () => {
    const all = parse(headersFile(contentSecurityPolicy(undefined))).get("/*")!;
    expect(all.get("X-Content-Type-Options")).toBe("nosniff");
    expect(all.get("Referrer-Policy")).toBe("no-referrer");
    expect(all.get("X-Frame-Options")).toBe("DENY");
    expect(all.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(all.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect(all.get("Strict-Transport-Security")).toMatch(/^max-age=\d{8}$/);
    for (const f of ["geolocation", "camera", "microphone", "payment", "usb", "browsing-topics"]) {
      expect(all.get("Permissions-Policy")).toContain(`${f}=()`);
    }
  });

  it("sets no long cache anywhere, so a 404 for a missing file can't stick in a browser", () => {
    const file = headersFile(contentSecurityPolicy(undefined));
    expect([...parse(file).keys()]).toEqual(["/*"]);
    expect(file).not.toMatch(/cache-control|immutable/i);
  });

  it("stays within Cloudflare's limits: 100 rules, 2,000 characters a line, and no detach lines", () => {
    const file = headersFile(contentSecurityPolicy("https://tiles.example.org/india.pmtiles"));
    expect(parse(file).size).toBeLessThanOrEqual(100);
    for (const line of file.split("\n")) expect(line.length).toBeLessThan(2000);
    expect(file).not.toMatch(/^\s*!/m);
    expect(file.endsWith("\n")).toBe(true);
  });
});
