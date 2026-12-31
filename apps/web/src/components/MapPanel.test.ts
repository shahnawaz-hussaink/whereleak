/**
 * What MapPanel offers before anyone clicks, rendered to HTML on the server
 * (this project has no DOM test library; clicks and focus are tested in the
 * browser, in e2e/tiles-edge.spec.ts). TILES_URL is read when config.ts loads,
 * so each case stubs the env and imports fresh modules.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Layer } from "../map/draw";

const layers: Layer[] = [{ kind: "marker", at: { lat: 17.36, lng: 78.47 }, tone: "ink", shape: "pin" }];

async function load(tilesUrl: string | undefined) {
  if (tilesUrl !== undefined) vi.stubEnv("VITE_TILES_URL", tilesUrl);
  vi.resetModules();
  const { MapPanel } = await import("./MapPanel");
  const { MapChoiceProvider, useMapChoice } = await import("./mapChoice");
  const { en } = await import("../strings/en");
  return { MapPanel, MapChoiceProvider, useMapChoice, en };
}

const count = (html: string, s: string) => html.split(s).length - 1;
/** Text as renderToStaticMarkup writes it (the points-only line has an apostrophe). */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MapPanel before any choice", () => {
  it("offers no street map outside a provider, even with tiles set up", async () => {
    const { MapPanel, en } = await load("/tiles/hyderabad.pmtiles");
    const html = renderToStaticMarkup(createElement(MapPanel, { layers, label: "Map" }));
    expect(html).not.toContain("<button");
    expect(html).not.toContain(en.map.streetMap);
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("street");
    // Still the points map with its explanation.
    expect(html).toContain('<canvas class="map"');
    expect(html).toContain(esc(en.map.pointsOnly));
  });

  it("offers no street map with a provider when no tiles are set up (empty or missing VITE_TILES_URL)", async () => {
    for (const url of ["", undefined]) {
      const { MapPanel, MapChoiceProvider, en } = await load(url);
      const html = renderToStaticMarkup(createElement(MapChoiceProvider, null, createElement(MapPanel, { layers, label: "Map" })));
      expect(html, JSON.stringify(url)).not.toContain("<button");
      expect(html).not.toContain(en.map.streetMap);
      expect(html).toContain(esc(en.map.pointsOnly));
    }
  });

  it("with tiles and a provider, every map offers the choice once, and none has its question open yet", async () => {
    const { MapPanel, MapChoiceProvider, en } = await load("/tiles/hyderabad.pmtiles");
    const html = renderToStaticMarkup(
      createElement(
        MapChoiceProvider,
        null,
        createElement(MapPanel, { layers, label: "Report" }),
        createElement(MapPanel, { layers, label: "Narrowing", animate: true, minSpanM: 250, compact: true }),
        createElement(MapPanel, { layers, label: "Few", compact: true }),
      ),
    );
    expect(count(html, `>${en.map.streetMap}</button>`)).toBe(3);
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain(en.map.streetYes);
    expect(html).not.toContain(en.map.pointsAgain);
    expect(count(html, '<canvas class="map"')).toBe(3);
    expect(html).not.toContain("map street");
    // Only the report's map (not compact) explains points-only; the compact ones show just the button.
    expect(count(html, esc(en.map.pointsOnly))).toBe(1);
  });

  it("a compact map with nothing to offer has no caption at all", async () => {
    const { MapPanel, MapChoiceProvider } = await load("");
    const html = renderToStaticMarkup(createElement(MapChoiceProvider, null, createElement(MapPanel, { layers, label: "Few", compact: true })));
    expect(html).not.toContain("<figcaption");
  });

  it("keeps the map's label for screen readers, with odd characters escaped", async () => {
    const { MapPanel, MapChoiceProvider } = await load("/tiles/hyderabad.pmtiles");
    const label = `Home "near" <Banjara> & Hills, 50 % — ಬಂಜಾರಾ 🏠`;
    const html = renderToStaticMarkup(createElement(MapChoiceProvider, null, createElement(MapPanel, { layers: [], label })));
    expect(html).toContain('aria-label="Home &quot;near&quot; &lt;Banjara&gt; &amp; Hills, 50 % — ಬಂಜಾರಾ 🏠"');
  });
});

describe("useMapChoice", () => {
  it("is null outside a provider, and starts on points with nothing asked inside one", async () => {
    const { MapChoiceProvider, useMapChoice } = await load("/tiles/hyderabad.pmtiles");
    const seen: unknown[] = [];
    const Probe = (): ReactNode => {
      const c = useMapChoice();
      seen.push(c && { mode: c.mode, asking: c.asking, ask: typeof c.ask, choose: typeof c.choose });
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    renderToStaticMarkup(createElement(MapChoiceProvider, null, createElement(Probe)));
    expect(seen).toEqual([null, { mode: "points", asking: null, ask: "function", choose: "function" }]);
  });
});
