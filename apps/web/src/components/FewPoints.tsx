import type { FewPointsStep, LatLng } from "@whereleak/engine";
import { useId, useMemo, useState } from "react";
import type { Layer } from "../map/draw";
import { MapPanel } from "./MapPanel";
import { t } from "../strings";

interface Props {
  steps: FewPointsStep[] | null;
  home: LatLng | null;
  /** Show the home pin only once the person has revealed it. */
  homeRevealed: boolean;
}

export function FewPoints({ steps, home, homeRevealed }: Props) {
  const id = useId();
  const [i, setI] = useState(() => Math.min(2, (steps?.length ?? 1) - 1));
  const step = steps?.[Math.min(i, (steps?.length ?? 1) - 1)];

  const layers = useMemo<Layer[]>(() => {
    if (!step) return [];
    const out: Layer[] = [{ kind: "points", cloud: step.example.points, tone: "ink", size: 6 }];
    if (step.example.guess) out.push({ kind: "marker", at: step.example.guess, tone: "hl", shape: "cross", label: t.map.guess });
    if (home && homeRevealed) out.push({ kind: "marker", at: home, tone: "danger", shape: "pin", label: t.map.home });
    return out;
  }, [step, home, homeRevealed]);

  return (
    <section className="few" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.few.title}</h2>
      <p className="lede">{t.few.body}</p>
      {!steps || !step ? (
        <p className="note">{t.few.none}</p>
      ) : (
        <div className="few-grid">
          <div>
            <label htmlFor={`${id}-range`} className="label">
              {t.few.slider}: <strong className="big-number">{step.points}</strong>
            </label>
            <input
              id={`${id}-range`}
              type="range"
              min={0}
              max={steps.length - 1}
              step={1}
              value={i}
              onChange={(e) => setI(Number(e.target.value))}
              aria-valuetext={`${step.points} points`}
            />
            <div className="ticks" aria-hidden="true">
              {steps.map((s) => (
                <span key={s.points}>{s.points}</span>
              ))}
            </div>
            <p className="result" aria-live="polite">
              <mark>{t.few.result(step.points, step.foundShare, step.medianErrorM)}</mark>
            </p>
            <p className="small muted">{t.few.method}</p>
          </div>
          <MapPanel layers={layers} label={t.few.result(step.points, step.foundShare, step.medianErrorM)} height={300} minSpanM={3000} compact />
        </div>
      )}
    </section>
  );
}
