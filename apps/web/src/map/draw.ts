/**
 * A tiny offline map: Web Mercator, drawn on a canvas. No tiles, no network.
 * The only base layer is a bundled low-detail coastline.
 */
import world from "./world-110m.json";

export interface LatLng {
  lat: number;
  lng: number;
}

export type Tone = "ink" | "muted" | "hl" | "danger";

export type Layer =
  | { kind: "points"; cloud: Float32Array | LatLng[]; tone: Tone; size?: number }
  | { kind: "circle"; at: LatLng; radiusM: number; tone: Tone; dashed?: boolean; fill?: boolean; label?: string }
  | { kind: "marker"; at: LatLng; tone: Tone; shape: "dot" | "cross" | "pin"; label?: string }
  | { kind: "line"; from: LatLng; to: LatLng; tone: Tone; label?: string };

export interface View {
  /** Centre in mercator units (0-1). */
  x: number;
  y: number;
  /** Pixels per mercator unit. */
  scale: number;
  w: number;
  h: number;
}

const EARTH_M = 40_075_016.686;
const mx = (lng: number) => (lng + 180) / 360;
const my = (lat: number) => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};

/** Metres per mercator unit at a latitude. */
const metresPerUnit = (lat: number) => EARTH_M * Math.cos((lat * Math.PI) / 180);

export function toPx(v: View, p: LatLng): [number, number] {
  return [(mx(p.lng) - v.x) * v.scale + v.w / 2, (my(p.lat) - v.y) * v.scale + v.h / 2];
}

function eachPoint(cloud: Float32Array | LatLng[], fn: (lat: number, lng: number) => void): void {
  if (cloud instanceof Float32Array) for (let i = 0; i + 1 < cloud.length; i += 2) fn(cloud[i]!, cloud[i + 1]!);
  else for (const p of cloud) fn(p.lat, p.lng);
}

/**
 * Fit the view around where most of the points are (the 85% nearest the
 * middle of the data, so trips to another city don't shrink everything),
 * plus every circle, line and marker, with at least `minSpanM` across.
 */
export function fit(layers: Layer[], w: number, h: number, minSpanM = 2000, pad = 40): View {
  const px: number[] = [];
  const py: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const l of layers) {
    if (l.kind === "points") {
      eachPoint(l.cloud, (la, ln) => {
        px.push(mx(ln));
        py.push(my(la));
      });
    } else if (l.kind === "line") {
      xs.push(mx(l.from.lng), mx(l.to.lng));
      ys.push(my(l.from.lat), my(l.to.lat));
    } else {
      xs.push(mx(l.at.lng));
      ys.push(my(l.at.lat));
    }
  }
  if (px.length >= 20) {
    const median = (a: number[]) => Float64Array.from(a).sort()[a.length >> 1]!;
    const cx = median(px);
    const cy = median(py);
    const d = px.map((x, i) => (x - cx) ** 2 + (py[i]! - cy) ** 2);
    const cut = Float64Array.from(d).sort()[Math.floor(d.length * 0.85)]!;
    px.forEach((x, i) => {
      if (d[i]! <= cut) {
        xs.push(x);
        ys.push(py[i]!);
      }
    });
  } else {
    xs.push(...px);
    ys.push(...py);
  }
  if (xs.length === 0) return { x: 0.5, y: 0.5, scale: Math.min(w, h), w, h };
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    x0 = Math.min(x0, xs[i]!);
    x1 = Math.max(x1, xs[i]!);
    y0 = Math.min(y0, ys[i]!);
    y1 = Math.max(y1, ys[i]!);
  }
  const midLat = (Math.atan(Math.sinh(Math.PI * (1 - (y0 + y1)))) * 180) / Math.PI;
  const minSpan = minSpanM / metresPerUnit(midLat);
  const spanX = Math.max(x1 - x0, minSpan);
  const spanY = Math.max(y1 - y0, minSpan);
  // In a box smaller than twice the padding, shrink the padding so the scale stays positive.
  const padX = Math.min(pad, w / 4);
  const padY = Math.min(pad, h / 4);
  const scale = Math.min((w - padX * 2) / spanX, (h - padY * 2) / spanY);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, scale, w, h };
}

function colours(el: Element) {
  const s = getComputedStyle(el);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return {
    bg: v("--map-bg"),
    land: v("--map-land"),
    ink: v("--ink"),
    muted: v("--map-point"),
    hl: v("--hl"),
    danger: v("--danger"),
    paper: v("--paper"),
  };
}

export function draw(canvas: HTMLCanvasElement, layers: Layer[], view: View): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const c = colours(canvas);
  const tone = (t: Tone) => c[t];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, view.w, view.h);

  // Coastline.
  ctx.fillStyle = c.land;
  ctx.beginPath();
  for (const ring of world.rings) {
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const [x, y] = toPx(view, { lng: ring[i]!, lat: ring[i + 1]! });
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill("evenodd");

  ctx.font = "600 12px system-ui, sans-serif";
  for (const l of layers) {
    if (l.kind === "points") {
      ctx.fillStyle = tone(l.tone);
      const s = l.size ?? 2;
      eachPoint(l.cloud, (lat, lng) => {
        const [x, y] = toPx(view, { lat, lng });
        if (x >= -s && y >= -s && x <= view.w + s && y <= view.h + s) ctx.fillRect(x - s / 2, y - s / 2, s, s);
      });
    } else if (l.kind === "circle") {
      const [x, y] = toPx(view, l.at);
      const r = (l.radiusM / metresPerUnit(l.at.lat)) * view.scale;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(r, 3), 0, Math.PI * 2);
      if (l.fill) {
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = tone(l.tone);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.setLineDash(l.dashed ? [6, 5] : []);
      ctx.lineWidth = 2;
      ctx.strokeStyle = tone(l.tone);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.label) label(ctx, l.label, x + r * 0.72 + 4, y - r * 0.72 - 4, c);
    } else if (l.kind === "line") {
      const [ax, ay] = toPx(view, l.from);
      const [bx, by] = toPx(view, l.to);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = tone(l.tone);
      ctx.stroke();
      ctx.setLineDash([]);
      if (l.label) label(ctx, l.label, (ax + bx) / 2 + 6, (ay + by) / 2 - 6, c);
    } else {
      const [x, y] = toPx(view, l.at);
      ctx.lineWidth = 3;
      ctx.strokeStyle = tone(l.tone);
      ctx.fillStyle = tone(l.tone);
      if (l.shape === "cross") {
        ctx.beginPath();
        ctx.moveTo(x - 8, y - 8);
        ctx.lineTo(x + 8, y + 8);
        ctx.moveTo(x + 8, y - 8);
        ctx.lineTo(x - 8, y + 8);
        ctx.stroke();
      } else if (l.shape === "pin") {
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fillStyle = c.paper;
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = tone(l.tone);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (l.label) label(ctx, l.label, x + 12, y - 10, c);
    }
  }
  scaleBar(ctx, view, c);
}

function label(ctx: CanvasRenderingContext2D, text: string, x0: number, y0: number, c: ReturnType<typeof colours>): void {
  const w = ctx.measureText(text).width;
  const width = ctx.canvas.width / (window.devicePixelRatio || 1);
  // Flip to the left of the mark when the label would run off the right edge.
  const x = x0 + w + 6 > width ? Math.max(3, x0 - w - 30) : x0;
  const y = Math.max(14, y0);
  ctx.fillStyle = c.ink;
  ctx.fillRect(x - 3, y - 12, w + 6, 16);
  ctx.fillStyle = c.paper;
  ctx.fillText(text, x, y);
}

function scaleBar(ctx: CanvasRenderingContext2D, v: View, c: ReturnType<typeof colours>): void {
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * v.y))) * 180) / Math.PI;
  const mPerPx = metresPerUnit(lat) / v.scale;
  const target = mPerPx * 100;
  const nice = [50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000].find((m) => m >= target * 0.6) ?? 1_000_000;
  const px = nice / mPerPx;
  const x = 12;
  const y = v.h - 14;
  ctx.fillStyle = c.ink;
  ctx.fillRect(x, y, px, 3);
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.fillText(nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, x, y - 5);
}
