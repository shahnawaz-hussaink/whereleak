import type { ReactNode } from "react";
import { t } from "../strings";

interface Props {
  title: string;
  revealed: boolean;
  onReveal: () => void;
  /** Roughly how many lines of bars to draw while hidden. */
  lines?: number;
  children: ReactNode;
}

/**
 * Black redaction bars over a finding. While hidden, the finding's text is not
 * in the page at all (so it can't be read by selecting or by a screen reader
 * before the person chooses to see it).
 */
export function Redacted({ title, revealed, onReveal, lines = 2, children }: Props) {
  if (revealed) return <div className="revealed">{children}</div>;
  return (
    <button type="button" className="redacted" onClick={onReveal} aria-label={t.report.reveal(title)}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="bar" style={{ width: `${i === lines - 1 ? 62 : 100}%` }} />
      ))}
      <span className="redacted-hint" aria-hidden="true">
        {t.report.tapToReveal}
      </span>
    </button>
  );
}
