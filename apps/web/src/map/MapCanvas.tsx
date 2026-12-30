import { useEffect, useRef } from "react";
import { draw, fit, type Layer, type View } from "./draw";

interface Props {
  layers: Layer[];
  /** Layers used to choose the view; defaults to all of them. */
  fitTo?: Layer[];
  label: string;
  height?: number;
  minSpanM?: number;
  /** Glide from the previous view to the new one instead of jumping (skipped if the person prefers reduced motion). */
  animate?: boolean;
}

const GLIDE_MS = 1100;
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

/** Between two views: centre moves in a straight line, zoom changes at a steady rate. */
function between(a: View, b: View, k: number): View {
  const e = ease(k);
  return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, scale: a.scale * (b.scale / a.scale) ** e, w: b.w, h: b.h };
}

/** A points-only map drawn on a canvas. Redraws on resize and theme change. */
export function MapCanvas({ layers, fitTo, label, height = 320, minSpanM, animate = false }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const shown = useRef<View | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let frame = 0;
    const size = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return null;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      return { w, h };
    };
    const paint = (v: View) => {
      shown.current = v;
      draw(canvas, layers, v);
    };
    const render = () => {
      cancelAnimationFrame(frame);
      const s = size();
      if (s) paint(fit(fitTo ?? layers, s.w, s.h, minSpanM));
    };
    const s = size();
    if (s) {
      const target = fit(fitTo ?? layers, s.w, s.h, minSpanM);
      const from = shown.current;
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (animate && from && !still && from.w === s.w && from.h === s.h) {
        const t0 = performance.now();
        const tick = (now: number) => {
          const k = Math.min(1, (now - t0) / GLIDE_MS);
          paint(between(from, target, k));
          if (k < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      } else paint(target);
    }
    // A ResizeObserver reports once on start; only a real change of size should cut a glide short.
    let last = `${canvas.clientWidth}x${canvas.clientHeight}`;
    const ro = new ResizeObserver(() => {
      const now = `${canvas.clientWidth}x${canvas.clientHeight}`;
      if (now === last) return;
      last = now;
      render();
    });
    ro.observe(canvas);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", render);
    const mo = new MutationObserver(render);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      mq.removeEventListener("change", render);
      mo.disconnect();
    };
  }, [layers, fitTo, minSpanM, animate]);

  return <canvas ref={ref} className="map" style={{ height }} role="img" aria-label={label} />;
}
