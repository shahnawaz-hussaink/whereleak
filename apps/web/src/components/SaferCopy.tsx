import type { SensitivePlace } from "@whereleak/engine";
import { useId, useState } from "react";
import { t } from "../strings";
import type { Analysed, CleanChoice } from "../worker/protocol";

interface Props {
  analysed: Analysed;
  busy: boolean;
  hasResult: boolean;
  onClean: (choice: CleanChoice) => void;
}

const RADII = [300, 500, 800, 1200];
const BLUR = [15, 30, 60];
const DECIMALS = [4, 3, 2];
const THIN = [30, 60, 300];

interface PlaceRow {
  place: SensitivePlace;
  on: boolean;
}

export function SaferCopy({ analysed, busy, hasResult, onClean }: Props) {
  const id = useId();
  const [places, setPlaces] = useState<PlaceRow[]>(() => analysed.suggested.map((place) => ({ place, on: true })));
  const [overnight, setOvernight] = useState(false);
  const [blur, setBlur] = useState(0);
  const [decimals, setDecimals] = useState<number | null>(null);
  const [thin, setThin] = useState(0);
  const [removeIds, setRemoveIds] = useState(true);
  const [android, setAndroid] = useState(true);
  const multi = analysed.people.length > 1;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    onClean({
      places: places.filter((p) => p.on).map((p) => p.place),
      removeOvernight: overnight,
      blurMinutes: blur,
      precisionDecimals: decimals,
      thinSeconds: thin,
      removeIds,
      stripAndroidExtras: android,
    });
  };

  const setRow = (i: number, row: Partial<PlaceRow> & { radiusM?: number }) =>
    setPlaces((rows) =>
      rows.map((r, j) => (j === i ? { on: row.on ?? r.on, place: row.radiusM ? { ...r.place, radiusM: row.radiusM } : r.place } : r)),
    );

  return (
    <section className="clean" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.clean.title}</h2>
      <p className="lede">{t.clean.intro}</p>
      <form onSubmit={submit} className="clean-form">
        <fieldset>
          <legend>{t.clean.places}</legend>
          {places.length === 0 && <p className="note">{t.clean.noPlaces}</p>}
          {places.map((r, i) => (
            <div key={i} className="place-row">
              <label className="check">
                <input type="checkbox" checked={r.on} onChange={(e) => setRow(i, { on: e.target.checked })} />
                <span>
                  {t.clean.placeName(r.place.label ?? "chosen place")}
                  {multi && r.place.userId != null ? ` (${r.place.userId})` : ""}
                </span>
              </label>
              <label className="inline">
                <span className="sr-only">{t.clean.radius}</span>
                <select value={r.place.radiusM} onChange={(e) => setRow(i, { radiusM: Number(e.target.value) })} disabled={!r.on}>
                  {[...new Set([...RADII, r.place.radiusM])]
                    .sort((a, b) => a - b)
                    .map((m) => (
                      <option key={m} value={m}>
                        {m} m
                      </option>
                    ))}
                </select>
              </label>
            </div>
          ))}
          {places.length > 0 && <p className="small muted">{t.clean.shifted}</p>}
        </fieldset>

        <fieldset>
          <legend className="sr-only">Other options</legend>
          <label className="check">
            <input type="checkbox" checked={overnight} onChange={(e) => setOvernight(e.target.checked)} />
            <span>{t.clean.overnight}</span>
          </label>
          <label className="field">
            <span>{t.clean.blur}</span>
            <select value={blur} onChange={(e) => setBlur(Number(e.target.value))}>
              <option value={0}>{t.clean.blurOff}</option>
              {BLUR.map((m) => (
                <option key={m} value={m}>
                  {t.clean.minutes(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t.clean.precision}</span>
            <select value={decimals ?? ""} onChange={(e) => setDecimals(e.target.value === "" ? null : Number(e.target.value))}>
              <option value="">{t.clean.precisionOff}</option>
              {DECIMALS.map((d) => (
                <option key={d} value={d}>
                  {t.clean.decimals(d)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t.clean.thin}</span>
            <select value={thin} onChange={(e) => setThin(Number(e.target.value))}>
              <option value={0}>{t.clean.thinOff}</option>
              {THIN.map((s) => (
                <option key={s} value={s}>
                  {t.clean.seconds(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={removeIds} onChange={(e) => setRemoveIds(e.target.checked)} />
            <span>{t.clean.ids}</span>
          </label>
          {analysed.format === "google-android" && (
            <label className="check">
              <input type="checkbox" checked={android} onChange={(e) => setAndroid(e.target.checked)} />
              <span>{t.clean.android}</span>
            </label>
          )}
        </fieldset>
        <button type="submit" className="btn primary" disabled={busy}>
          {hasResult ? t.clean.again : t.clean.go}
        </button>
      </form>
    </section>
  );
}
