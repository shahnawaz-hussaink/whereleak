import { NARROW_RADIUS_M, distance, type LatLng, type Narrowing as Steps, type NarrowStep } from "@whereleak/engine";
import { useEffect, useId, useMemo, useState } from "react";
import type { Layer } from "../map/draw";
import { MapCanvas } from "../map/MapCanvas";
import { t } from "../strings";
import type { PointCloud } from "../worker/protocol";

interface Props {
  narrowing: Steps | null;
  /** Every point of the file, already thinned for drawing. */
  cloud: PointCloud;
  home: LatLng | null;
  /** Steps past the first point at the home, so they count as revealing it. */
  homeRevealed: boolean;
  onRevealHome: () => void;
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function says(s: NarrowStep, n: Steps, home: LatLng | null): string {
  switch (s.id) {
    case "all":
      return t.narrow.all(s.count, s.spreadM);
    case "night":
      return t.narrow.night(s.count, s.spreadM);
    case "busiest":
      return t.narrow.busiest(s.count, n.usedNight);
    case "spot":
      return t.narrow.spot(home ? distance(n.spot.lat, n.spot.lng, home.lat, home.lng) : null);
  }
}

/**
 * The attack replay on the person's own file: a short animation that goes from
 * every point to the night-time points to the busiest spot to one spot, with
 * the map gliding closer at each step.
 */
export function Narrowing({ narrowing, cloud, home, homeRevealed, onRevealHome }: Props) {
  const id = useId();
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const steps = useMemo(() => narrowing?.steps ?? [], [narrowing]);
  const last = steps.length - 1;
  const step = steps[Math.min(i, last)];

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(
      () => {
        if (i >= last) setPlaying(false);
        else setI(i + 1);
      },
      reduceMotion() ? 4000 : 2400,
    );
    return () => window.clearTimeout(timer);
  }, [playing, i, last]);

  const nightPoints = useMemo(() => steps.find((s) => s.id === "night")?.points ?? [], [steps]);
  const inside = useMemo(() => steps.find((s) => s.id === "busiest")?.points ?? [], [steps]);

  const { layers, fitTo } = useMemo(() => {
    const layers: Layer[] = [];
    const fitTo: Layer[] = [];
    if (!step || !narrowing) return { layers, fitTo };
    const spot = narrowing.spot;
    layers.push({ kind: "points", cloud, tone: "muted", size: step.id === "all" ? 2 : 1.5 });
    if (step.id === "all") fitTo.push({ kind: "points", cloud, tone: "muted" });
    if (step.id === "night") {
      layers.push({ kind: "points", cloud: nightPoints, tone: "hl", size: 4 });
      fitTo.push({ kind: "points", cloud: nightPoints, tone: "hl" });
    }
    if (step.id === "busiest" || step.id === "spot") {
      layers.push({ kind: "points", cloud: inside, tone: step.id === "busiest" ? "hl" : "muted", size: step.id === "busiest" ? 5 : 3 });
      layers.push({ kind: "circle", at: spot, radiusM: NARROW_RADIUS_M, tone: step.id === "busiest" ? "hl" : "ink", fill: step.id === "busiest", dashed: step.id === "spot" });
    }
    if (step.id === "busiest") fitTo.push({ kind: "circle", at: spot, radiusM: NARROW_RADIUS_M * 2, tone: "ink" });
    if (step.id === "spot") {
      layers.push({ kind: "marker", at: spot, tone: "danger", shape: "cross", label: t.map.guess });
      fitTo.push({ kind: "circle", at: spot, radiusM: NARROW_RADIUS_M * 1.25, tone: "ink" });
    }
    return { layers, fitTo };
  }, [step, narrowing, cloud, nightPoints, inside]);

  if (!narrowing || !step) return null;

  /** Going past the first step shows where the home is. */
  const go = (to: number) => {
    if (to > 0 && !homeRevealed) onRevealHome();
    setI(to);
  };
  const reveals = !homeRevealed;
  const text = says(step, narrowing, home);

  return (
    <section className="narrow" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.narrow.title}</h2>
      <p className="lede">{t.narrow.body}</p>
      <div className="few-grid">
        <div>
          <div className="row controls">
            <button type="button" className="btn ghost" onClick={() => go(Math.max(0, i - 1))} disabled={i === 0} aria-label={t.narrow.prev}>
              ←
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={playing}
              onClick={() => {
                if (playing) return setPlaying(false);
                if (!homeRevealed) onRevealHome();
                if (i >= last) setI(0);
                setPlaying(true);
              }}
            >
              {playing ? t.narrow.pause : i >= last ? t.narrow.replay : reveals ? t.narrow.playReveals : t.narrow.play}
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => go(Math.min(last, i + 1))}
              disabled={i >= last}
              aria-label={reveals ? t.narrow.nextReveals : t.narrow.next}
            >
              →
            </button>
          </div>
          <ol className="narrow-steps">
            {steps.map((s, j) => (
              <li key={s.id} className={j === i ? "current" : j < i ? "done" : ""} aria-current={j === i ? "step" : undefined}>
                {j === i ? <mark>{says(s, narrowing, home)}</mark> : j < i ? says(s, narrowing, home) : <span className="muted">{t.narrow.step(j + 1, steps.length)}</span>}
              </li>
            ))}
          </ol>
          <p className="sr-only" aria-live="polite">
            {`${t.narrow.step(i + 1, steps.length)}. ${text}`}
          </p>
        </div>
        <MapCanvas layers={layers} fitTo={fitTo} label={t.narrow.mapLabel(text)} height={340} minSpanM={i === 0 ? 2000 : 250} animate />
      </div>
    </section>
  );
}
