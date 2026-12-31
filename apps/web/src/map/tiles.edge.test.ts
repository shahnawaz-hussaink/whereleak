/**
 * Edge and failure cases for the tiles address helpers. The rule that matters
 * most: whatever tilesConnectSrc allows in the CSP must be the same place
 * tilesHref sends MapLibre to, and the CSP source must be one plain token.
 *
 * The tests for backslash and control-character paths, ";" and "*" in the
 * host, and schemes without "//" were found failing first, then fixed in tiles.ts.
 */
import { describe, expect, it } from "vitest";
import { tilesConnectSrc, tilesHref } from "./tiles";

/** A single CSP source token: 'self', or scheme://host[:port] with nothing that could start a new token or directive. */
const ONE_SOURCE = /^(?:'self'|https?:\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])(?::\d{1,5})?)$/;

const BASES = ["http://localhost:4173/", "http://10.185.1.2:4173/business/", "https://whereleak.example/pricing/index.html?x=1#y"];

/** Is the address MapLibre will fetch allowed by the connect-src source the build put in the page? */
function allowedBy(src: string, href: string, base: string): boolean {
  const target = new URL(href).origin;
  return src === "'self'" ? target === new URL(base).origin : target === src;
}

describe("tilesConnectSrc edge cases", () => {
  it("ignores leading and trailing whitespace of any kind, including tabs, newlines, NBSP and the BOM", () => {
    for (const u of ["\t/tiles/a.pmtiles", "\n/tiles/a.pmtiles\n", "\r\n /tiles/a.pmtiles \r\n", "\u00a0/tiles/a.pmtiles", "\u3000/tiles/a.pmtiles", "\ufeff/tiles/a.pmtiles"]) {
      expect(tilesConnectSrc(u), JSON.stringify(u)).toBe("'self'");
    }
    expect(tilesConnectSrc("\t https://tiles.example.org/a.pmtiles \n")).toBe("https://tiles.example.org");
  });

  it("refuses an empty or whitespace-only value with a message naming VITE_TILES_URL", () => {
    for (const u of ["", " ", "\t\n", "\u00a0"]) expect(() => tilesConnectSrc(u), JSON.stringify(u)).toThrow(/VITE_TILES_URL/);
  });

  it("treats \"/\" alone and paths with a query or hash as this site", () => {
    expect(tilesConnectSrc("/")).toBe("'self'");
    expect(tilesConnectSrc("/tiles/a.pmtiles?v=2#z")).toBe("'self'");
    expect(tilesConnectSrc("/tiles/a b.pmtiles")).toBe("'self'");
  });

  it("refuses protocol-relative addresses however many slashes", () => {
    for (const u of ["//t.example.org/a", "///t.example.org/a", " //t.example.org/a"]) expect(() => tilesConnectSrc(u), u).toThrow(/VITE_TILES_URL/);
  });

  it("lower-cases the scheme and host and drops a default port", () => {
    expect(tilesConnectSrc("HTTPS://Tiles.Example.ORG/Maps/A.pmtiles")).toBe("https://tiles.example.org");
    expect(tilesConnectSrc("HTTP://LOCALHOST:4173/A")).toBe("http://localhost:4173");
    expect(tilesConnectSrc("https://tiles.example.org:443/a.pmtiles")).toBe("https://tiles.example.org");
    expect(tilesConnectSrc("http://tiles.example.org:80/a.pmtiles")).toBe("http://tiles.example.org");
    expect(tilesConnectSrc("http://tiles.example.org:443/a.pmtiles")).toBe("http://tiles.example.org:443");
  });

  it("keeps an IPv6 host with its brackets and port", () => {
    expect(tilesConnectSrc("https://[::1]:8443/a.pmtiles")).toBe("https://[::1]:8443");
    expect(tilesConnectSrc("http://[2001:db8::1]/a.pmtiles")).toBe("http://[2001:db8::1]");
  });

  it("drops the path, query and hash, keeping only the origin", () => {
    expect(tilesConnectSrc("https://tiles.example.org/a/b.pmtiles?sig=abc;def&x=*#frag")).toBe("https://tiles.example.org");
  });

  it("turns an international host name into its ASCII (punycode) form", () => {
    expect(tilesConnectSrc("https://bücher.example/a.pmtiles")).toBe("https://xn--bcher-kva.example");
  });

  it("refuses an out-of-range port, a space or NUL in the host", () => {
    for (const u of ["https://t.example.org:65536/a", "https://t.exa mple.org/a", "https://t.example.org\u0000/a", "https://t.example.org;script-src */a"]) {
      expect(() => tilesConnectSrc(u), JSON.stringify(u)).toThrow(/VITE_TILES_URL/);
    }
  });

  it("refuses other schemes, including the pmtiles:// prefix and websockets", () => {
    for (const u of ["pmtiles://https://t.example.org/a.pmtiles", "ws://t.example.org/a", "wss://t.example.org/a", "blob:https://t.example.org/x", "mailto:a@example.org", "about:blank"]) {
      expect(() => tilesConnectSrc(u), u).toThrow(/VITE_TILES_URL/);
    }
  });

  it("refuses a user name alone or a password alone", () => {
    expect(() => tilesConnectSrc("https://user@tiles.example.org/a")).toThrow(/user name or password/);
    expect(() => tilesConnectSrc("https://:pw@tiles.example.org/a")).toThrow(/user name or password/);
  });

  it("copes with very long input", () => {
    const longPath = "/tiles/" + "a".repeat(200_000) + ".pmtiles";
    expect(tilesConnectSrc(longPath)).toBe("'self'");
    expect(tilesConnectSrc("https://tiles.example.org" + longPath)).toBe("https://tiles.example.org");
    expect(() => tilesConnectSrc("x".repeat(200_000))).toThrow(/VITE_TILES_URL/);
  });

  it("returns one plain CSP source token for every ordinary accepted address", () => {
    for (const u of ["/", "/tiles/a.pmtiles", "https://tiles.example.org/a", "http://10.0.0.5:4173/a", "HTTPS://T.EXAMPLE.ORG:8443/a", "https://[::1]:8443/a", "https://bücher.example/a"]) {
      expect(tilesConnectSrc(u), u).toMatch(ONE_SOURCE);
    }
  });

  // A percent-encoded ";" in the host is decoded by the URL parser and kept in
  // URL.origin, so it ends the connect-src directive and starts a new one.
  it("refuses a host whose origin would contain \";\" and inject a directive", () => {
    const u = "https://t.example.org%3Bworker-src/a.pmtiles";
    let src: string;
    try {
      src = tilesConnectSrc(u);
    } catch {
      return; // refusing is a correct answer
    }
    expect(src).toMatch(ONE_SOURCE);
  });

  // "*" is kept in the host, and in CSP "https://*.example.org" allows every subdomain.
  it("refuses a wildcard host, which would allow every subdomain", () => {
    let src: string;
    try {
      src = tilesConnectSrc("https://*.example.org/a.pmtiles");
    } catch {
      return;
    }
    expect(src).toMatch(ONE_SOURCE);
  });
});

describe("tilesHref edge cases", () => {
  it("trims whitespace before resolving", () => {
    expect(tilesHref("\t/tiles/a.pmtiles\n", "http://localhost:4173/")).toBe("http://localhost:4173/tiles/a.pmtiles");
    expect(tilesHref("  https://tiles.example.org/a.pmtiles  ", "http://localhost:4173/")).toBe("https://tiles.example.org/a.pmtiles");
  });

  it("ignores the page's own path, query and hash when resolving a path", () => {
    expect(tilesHref("/tiles/a.pmtiles", "https://whereleak.example/pricing/index.html?x=1#y")).toBe("https://whereleak.example/tiles/a.pmtiles");
  });

  it("keeps the tiles file's own query and hash", () => {
    expect(tilesHref("/tiles/a.pmtiles?v=2#z", "http://localhost:4173/")).toBe("http://localhost:4173/tiles/a.pmtiles?v=2#z");
  });

  it("normalises an upper-case scheme and host", () => {
    expect(tilesHref("HTTPS://Tiles.Example.ORG/A.pmtiles", "http://localhost:4173/")).toBe("https://tiles.example.org/A.pmtiles");
  });

  it("resolves \"/\" alone to the site root", () => {
    expect(tilesHref("/", "http://localhost:4173/business/")).toBe("http://localhost:4173/");
  });

  it("works against an IPv6 page address", () => {
    expect(tilesHref("/tiles/a.pmtiles", "http://[::1]:4173/")).toBe("http://[::1]:4173/tiles/a.pmtiles");
  });

  it("resolves an empty value to the page itself, so callers must not pass one", () => {
    // new URL("", base) is the base itself. The build refuses an empty or
    // blank VITE_TILES_URL via tilesConnectSrc, so this records today's behaviour.
    expect(tilesHref("", "http://localhost:4173/a")).toBe("http://localhost:4173/a");
  });
});

describe("tilesConnectSrc and tilesHref agree", () => {
  const ordinary = ["/", "/tiles/a.pmtiles", "\t/tiles/a.pmtiles", "/tiles/a.pmtiles?v=2#z", "/tiles/%2F%2Fevil.example/a", "/ /evil.example/a", "https://tiles.example.org/a.pmtiles", "HTTPS://Tiles.Example.ORG:443/a", "http://10.0.0.5:4173/a", "https://[::1]:8443/a"];

  it("sends MapLibre only to the place the CSP allows, for ordinary addresses", () => {
    for (const u of ordinary) for (const base of BASES) expect(allowedBy(tilesConnectSrc(u), tilesHref(u, base), base), `${JSON.stringify(u)} on ${base}`).toBe(true);
  });

  // "/" followed by "\" (or by a tab/newline before "/") passes the
  // "path on this site" check, but the URL parser treats "\" as "/" and strips
  // tabs and newlines, so the address resolves to ANOTHER HOST. The CSP says
  // 'self', so a browser would block the request, but the two helpers disagree
  // about where the tiles are.
  for (const u of ["/\\evil.example/a.pmtiles", "/\\\\evil.example/a.pmtiles", "/\t/evil.example/a.pmtiles", "/\n/evil.example/a.pmtiles", "/\r\n/evil.example/a.pmtiles"]) {
    it(`a "path" ${JSON.stringify(u)} that the URL parser reads as another host is refused or stays on this site`, () => {
      let src: string;
      try {
        src = tilesConnectSrc(u);
      } catch {
        return; // refusing is a correct answer
      }
      for (const base of BASES) expect(allowedBy(src, tilesHref(u, base), base), `${tilesHref(u, base)} on ${base}`).toBe(true);
    });
  }

  // "https:host/path" (no slashes) parses as https://host on its own, so the
  // CSP allows https://host, but against an https page it is a relative path on
  // the page's own site, which connect-src then blocks: the map never loads.
  for (const u of ["https:tiles.example.org/a.pmtiles", "https:/tiles.example.org/a.pmtiles", "http:tiles.example.org/a.pmtiles"]) {
    it(`a scheme without "//" ${JSON.stringify(u)} is refused or resolves to the origin the CSP allows`, () => {
      let src: string;
      try {
        src = tilesConnectSrc(u);
      } catch {
        return;
      }
      for (const base of BASES) expect(allowedBy(src, tilesHref(u, base), base), `${tilesHref(u, base)} on ${base}`).toBe(true);
    });
  }
});
