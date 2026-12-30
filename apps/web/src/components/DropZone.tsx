import { useId, useRef, useState } from "react";
import { t } from "../strings";

interface Props {
  onFile: (file: File) => void;
  disabled?: boolean;
}

export function DropZone({ onFile, disabled }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <section id="check" className={`drop ${over ? "over" : ""}`} aria-labelledby={`${id}-title`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f && !disabled) onFile(f);
      }}
    >
      <h2 id={`${id}-title`}>{t.drop.title}</h2>
      <p>{t.drop.body}</p>
      <div className="row">
        <button type="button" className="btn primary" onClick={() => input.current?.click()} disabled={disabled}>
          {t.drop.button}
        </button>
        <span className="muted">{t.drop.or}</span>
        <input
          ref={input}
          type="file"
          accept=".json,.gpx,.csv,application/json,application/gpx+xml,text/csv"
          className="sr-only"
          tabIndex={-1}
          aria-label={t.drop.button}
          data-testid="file-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
      </div>
      <p className="private">
        <strong>{t.drop.private}</strong>
      </p>
      <p className="small">{t.drop.own}</p>
      <details className="small how-to">
        <summary>{t.drop.howTo}</summary>
        <div className="guides">
          {t.drop.howToGuides.map((g) => (
            <div key={g.name}>
              <h3>{g.name}</h3>
              <ol>
                {g.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
              <p className="muted">{g.note}</p>
              <p>
                <a href={g.help} rel="noreferrer" target="_blank">
                  {t.drop.howToSource(g.name)}
                </a>
              </p>
            </div>
          ))}
        </div>
        <ul>
          {t.drop.howToNotes.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
        <p className="muted">{t.drop.howToChecked}</p>
      </details>
    </section>
  );
}
