import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AttackReplay } from "./components/AttackReplay";
import { Footer, Header } from "./components/Chrome";
import { DropZone } from "./components/DropZone";
import { FewPoints } from "./components/FewPoints";
import { Narrowing } from "./components/Narrowing";
import { Report } from "./components/Report";
import { Result } from "./components/Result";
import { SaferCopy } from "./components/SaferCopy";
import { t } from "./strings";
import { EngineClient, EngineError } from "./worker/client";
import type { Analysed, CleanChoice, Cleaned, Source, Stage } from "./worker/protocol";

interface Busy {
  stage: Stage;
  done: number;
  total: number;
}

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function App() {
  const engine = useMemo(() => new EngineClient(), []);
  const [analysed, setAnalysed] = useState<Analysed | null>(null);
  const [person, setPerson] = useState(0);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [cleaned, setCleaned] = useState<Cleaned | null>(null);
  // The invented-person demo starts loading straight away.
  const [busy, setBusy] = useState<Busy | null>({ stage: "reading", done: 0, total: 1 });
  const [error, setError] = useState<string | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  /** Analyse a source. State changes happen only in the engine's callbacks. */
  const start = useCallback(
    (source: Source) => {
      engine
        .analyse(source, timeZone(), (stage, done, total) => setBusy({ stage, done, total }))
        .then((a) => {
          setAnalysed(a);
          setPerson(a.main);
          setBusy(null);
          if (!a.isDemo) requestAnimationFrame(() => reportRef.current?.querySelector<HTMLElement>("#report-title")?.focus());
        })
        .catch((e: unknown) => {
          if (e instanceof EngineError && e.message === "cancelled") return;
          setBusy(null);
          setError(
            e instanceof EngineError && e.unknownFormat
              ? e.message.includes("no location") ? t.errors.noData : t.errors.unknownFormat
              : t.errors.generic(e instanceof Error ? e.message : String(e)),
          );
        });
    },
    [engine],
  );

  const run = (source: Source) => {
    engine.reset();
    setError(null);
    setCleaned(null);
    setRevealed(new Set());
    setBusy({ stage: "reading", done: 0, total: 1 });
    start(source);
  };

  useEffect(() => {
    start({ kind: "demo" });
  }, [start]);

  // Other people in a multi-person file get their "how few points" numbers on demand.
  const p = analysed?.people[person];
  useEffect(() => {
    if (!analysed || !p || p.fewPoints || !p.report.home) return;
    let live = true;
    engine.fewPoints(person).then((steps) => {
      if (!live || !steps) return;
      setAnalysed((a) => (a ? { ...a, people: a.people.map((q, i) => (i === person ? { ...q, fewPoints: steps } : q)) } : a));
    });
    return () => {
      live = false;
    };
  }, [analysed, p, person, engine]);

  const clean = (choice: CleanChoice) => {
    setError(null);
    setBusy({ stage: "cleaning", done: 0, total: 1 });
    engine
      .clean(choice, (stage, done, total) => setBusy({ stage, done, total }))
      .then((c) => {
        setCleaned(c);
        setBusy(null);
        requestAnimationFrame(() => resultRef.current?.querySelector<HTMLElement>("h2")?.focus());
      })
      .catch((e: unknown) => {
        if (e instanceof EngineError && e.message === "cancelled") return;
        setBusy(null);
        setError(t.errors.generic(e instanceof Error ? e.message : String(e)));
      });
  };

  const reveal = (id: string) => setRevealed((s) => new Set(s).add(id));
  const revealAll = (all: boolean) => setRevealed(all && p ? new Set(p.findings.map((f) => f.id)) : new Set());

  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      <Header />
      {analysed?.isDemo && (
        <div className="demo-banner" role="note">
          <span className="demo-label">{t.demo.label}</span>
          <span className="demo-long">{t.demo.banner}</span>
          <span className="demo-short">{t.demo.short}</span>
          <a href="#check" className="btn small">
            {t.demo.useMine}
          </a>
        </div>
      )}
      <main id="main">
        <DropZone onFile={(file) => run({ kind: "file", file })} />

        {busy && (
          <div className="progress" role="status" aria-live="polite">
            <p>
              {busy.stage === "reading"
                ? t.progress.reading(busy.done, busy.total)
                : busy.stage === "cleaning"
                  ? t.progress.cleaning(busy.done, busy.total)
                  : busy.stage === "analysing"
                    ? t.progress.analysing
                    : t.progress.attacking}
            </p>
            <progress max={busy.total} value={busy.stage === "reading" || busy.stage === "cleaning" ? busy.done : undefined} />
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                engine.reset();
                setBusy(null);
              }}
            >
              {t.progress.cancel}
            </button>
          </div>
        )}

        {error && (
          <div className="error" role="alert">
            <p>{error}</p>
            <a href="#check" className="btn small">
              {t.errors.tryAgain}
            </a>
          </div>
        )}

        {analysed && p && (
          <>
            {analysed.people.length > 1 && (
              <label className="field person-pick">
                <span>{t.summary.person}</span>
                <select
                  value={person}
                  onChange={(e) => {
                    setPerson(Number(e.target.value));
                    setRevealed(new Set());
                  }}
                >
                  {analysed.people.map((q, i) => (
                    <option key={i} value={i}>
                      {t.summary.personName(q.userId, i)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div ref={reportRef}>
              <Report analysed={analysed} person={p} revealed={revealed} onReveal={reveal} onRevealAll={revealAll} />
            </div>
            <Narrowing
              key={`narrow-${analysed.fileName}-${analysed.ms}-${person}`}
              narrowing={p.narrowing}
              cloud={p.points}
              home={p.report.home}
              homeRevealed={revealed.has("home")}
              onRevealHome={() => reveal("home")}
            />
            <FewPoints key={`few-${analysed.fileName}-${person}`} steps={p.fewPoints} home={p.report.home} homeRevealed={revealed.has("home")} />
            <SaferCopy key={`clean-${analysed.fileName}-${analysed.ms}`} analysed={analysed} busy={busy !== null} hasResult={cleaned !== null} onClean={clean} />
            {cleaned && (
              <div ref={resultRef}>
                <Result cleaned={cleaned} person={person} />
                <AttackReplay key={`replay-${cleaned.ms}-${person}`} cleaned={cleaned} person={person} home={p.report.home} work={p.report.work} />
              </div>
            )}
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
