import { describe, expect, it } from "vitest";
import { tilesConnectSrc, tilesHref } from "./tiles";

describe("tilesConnectSrc", () => {
  it("allows only this site for a path on this site", () => {
    expect(tilesConnectSrc("/tiles/hyderabad.pmtiles")).toBe("'self'");
    expect(tilesConnectSrc("  /tiles/india.pmtiles ")).toBe("'self'");
  });

  it("allows only the file's origin for a full address", () => {
    expect(tilesConnectSrc("https://tiles.example.org/maps/india.pmtiles")).toBe("https://tiles.example.org");
    expect(tilesConnectSrc("https://tiles.example.org:8443/india.pmtiles?v=2")).toBe("https://tiles.example.org:8443");
    expect(tilesConnectSrc("http://10.0.0.5:4173/tiles/a.pmtiles")).toBe("http://10.0.0.5:4173");
  });

  it("refuses a protocol-relative address rather than mistaking it for this site", () => {
    expect(() => tilesConnectSrc("//tiles.example.org/india.pmtiles")).toThrow(/VITE_TILES_URL/);
  });

  it("refuses anything that isn't http(s) or a path", () => {
    for (const bad of ["tiles/india.pmtiles", "javascript:alert(1)", "data:application/octet-stream,xx", "ftp://example.org/a.pmtiles", "file:///tmp/a.pmtiles", "not a url"]) {
      expect(() => tilesConnectSrc(bad), bad).toThrow(/VITE_TILES_URL/);
    }
  });

  it("refuses credentials in the address, which would end up in the page", () => {
    expect(() => tilesConnectSrc("https://user:secret@tiles.example.org/a.pmtiles")).toThrow(/user name or password/);
  });

  it("never returns anything that could widen the policy", () => {
    for (const u of ["https://tiles.example.org/a.pmtiles", "/tiles/a.pmtiles"]) {
      const src = tilesConnectSrc(u);
      expect(src).not.toMatch(/[\s;*]/);
    }
  });
});

describe("tilesHref", () => {
  it("resolves a path against the page, so it works on localhost and on a Wi-Fi address", () => {
    expect(tilesHref("/tiles/hyderabad.pmtiles", "http://localhost:4173/")).toBe("http://localhost:4173/tiles/hyderabad.pmtiles");
    expect(tilesHref("/tiles/hyderabad.pmtiles", "http://10.185.1.2:4173/business/")).toBe("http://10.185.1.2:4173/tiles/hyderabad.pmtiles");
  });

  it("keeps a full address as it is", () => {
    expect(tilesHref("https://tiles.example.org/india.pmtiles", "http://localhost:4173/")).toBe("https://tiles.example.org/india.pmtiles");
  });
});
