import type { Finding } from "@whereleak/engine";
import { useMemo } from "react";
import type { Layer } from "../map/draw";
import { MapPanel } from "./MapPanel";
import { Redacted } from "./Redacted";
import { t } from "../strings";
import type { Analysed, Person } from "../worker/protocol";

interface Props {
  analysed: Analysed;
  person: Person;
  revealed: Set<string>;
  onReveal: (id: string) => void;
  onRevealAll: (all: boolean) => void;
}

const pin = (lat: number, lng: number) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

export function Report({ analysed, person, revealed, onReveal, onRevealAll }: Props) {
  const r = person.report;
  const allShown = person.findings.every((f) => revealed.has(f.id));

  const layers = useMemo<Layer[]>(() => {
    const out: Layer[] = [{ kind: "points", cloud: person.points, tone: "muted", size: 2 }];
    if (r.work && revealed.has("work")) out.push({ kind: "marker", at: r.work, tone: "ink", shape: "pin", label: t.map.work });
    if (r.home && revealed.has("home")) out.push({ kind: "marker", at: r.home, tone: "danger", shape: "pin", label: t.map.home });
    return out;
  }, [person, r, revealed]);

  return (
    <section className="report" aria-labelledby="report-title">
      <div className="report-head">
        <h2 id="report-title" tabIndex={-1}>
          {t.summary.title(analysed.isDemo)}
        </h2>
        <p className="facts">{t.summary.facts(r.summary.days, person.fixes, analysed.formatName)}</p>
        {analysed.stats.skipped > 0 && <p className="note">{t.summary.skipped(analysed.stats.skipped)}</p>}
        {analysed.warnings.map((w) => (
          <p key={w} className="note warn">
            {w}
          </p>
        ))}
        <p className="lede">{t.report.intro}</p>
        <button type="button" className="btn ghost" onClick={() => onRevealAll(!allShown)}>
          {allShown ? t.report.hideAll : t.report.revealAll}
        </button>
      </div>

      <div className="report-grid">
        <ol className="findings">
          {person.findings.map((f) => (
            <FindingCard key={f.id} f={f} person={person} revealed={revealed.has(f.id)} onReveal={() => onReveal(f.id)} />
          ))}
        </ol>
        <div className="report-map">
          <MapPanel layers={layers} label={t.map.label(person.points.length / 2)} height={420} />
        </div>
      </div>
      <p className="small muted">{t.summary.time(analysed.ms)}</p>
    </section>
  );
}

function FindingCard({ f, person, revealed, onReveal }: { f: Finding; person: Person; revealed: boolean; onReveal: () => void }) {
  const place = f.id === "home" ? person.report.home : f.id === "work" ? person.report.work : null;
  return (
    <li className={`finding finding-${f.id}`}>
      <h3>{f.title}</h3>
      <Redacted title={f.title} revealed={revealed} onReveal={onReveal} lines={f.statement.length > 90 ? 3 : 2}>
        <p className="statement">
          <mark>{f.statement}</mark>
        </p>
        {place && (
          <p className="pin">
            <span className="muted">{t.report.pin}: </span>
            <code>{pin(place.lat, place.lng)}</code>
          </p>
        )}
        {f.confidence && <p className="chip">{f.confidence}</p>}
        {(f.evidence.length > 0 || f.caveats.length > 0) && (
          <details>
            <summary>{t.report.why}</summary>
            {f.evidence.length > 0 && (
              <ul>
                {f.evidence.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            )}
            {f.caveats.length > 0 && (
              <>
                <p className="caveat-title">{t.report.caveats}</p>
                <ul className="caveats">
                  {f.caveats.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
          </details>
        )}
      </Redacted>
    </li>
  );
}
