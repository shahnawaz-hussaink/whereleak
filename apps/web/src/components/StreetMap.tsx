/**
 * The optional street map. Loaded (code and tiles) only after the person
 * agrees, and only when this site has its own PMTiles file configured.
 * Labels are left out, so no font files are fetched either.
 */
import { layers as basemapLayers, namedFlavor } from "@protomaps/basemaps";
import { Map as MapLibre, addProtocol, setWorkerUrl, type GeoJSONSource, type GeoJSONSourceSpecification, type LayerSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { Protocol } from "pmtiles";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cameraFor } from "../map/camera";
import { fit, type Layer, type LatLng } from "../map/draw";
import { tilesHref } from "../map/tiles";
import { t } from "../strings";

setWorkerUrl(workerUrl);
const protocol = new Protocol();
addProtocol("pmtiles", protocol.tile);

interface Props {
  layers: Layer[];
  fitTo?: Layer[];
  label: string;
  height: number;
  tilesUrl: string;
  minSpanM?: number;
  animate?: boolean;
}

type Position = [number, number];
type Geometry =
  | { type: "Point"; coordinates: Position }
  | { type: "MultiPoint" | "LineString"; coordinates: Position[] }
  | { type: "Polygon"; coordinates: Position[][] };
interface Feature {
  type: "Feature";
  geometry: Geometry;
  properties: { tone: string; label?: string };
}

function circle(at: LatLng, radiusM: number): Geometry {
  const ring: [number, number][] = [];
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.cos((at.lat * Math.PI) / 180));
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    ring.push([at.lng + dLng * Math.cos(a), at.lat + dLat * Math.sin(a)]);
  }
  return { type: "Polygon", coordinates: [ring] };
}

function features(layers: Layer[]): Feature[] {
  const out: Feature[] = [];
  for (const l of layers) {
    if (l.kind === "points") {
      const c = l.cloud;
      const coords: [number, number][] = [];
      if (c instanceof Float32Array) for (let i = 0; i + 1 < c.length; i += 2) coords.push([c[i + 1]!, c[i]!]);
      else for (const p of c) coords.push([p.lng, p.lat]);
      out.push({ type: "Feature", geometry: { type: "MultiPoint", coordinates: coords }, properties: { tone: l.tone } });
    } else if (l.kind === "circle") out.push({ type: "Feature", geometry: circle(l.at, l.radiusM), properties: { tone: l.tone, label: l.label } });
    else if (l.kind === "line")
      out.push({ type: "Feature", geometry: { type: "LineString", coordinates: [[l.from.lng, l.from.lat], [l.to.lng, l.to.lat]] }, properties: { tone: l.tone } });
    else out.push({ type: "Feature", geometry: { type: "Point", coordinates: [l.at.lng, l.at.lat] }, properties: { tone: l.tone, label: l.label } });
  }
  return out;
}

const GLIDE_MS = 1100;
const prefersStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** The page's chosen theme wins; the device setting counts only when the page hasn't chosen. */
const isDark = () => {
  const chosen = document.documentElement.dataset.theme;
  return chosen ? chosen === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
};
const safeCamera = (v: Parameters<typeof cameraFor>[0]) => {
  try {
    return cameraFor(v);
  } catch {
    return null;
  }
};

/** Follow the page's light or dark theme, so the map can be redrawn to match. */
function useDark(): boolean {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const update = () => setDark(isDark());
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      mq.removeEventListener("change", update);
      mo.disconnect();
    };
  }, []);
  return dark;
}

/**
 * The map is made once (and again only for a new tile file or theme). After
 * that, new layers replace the data in place, and the view moves to frame
 * exactly what the points map would show, gliding when asked to.
 */
export default function StreetMap({ layers, fitTo, label, height, tilesUrl, minSpanM, animate = false }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const ready = useRef(false);
  const placed = useRef(false);
  const latest = useRef({ layers, fitTo, minSpanM, animate });
  // Kept current before the effects below run, so they always draw the latest props.
  useLayoutEffect(() => {
    latest.current = { layers, fitTo, minSpanM, animate };
  });
  const dark = useDark();

  /** Show the latest layers and move to frame them. */
  const show = useCallback((glide: boolean) => {
    const m = map.current;
    const el = box.current;
    if (!m || !el || !ready.current) return;
    const { layers: ls, fitTo: ft, minSpanM: span } = latest.current;
    (m.getSource("whereleak") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features: features(ls) });
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w === 0 || h === 0) return;
    const camera = safeCamera(fit(ft ?? ls, w, h, span));
    if (!camera) return;
    if (glide && placed.current && !prefersStill()) m.easeTo({ ...camera, duration: GLIDE_MS });
    else m.jumpTo(camera);
    placed.current = true;
  }, []);

  useEffect(() => {
    if (!box.current) return;
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const base = basemapLayers("protomaps", namedFlavor(dark ? "dark" : "light"), { lang: "en" }).filter((l) => l.type !== "symbol") as LayerSpecification[];
    const tone = ["match", ["get", "tone"], "hl", v("--hl"), "danger", v("--danger"), "muted", v("--map-point"), v("--ink")] as unknown as string;
    const m = new MapLibre({
      container: box.current,
      attributionControl: { compact: true, customAttribution: t.map.credit },
      style: {
        version: 8,
        sources: { protomaps: { type: "vector", url: `pmtiles://${tilesHref(tilesUrl, location.href)}`, attribution: t.map.credit } },
        layers: base,
      },
    });
    map.current = m;
    ready.current = false;
    placed.current = false;
    // Frame the area before any tile is fetched, so only that area is downloaded.
    const el = box.current;
    if (el.clientWidth > 0 && el.clientHeight > 0) {
      const { layers: ls, fitTo: ft, minSpanM: span } = latest.current;
      const camera = safeCamera(fit(ft ?? ls, el.clientWidth, el.clientHeight, span));
      if (camera) m.jumpTo(camera);
    }
    m.on("load", () => {
      const data: GeoJSONSourceSpecification = { type: "geojson", data: { type: "FeatureCollection", features: features(latest.current.layers) } };
      m.addSource("whereleak", data);
      m.addLayer({ id: "wl-fill", type: "fill", source: "whereleak", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": tone, "fill-opacity": 0.15 } });
      m.addLayer({ id: "wl-line", type: "line", source: "whereleak", filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": tone, "line-width": 2, "line-dasharray": [2, 2] } });
      m.addLayer({
        id: "wl-points",
        type: "circle",
        source: "whereleak",
        filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": tone, "circle-radius": ["case", ["has", "label"], 7, 2], "circle-stroke-width": ["case", ["has", "label"], 2, 0], "circle-stroke-color": v("--paper") },
      });
      ready.current = true;
      show(false);
    });
    return () => {
      m.remove();
      map.current = null;
      ready.current = false;
    };
  }, [tilesUrl, dark, show]);

  useEffect(() => {
    show(latest.current.animate);
  }, [layers, fitTo, minSpanM, show]);

  return <div ref={box} className="map street" style={{ height }} role="img" aria-label={label} />;
}
