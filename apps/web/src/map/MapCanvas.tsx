import { useEffect, useRef } from "react";
import { draw, fit, type Layer } from "./draw";

interface Props {
  layers: Layer[];
  /** Layers used to choose the view; defaults to all of them. */
  fitTo?: Layer[];
  label: string;
  height?: number;
  minSpanM?: number;
}

/** A points-only map drawn on a canvas. Redraws on resize and theme change. */
export function MapCanvas({ layers, fitTo, label, height = 320, minSpanM }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const render = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (w === 0 || h === 0) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      draw(canvas, layers, fit(fitTo ?? layers, w, h, minSpanM));
    };
    render();
    const ro = new ResizeObserver(render);
    ro.observe(canvas);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", render);
    const mo = new MutationObserver(render);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", render);
      mo.disconnect();
    };
  }, [layers, fitTo, minSpanM]);

  return <canvas ref={ref} className="map" style={{ height }} role="img" aria-label={label} />;
}
