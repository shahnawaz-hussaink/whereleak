/** Edge and failure cases for the "Book a check" mailto builder (mailto.ts). */
import { describe, expect, it } from "vitest";
import { MAX_NOTES, bookingMailto, bookingText, bookingsOpen, isAddress, type Booking } from "./mailto";

const TO = "bookings@example.com";
const b: Booking = {
  name: "Asha Rao",
  email: "asha@example.com",
  company: "Example Co",
  role: "CTO",
  kind: "Delivery or quick commerce",
  users: "Under 10,000",
  when: "Within a month",
  notes: "",
};

const parse = (url: string) => {
  const u = new URL(url);
  return { u, to: decodeURIComponent(u.pathname), subject: u.searchParams.get("subject")!, body: u.searchParams.get("body")! };
};
/** Every percent-escape in the query must be a valid one and the query must hold only URI-safe ASCII. */
const strictlyEncoded = (url: string) => {
  const q = url.slice(url.indexOf("?") + 1);
  expect(q).toMatch(/^[A-Za-z0-9\-_.!~*'()%=&]*$/);
  expect(q.match(/%(?![0-9A-F]{2})/g)).toBeNull();
};

describe("isAddress edge cases", () => {
  it("rejects addresses longer than 254 characters and accepts one at exactly 254", () => {
    const domain = "@example.com";
    const at254 = "a".repeat(254 - domain.length) + domain;
    expect(at254.length).toBe(254);
    expect(isAddress(at254)).toBe(true);
    expect(isAddress("a" + at254)).toBe(false);
  });

  it("rejects anything that could break out of the mailto: path", () => {
    for (const bad of [
      "a@example.com&body=x",
      "a@example.com#frag",
      "a%40b@example.com",
      "a@example.com\r\nBcc: x@y.com",
      "a@example.com\n",
      " a@example.com",
      "a@example.com ",
      "a\t@example.com",
      "<a@example.com>",
      "a@example.com;b@example.com",
      "\"a\"@example.com",
      "a@example.",
      "@example.com",
      "a@",
    ])
      expect(isAddress(bad), JSON.stringify(bad)).toBe(false);
  });

  it("bookingsOpen follows isAddress and bookingMailto refuses every invalid address", () => {
    for (const to of ["", "nobody", "a@example.com?cc=x@y.com", "a@example.com&body=x"]) {
      expect(bookingsOpen(to), to).toBe(false);
      expect(() => bookingMailto(to, b), to).toThrow("No valid booking address is set.");
    }
  });
});

describe("bookingText / bookingMailto edge cases", () => {
  it("unicode names (Hindi, emoji, combining marks) round-trip through the URL unchanged", () => {
    const u = { ...b, name: "आशा राव 👩🏽‍💻", company: "डिलीवरी 🚚 Café", notes: "नमस्ते 🙏 ñ é" };
    const url = bookingMailto(TO, u);
    strictlyEncoded(url);
    const m = parse(url);
    expect(m.subject).toBe("Location leak check: डिलीवरी 🚚 Café");
    expect(m.body).toContain("Name: आशा राव 👩🏽‍💻");
    expect(m.body).toContain("Notes: नमस्ते 🙏 ñ é");
    expect(m.body.endsWith("Thanks,\r\nआशा राव 👩🏽‍💻")).toBe(true);
  });

  it("an empty optional role shows '-', and so does a role of only whitespace or control characters", () => {
    for (const role of ["", "   ", "\t\r\n", "\u0000\u0007"]) {
      expect(bookingText({ ...b, role }).body, JSON.stringify(role)).toContain("Role: -\n");
    }
  });

  it("empty notes (or only whitespace) show 'Notes: -'", () => {
    for (const notes of ["", "   ", "\n\n\r\n", "\t"]) expect(bookingText({ ...b, notes }).body, JSON.stringify(notes)).toContain("Notes: -\n");
  });

  it("percent signs, # and other URL specials in notes and company are encoded and decode back", () => {
    const u = { ...b, company: "100% #1 Co?&=+/", notes: "Mask 50%? #hash &cc=x@y.com %0D%0ABcc: a@b.com +plus" };
    const url = bookingMailto(TO, u);
    strictlyEncoded(url);
    expect(url).not.toContain("#");
    expect(url.split("?")).toHaveLength(2);
    expect(url).toContain("%25");
    expect(url).toContain("%23");
    const m = parse(url);
    expect([...m.u.searchParams.keys()].sort()).toEqual(["body", "subject"]);
    expect(m.u.hash).toBe("");
    expect(m.subject).toBe("Location leak check: 100% #1 Co?&=+/");
    // The literal "%0D%0A" typed by the person stays as text: it is not decoded into a line break.
    expect(m.body).toContain("Notes: Mask 50%? #hash &cc=x@y.com %0D%0ABcc: a@b.com +plus");
  });

  it("a '+' is encoded as %2B, so mail apps that read '+' as space keep it", () => {
    const url = bookingMailto(TO, { ...b, company: "A+B" });
    expect(url).toContain("A%2BB");
  });

  it("every line break in the body is CRLF in the link, with no bare LF or CR", () => {
    const url = bookingMailto(TO, { ...b, notes: "one\ntwo\r\nthree\rfour" });
    const body = decodeURIComponent(url.slice(url.indexOf("&body=") + 6));
    expect(body.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(body).toContain("Notes: one\r\ntwo\r\nthree\r\nfour");
  });

  it("single-line fields are trimmed and cut to 200 characters", () => {
    const long = "  " + "c".repeat(500) + "  ";
    const t = bookingText({ ...b, name: long, company: long, role: long, kind: long, users: long, when: long, email: long });
    expect(t.subject).toBe("Location leak check: " + "c".repeat(200));
    for (const label of ["Name", "Work email", "Company", "Role", "Location data", "Users covered", "Timing"])
      expect(t.body, label).toContain(`${label}: ${"c".repeat(200)}\n`);
    expect(t.body).not.toContain("c".repeat(201));
  });

  it("notes are capped at MAX_NOTES characters after trimming, with line breaks kept", () => {
    const notes = "   " + "ab\n".repeat(1000) + "   ";
    const out = bookingText({ ...b, notes }).body.match(/Notes: ([\s\S]*?)\n\nWe confirm/)![1]!;
    expect(out.length).toBe(MAX_NOTES);
    expect(out.startsWith("ab\nab")).toBe(true);
  });

  it("notes of exactly MAX_NOTES characters are kept whole", () => {
    const notes = "y".repeat(MAX_NOTES);
    expect(bookingText({ ...b, notes }).body).toContain(`Notes: ${notes}\n`);
  });

  it("tab and other control characters in notes become spaces; newlines are kept", () => {
    const t = bookingText({ ...b, notes: "a\tb\u0000c\u0007d\u001be\u007ff\u0085g\nh" }).body;
    expect(t).toContain("Notes: a b c d e f g\nh\n");
    // No control character survives except newlines (covers \t, \u0000, \u0007, \u001b, \u007f, \u0085).
    expect(t).not.toMatch(/[^\P{Cc}\n]/u);
  });

  it("tabs in single-line fields become spaces and runs of control characters collapse to one space", () => {
    expect(bookingText({ ...b, company: "A\t\t\tB" }).subject).toBe("Location leak check: A B");
  });

  it("the subject never carries a line break, whatever is typed in the company field", () => {
    for (const company of ["X\nBcc: e@x.com", "X\rBcc: e@x.com", "X\u0085Bcc: e@x.com", "X%0d%0aBcc: e@x.com"]) {
      const m = parse(bookingMailto(TO, { ...b, company }));
      expect(m.subject, JSON.stringify(company)).not.toMatch(/[\r\n\u0085]/);
      expect([...m.u.searchParams.keys()].sort()).toEqual(["body", "subject"]);
    }
  });

  it("does not throw when the 200-character cut lands inside an emoji in a single-line field", () => {
    // 199 ASCII characters, then a 2-code-unit emoji: slice(0, 200) splits the surrogate pair.
    const company = "c".repeat(199) + "🚚";
    expect(() => bookingMailto(TO, { ...b, company })).not.toThrow();
  });

  it("does not throw when the MAX_NOTES cut lands inside an emoji in the notes", () => {
    const notes = "n".repeat(MAX_NOTES - 1) + "🙏";
    expect(() => bookingMailto(TO, { ...b, notes })).not.toThrow();
  });

  it("does not throw on a lone surrogate typed or pasted into a field", () => {
    expect(() => bookingMailto(TO, { ...b, notes: "broken \uD83D here" })).not.toThrow();
  });

  it("a long, fully filled booking stays a reasonable length for mail apps", () => {
    const big = "é".repeat(500);
    const url = bookingMailto(TO, { name: big, email: big, company: big, role: big, kind: big, users: big, when: big, notes: "é".repeat(5000) });
    // 9 single-line fields (company twice, name twice) x 200 + 1000 notes, each é = 6 encoded chars, plus template.
    expect(url.length).toBeLessThan(20_000);
  });
});
