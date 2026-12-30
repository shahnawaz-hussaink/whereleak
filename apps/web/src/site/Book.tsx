import { useId, useState, type FormEvent } from "react";
import { CONTACT_EMAIL } from "../config";
import { site } from "../strings/site";
import { MAX_NOTES, bookingMailto, bookingText, bookingsOpen, type Booking } from "./mailto";
import { Shell, mount } from "./Shell";

const s = site.book;
const f = s.fields;

function Choice({ name, label, options }: { name: keyof Booking; label: string; options: string[] }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={name} required defaultValue="">
        <option value="" disabled>
          {f.choose}
        </option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </div>
  );
}

function Text({ name, label, type = "text", required = true, auto }: { name: keyof Booking; label: string; type?: string; required?: boolean; auto?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={name} type={type} required={required} autoComplete={auto} maxLength={200} />
    </div>
  );
}

export function Book({ to }: { to: string }) {
  const open = bookingsOpen(to);
  const [draft, setDraft] = useState<{ href: string; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const notesId = useId();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    // Nothing is submitted anywhere: the answers become an email draft.
    e.preventDefault();
    if (!open) return;
    const data = new FormData(e.currentTarget);
    const get = (k: keyof Booking) => String(data.get(k) ?? "");
    const b: Booking = { name: get("name"), email: get("email"), company: get("company"), role: get("role"), kind: get("kind"), users: get("users"), when: get("when"), notes: get("notes") };
    const { subject, body } = bookingText(b);
    setDraft({ href: bookingMailto(to, b), text: `To: ${to}\nSubject: ${subject}\n\n${body}` });
    setCopied(false);
    requestAnimationFrame(() => document.getElementById("draft-title")?.focus());
  };

  return (
    <Shell here="book">
      <section className="hero" aria-labelledby="page-title">
        <p className="kicker">{s.title}</p>
        <h1 id="page-title">{s.headline}</h1>
        <p className="lede">{s.lede}</p>
      </section>

      {!open && (
        <p className="note warn" role="status">
          <strong>{s.closed}</strong>
        </p>
      )}

      <form className="book-form" onSubmit={submit} aria-labelledby="page-title">
        <fieldset disabled={!open}>
          <p className="private">
            <strong>{s.noData}</strong>
          </p>
          <div className="form-grid">
            <Text name="name" label={f.name} auto="name" />
            <Text name="email" label={f.email} type="email" auto="email" />
            <Text name="company" label={f.company} auto="organization" />
            <Text name="role" label={f.role} required={false} auto="organization-title" />
            <Choice name="kind" label={f.kind} options={f.kinds} />
            <Choice name="users" label={f.users} options={f.sizes} />
            <Choice name="when" label={f.when} options={f.whens} />
          </div>
          <div className="field">
            <label htmlFor={notesId}>{f.notes}</label>
            <textarea id={notesId} name="notes" rows={4} maxLength={MAX_NOTES} />
          </div>
          <label className="check">
            <input type="checkbox" name="right" required />
            <span>{f.right}</span>
          </label>
          <button type="submit" className="btn primary">
            {s.submit}
          </button>
        </fieldset>
      </form>

      {draft && (
        <section className="draft" aria-labelledby="draft-title">
          <h2 id="draft-title" tabIndex={-1}>
            {s.readyTitle}
          </h2>
          <p>{s.ready(to)}</p>
          <div className="row">
            <a className="btn primary" href={draft.href}>
              {s.open}
            </a>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(draft.text).then(() => setCopied(true));
              }}
            >
              {copied ? s.copied : s.copy}
            </button>
          </div>
          <div className="field">
            <label htmlFor="draft-text">{s.textLabel}</label>
            <textarea id="draft-text" readOnly value={draft.text} rows={14} />
          </div>
        </section>
      )}
    </Shell>
  );
}

mount(<Book to={CONTACT_EMAIL} />);
