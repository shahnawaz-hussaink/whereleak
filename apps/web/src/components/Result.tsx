import type { PlaceExposure } from "@whereleak/engine";
import { useEffect, useId, useMemo } from "react";
import { t } from "../strings";
import type { Cleaned } from "../worker/protocol";

interface Props {
  cleaned: Cleaned;
  person: number;
}

function exposureText(e: PlaceExposure | null): string {
  if (!e) return t.result.none;
  const found = e.attacks.filter((a) => a.verdict === "found").length;
  if (found > 0) return t.result.found(found, e.attacks.length);
  if (e.verdict === "close") return t.result.close;
  return t.result.safe;
}

export function Result({ cleaned, person }: Props) {
  const id = useId();
  const url = useMemo(() => URL.createObjectURL(cleaned.blob), [cleaned]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const u = cleaned.evaluation.users[person];

  return (
    <section className="result-panel" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} tabIndex={-1}>
        {t.result.title}
      </h2>
      <a className="btn primary download" href={url} download={cleaned.fileName}>
        {t.result.download(cleaned.fileName, cleaned.blob.size)}
      </a>
      <p className="warn-box">{t.result.notAnonymous}</p>

      {u && (
        <table className="compare">
          <caption className="sr-only">Before and after cleaning</caption>
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">{t.result.before}</th>
              <th scope="col">{t.result.after}</th>
            </tr>
          </thead>
          <tbody>
            {(["home", "work"] as const).map((k) =>
              u.before[k] ? (
                <tr key={k}>
                  <th scope="row">{k === "home" ? t.result.home : t.result.work}</th>
                  <td>{exposureText(u.before[k])}</td>
                  <td className={`v-${u[k]?.verdict ?? "nothing"}`}>{exposureText(u[k])}</td>
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      )}

      {u && (
        <>
          <h3>{t.result.useful}</h3>
          <p>{t.result.kept(u.usefulness.fixesKept, u.usefulness.daysKept, u.usefulness.distanceKept)}</p>
        </>
      )}
      <p className="small">
        <strong>{t.result.removedLabel}:</strong> {t.result.removed(cleaned.removed, cleaned.identifiersRemoved)}
      </p>
      <p className="small muted">{t.result.time(cleaned.ms)}</p>
    </section>
  );
}
