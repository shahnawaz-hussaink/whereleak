import { describe, expect, it } from "vitest";
import { MAX_NOTES, bookingMailto, bookingText, bookingsOpen, isAddress, type Booking } from "./mailto";

const b: Booking = {
  name: "Asha Rao",
  email: "asha@example.com",
  company: "Example Deliveries & Co",
  role: "CTO",
  kind: "Delivery or quick commerce",
  users: "100,000 to 1 million",
  when: "Within a month",
  notes: "We mask with 3 decimals.\nIs that enough?",
};

const parse = (url: string) => {
  const u = new URL(url);
  return { to: decodeURIComponent(u.pathname), subject: u.searchParams.get("subject")!, body: u.searchParams.get("body")! };
};

describe("booking address", () => {
  it("accepts ordinary addresses and rejects empty or odd ones", () => {
    expect(isAddress("bookings@example.com")).toBe(true);
    expect(isAddress("a.b+c@sub.example.in")).toBe(true);
    for (const bad of ["", "nobody", "a@b", "a b@example.com", "a@example.com?cc=x@y.com", "a@example.com,b@example.com", "a@@example.com", "a@example.c"])
      expect(isAddress(bad), bad).toBe(false);
  });

  it("bookings are closed when no address is set", () => {
    expect(bookingsOpen("")).toBe(false);
    expect(bookingsOpen("bookings@example.com")).toBe(true);
    expect(() => bookingMailto("", b)).toThrow();
  });
});

describe("booking email", () => {
  it("builds a mailto link with the answers in the subject and body", () => {
    const m = parse(bookingMailto("bookings@example.com", b));
    expect(m.to).toBe("bookings@example.com");
    expect(m.subject).toBe("Location leak check: Example Deliveries & Co");
    expect(m.body).toContain("Company: Example Deliveries & Co");
    expect(m.body).toContain("Users covered: 100,000 to 1 million");
    expect(m.body).toContain("Notes: We mask with 3 decimals.\r\nIs that enough?");
    expect(m.body).toContain("right to have it checked");
  });

  it("keeps the & in a company name from starting a new field", () => {
    const url = bookingMailto("bookings@example.com", b);
    // Exactly one raw "&": the one between subject and body. The company's own & is encoded.
    expect(url.match(/&/g)).toHaveLength(1);
    expect(url).toContain("%26");
    expect(new URL(url).searchParams.has(" Co")).toBe(false);
  });

  it("can't add headers or recipients through the answers", () => {
    const sneaky = { ...b, company: "X\r\nBcc: evil@example.com", name: "Y&cc=evil@example.com" };
    const url = bookingMailto("bookings@example.com", sneaky);
    const u = new URL(url);
    expect([...u.searchParams.keys()].sort()).toEqual(["body", "subject"]);
    expect(u.searchParams.get("subject")).not.toMatch(/[\r\n]/);
    expect(bookingText(sneaky).subject).toBe("Location leak check: X Bcc: evil@example.com");
  });

  it("caps long notes", () => {
    const { body } = bookingText({ ...b, notes: "x".repeat(5000) });
    expect(body).toContain("x".repeat(MAX_NOTES));
    expect(body).not.toContain("x".repeat(MAX_NOTES + 1));
  });
});
