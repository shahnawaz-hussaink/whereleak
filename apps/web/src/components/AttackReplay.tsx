import { CLOSE_M, FOUND_M, en, type AttackResult, type LatLng } from "@whereleak/engine";
import { useEffect, useId, useMemo, useState } from "react";
import type { Layer } from "../map/draw";
import { MapCanvas } from "../map/MapCanvas";
import { t } from "../strings";
import type { Cleaned } from "../worker/protocol";

interface Props {
  cleaned: Cleaned;
  person: number;
  home: LatLng | null;
  work: LatLng | null;
}

const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function AttackReplay({ cleaned, person, home, work }: Props) {
  const id = useId();
  const u = cleaned.evaluation.users[person];
  const [target, setTarget] = useState<"home" | "work">("home");
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const exposure = u?.[target] ?? null;
  const attacks = useMemo(() => exposure?.attacks ?? [], [exposure]);
  const a: AttackResult | undefined = attacks[i];
  const place = target === "home" ? home : work;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setI((x) => (x + 1) % Math.max(1, attacks.length)), reduceMotion() ? 5000 : 2800);
    return () => window.clearInterval(timer);
  }, [playing, attacks.length]);

  const base = useMemo<Layer[]>(() => {
    const out: Layer[] = [{ kind: "points", cloud: cleaned.points[person] ?? new Float32Array(0), tone: "muted", size: 2 }];
    for (const h of cleaned.holes) out.push({ kind: "circle", at: h, radiusM: h.radiusM, tone: "ink", dashed: true, label: t.map.removed });
    return out;
  }, [cleaned, person]);

  const layers = useMemo<Layer[]>(() => {
    const out = [...base];
    if (!a || !place) return out;
    if (a.clues.length) out.push({ kind: "points", cloud: a.clues, tone: "hl", size: 6 });
    if (a.ring) out.push({ kind: "circle", at: a.ring, radiusM: a.ring.radiusM, tone: "hl", fill: true });
    out.push({ kind: "marker", at: place, tone: "danger", shape: "pin", label: target === "home" ? t.map.home : t.map.work });
    if (a.estimate) {
      out.push({ kind: "line", from: a.estimate, to: place, tone: "ink", label: a.errorM !== null ? t.replay.distance(a.errorM) : undefined });
      out.push({ kind: "marker", at: a.estimate, tone: a.verdict === "found" ? "danger" : "ink", shape: "cross", label: t.map.guess });
    }
    return out;
  }, [base, a, place, target]);

  // Keep the frame steady between attacks: fit to the place, the removed areas and every guess.
  const fitTo = useMemo<Layer[]>(() => {
    const out: Layer[] = [];
    if (place) out.push({ kind: "circle", at: place, radiusM: CLOSE_M * 3, tone: "ink" });
    for (const h of cleaned.holes) out.push({ kind: "circle", at: h, radiusM: h.radiusM, tone: "ink" });
    for (const x of attacks) if (x.estimate && (x.errorM ?? Infinity) < 5000) out.push({ kind: "marker", at: x.estimate, tone: "ink", shape: "dot" });
    return out;
  }, [place, cleaned, attacks]);

  if (!u || (!u.home && !u.work)) return null;

  return (
    <section className="replay" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.replay.title}</h2>
      <p className="lede">{t.replay.intro}</p>
      {u.work && (
        <div className="tabs" role="group" aria-label={t.replay.target}>
          {(["home", "work"] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`btn ${target === k ? "" : "ghost"}`}
              aria-pressed={target === k}
              onClick={() => {
                setTarget(k);
                setI(0);
              }}
            >
              {k === "home" ? t.result.home : t.result.work}
            </button>
          ))}
        </div>
      )}
      <div className="replay-grid">
        <MapCanvas layers={layers} fitTo={fitTo} label={a ? `${en.attackName[a.id]}: ${t.replay.verdict[a.verdict]}` : t.replay.title} height={380} />
        <div>
          <div className="row controls">
            <button type="button" className="btn ghost" onClick={() => setI((x) => (x - 1 + attacks.length) % attacks.length)} aria-label={t.replay.prev}>
              ←
            </button>
            <button type="button" className="btn" onClick={() => setPlaying((p) => !p)} aria-pressed={playing}>
              {playing ? t.replay.pause : t.replay.play}
            </button>
            <button type="button" className="btn ghost" onClick={() => setI((x) => (x + 1) % attacks.length)} aria-label={t.replay.next}>
              →
            </button>
          </div>
          {a && (
            <div aria-live="polite">
              <p className="small muted">{t.replay.step(i + 1, attacks.length)}</p>
              <h3>{en.attackName[a.id]}</h3>
              <p>{t.replay.what[a.id]}</p>
              <p className={`verdict v-${a.verdict}`}>
                <strong>{t.replay.verdict[a.verdict]}</strong>
                {a.errorM !== null && ` · ${t.replay.distance(a.errorM)}`}
              </p>
            </div>
          )}
          <ol className="attack-list">
            {attacks.map((x, j) => (
              <li key={x.id}>
                <button type="button" className={`attack ${j === i ? "current" : ""}`} onClick={() => setI(j)} aria-current={j === i}>
                  <span>{en.attackName[x.id]}</span>
                  <span className={`badge v-${x.verdict}`}>{t.replay.verdict[x.verdict]}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="small muted">
            Found: within {FOUND_M} m. Narrowed down: within {CLOSE_M} m.
          </p>
        </div>
      </div>
    </section>
  );
}
