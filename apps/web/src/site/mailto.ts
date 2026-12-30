/**
 * Builds the "Book a check" email as a mailto: link. Nothing is sent from the
 * page: the person's own email app opens with the draft, and they send it.
 */
import { site } from "../strings/site";

export interface Booking {
  name: string;
  email: string;
  company: string;
  role: string;
  kind: string;
  users: string;
  when: string;
  notes: string;
}

/** Longest a free-text answer may be; keeps the link well inside what email apps accept. */
export const MAX_NOTES = 1000;

/** A plain address a mailto: link can carry: one @, a dot in the domain, no spaces or separators. */
export function isAddress(a: string): boolean {
  return a.length <= 254 && /^[^\s@<>()[\]\\,;:"?&#%]+@[^\s@<>()[\]\\,;:"?&#%]+\.[^\s@<>()[\]\\,;:"?&#%.]{2,}$/.test(a);
}

/** Bookings are open only when a valid address is configured. */
export const bookingsOpen = (to: string): boolean => isAddress(to);

/** Lone surrogates become U+FFFD, so the text can always be URL-encoded. */
const wellFormed = (s: string) => s.replace(/\p{Cs}/gu, "\uFFFD");
/** The first `n` characters, never splitting an emoji or other two-part character. */
const cut = (s: string, n: number) => Array.from(s).slice(0, n).join("");

/** One line, trimmed, with control characters removed (so nothing can add headers or lines). */
const line = (s: string) => cut(wellFormed(s).replace(/\p{Cc}+/gu, " ").trim(), 200);

export function bookingText(b: Booking): { subject: string; body: string } {
  const clean: Booking = {
    name: line(b.name),
    email: line(b.email),
    company: line(b.company),
    role: line(b.role),
    kind: line(b.kind),
    users: line(b.users),
    when: line(b.when),
    notes: cut(wellFormed(b.notes).replace(/\r\n?/g, "\n").replace(/[^\P{Cc}\n]+/gu, " ").trim(), MAX_NOTES),
  };
  return { subject: site.book.subject(clean.company), body: site.book.body(clean) };
}

/** The mailto: link, encoded per RFC 6068 (line breaks as CRLF). */
export function bookingMailto(to: string, b: Booking): string {
  if (!isAddress(to)) throw new Error("No valid booking address is set.");
  const { subject, body } = bookingText(b);
  const enc = (s: string) => encodeURIComponent(s.replace(/\n/g, "\r\n"));
  return `mailto:${to}?subject=${enc(subject)}&body=${enc(body)}`;
}
