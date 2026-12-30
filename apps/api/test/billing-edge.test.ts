/**
 * Edge and failure cases for the return page and the webhook.
 */
import { describe, expect, it, vi } from "vitest";
import { PLANS } from "../src/plans";
import { makeApp, returnQuery, signWebhook, webhookBody, type TestApp } from "./helpers";

const DAY = 86_400_000;
const keyFrom = (html: string) => html.match(/<code>(wl_[A-Za-z0-9_-]{43})<\/code>/)?.[1];
const accountCount = (t: TestApp) => Number((t.store.db.prepare("select count(*) n from accounts").get() as { n: number }).n);
const keyRows = (t: TestApp) => Number((t.store.db.prepare("select count(*) n from api_keys").get() as { n: number }).n);

async function newLink(t: TestApp, plan = "business", email = "ops@example.com") {
  const r = await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan, email } });
  expect(r.statusCode).toBe(200);
  const linkId = r.json().url.split("/").at(-1) as string;
  return { linkId, referenceId: t.store.payment(linkId)!.referenceId };
}

const post = (t: TestApp, body: string, headers: Record<string, string> = {}) =>
  t.app.inject({ method: "POST", url: "/v1/billing/webhook", headers: { "content-type": "application/json", "x-razorpay-signature": signWebhook(body), ...headers }, payload: body });

const returnPage = (t: TestApp, linkId: string, referenceId: string, paymentId = "pay_fake1") =>
  t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId, "paid", paymentId) });

describe("return page", () => {
  it("two concurrent returns for the same paid link show the key at most once", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.pay(linkId);
    const pages = await Promise.all([returnPage(t, linkId, referenceId), returnPage(t, linkId, referenceId)]);
    expect(pages.map((p) => p.statusCode)).toEqual([200, 200]);
    expect(pages.filter((p) => keyFrom(p.body)).length).toBe(1);
    expect(keyRows(t)).toBe(1);
    expect(accountCount(t)).toBe(1);
    await t.app.close();
  });

  it("five concurrent returns, with a slow Razorpay, still give one key and one grant of access", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.pay(linkId);
    const realFetch = t.links.fetch.bind(t.links);
    t.links.fetch = async (id: string) => {
      await new Promise((r) => setTimeout(r, 20));
      return realFetch(id);
    };
    const pages = await Promise.all(Array.from({ length: 5 }, () => returnPage(t, linkId, referenceId)));
    expect(pages.every((p) => p.statusCode === 200)).toBe(true);
    expect(pages.filter((p) => keyFrom(p.body)).length).toBe(1);
    expect(keyRows(t)).toBe(1);
    expect(t.store.accountByEmail("ops@example.com")!.paidUntil).toBe(t.clock.t + PLANS.business.days * DAY);
    await t.app.close();
  });

  it("a return page racing the webhook grants access once and shows one key", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.pay(linkId);
    const [page] = await Promise.all([
      returnPage(t, linkId, referenceId),
      post(t, webhookBody(linkId, referenceId, PLANS.business.amountPaise), { "x-razorpay-event-id": "evt_race" }),
    ]);
    expect(keyFrom(page.body)).toBeDefined();
    expect(keyRows(t)).toBe(1);
    expect(t.store.accountByEmail("ops@example.com")!.paidUntil).toBe(t.clock.t + PLANS.business.days * DAY);
    await t.app.close();
  });

  it("no key when Razorpay reports a different reference id for the link", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.pay(linkId);
    t.links.links.get(linkId)!.referenceId = "wlpay_someone_else";
    const r = await returnPage(t, linkId, referenceId);
    expect(r.statusCode).toBe(402);
    expect(keyFrom(r.body)).toBeUndefined();
    expect(t.store.payment(linkId)!.status).toBe("created");
    await t.app.close();
  });

  it("no key when Razorpay reports the link as paid but for less than the plan price", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.pay(linkId, PLANS.business.amountPaise - 1);
    const r = await returnPage(t, linkId, referenceId);
    expect(r.statusCode).toBe(402);
    expect(keyRows(t)).toBe(0);
    await t.app.close();
  });

  it("missing return parameters are 400, not 500", async () => {
    const t = await makeApp();
    for (const query of [{}, { razorpay_payment_link_id: "plink_x" }, { razorpay_signature: "abc" }] as Record<string, string>[]) {
      const r = await t.app.inject({ method: "GET", url: "/billing/return", query });
      expect(r.statusCode).toBe(400);
    }
    await t.app.close();
  });

  it("a Razorpay outage on the return page is a 5xx without a key, and access isn't granted", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    t.links.fetch = async () => {
      throw new Error("Razorpay answered 503");
    };
    const r = await returnPage(t, linkId, referenceId);
    expect(r.statusCode).toBeGreaterThanOrEqual(500);
    expect(r.body).not.toContain("Razorpay answered");
    expect(t.store.payment(linkId)!.status).toBe("created");
    await t.app.close();
  });
});

describe("webhook edge cases", () => {
  it("works without an event-id header, and a repeat still grants access once", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "noid@example.com");
    const body = webhookBody(linkId, referenceId, PLANS.check.amountPaise);
    const r = await post(t, body);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    const until = t.store.accountByEmail("noid@example.com")!.paidUntil;
    expect((await post(t, body)).statusCode).toBe(200);
    expect(t.store.accountByEmail("noid@example.com")!.paidUntil).toBe(until);
    expect(t.store.dump()).not.toMatch(/webhook_events.*noid/);
    await t.app.close();
  });

  it("an empty event-id header is treated as missing, not as an id", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "empty@example.com");
    const r = await post(t, webhookBody(linkId, referenceId, PLANS.check.amountPaise), { "x-razorpay-event-id": "" });
    expect(r.statusCode).toBe(200);
    expect(t.store.payment(linkId)!.status).toBe("paid");
    expect(Number((t.store.db.prepare("select count(*) n from webhook_events").get() as { n: number }).n)).toBe(0);
    await t.app.close();
  });

  it("a valid signature over malformed JSON is 400 and creates nothing", async () => {
    const t = await makeApp();
    for (const body of ["{not json", "", "{\"event\":", "\u0000"]) {
      const r = await post(t, body);
      expect(r.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(accountCount(t)).toBe(0);
    await t.app.close();
  });

  it("valid JSON that isn't an object (null, a number, an array) is not a 500", async () => {
    const t = await makeApp();
    for (const body of ["null", "42", "[]", '"payment_link.paid"']) {
      const r = await post(t, body);
      expect(r.statusCode, body).toBeLessThan(500);
    }
    expect(accountCount(t)).toBe(0);
    await t.app.close();
  });

  it("a paid event for an unknown link id is 200 and creates no account", async () => {
    const t = await makeApp();
    const r = await post(t, webhookBody("plink_unknown", "wlpay_unknown", 10_000_000), { "x-razorpay-event-id": "evt_u" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true });
    expect(accountCount(t)).toBe(0);
    await t.app.close();
  });

  it("does not activate on a mismatched reference id, a non-paid status or a missing entity", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "business", "m@example.com");
    const amount = PLANS.business.amountPaise;
    await post(t, webhookBody(linkId, "wlpay_wrong", amount));
    await post(t, webhookBody(linkId, referenceId, amount, "created"));
    await post(t, webhookBody(linkId, referenceId, amount, "PAID"));
    await post(t, JSON.stringify({ event: "payment_link.paid", payload: {} }));
    await post(t, JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: linkId, status: "paid", reference_id: referenceId } } } }));
    await post(t, JSON.stringify({ event: "payment_link.paid", payload: { payment_link: { entity: { id: linkId, status: "paid", reference_id: referenceId, amount_paid: "lots" } } } }));
    expect(t.store.payment(linkId)!.status).toBe("created");
    expect(accountCount(t)).toBe(0);
    await t.app.close();
  });

  it("accepts 'application/json; charset=utf-8'", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "cs@example.com");
    const r = await post(t, webhookBody(linkId, referenceId, PLANS.check.amountPaise), { "content-type": "application/json; charset=utf-8" });
    expect(r.statusCode).toBe(200);
    expect(t.store.payment(linkId)!.status).toBe("paid");
    await t.app.close();
  });

  it("refuses a missing signature header and a signature for a different body", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "sig@example.com");
    const body = webhookBody(linkId, referenceId, PLANS.check.amountPaise);
    const noSig = await t.app.inject({ method: "POST", url: "/v1/billing/webhook", headers: { "content-type": "application/json" }, payload: body });
    expect(noSig.statusCode).toBe(400);
    expect((await post(t, body, { "x-razorpay-signature": signWebhook(body + " ") })).statusCode).toBe(400);
    expect((await post(t, body, { "x-razorpay-signature": signWebhook(body).toUpperCase() })).statusCode).toBe(400);
    expect((await post(t, body, { "x-razorpay-signature": signWebhook(body, "wrong") })).statusCode).toBe(400);
    expect(t.store.payment(linkId)!.status).toBe("created");
    await t.app.close();
  });

  it("a bad-signature request does not burn its event id", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "burn@example.com");
    const body = webhookBody(linkId, referenceId, PLANS.check.amountPaise);
    await post(t, body, { "x-razorpay-signature": "0".repeat(64), "x-razorpay-event-id": "evt_b" });
    const real = await post(t, body, { "x-razorpay-event-id": "evt_b" });
    expect(real.json()).toEqual({ ok: true });
    expect(t.store.payment(linkId)!.status).toBe("paid");
    await t.app.close();
  });

  it("if granting access fails, Razorpay's retry with the same event id still grants it", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "retry@example.com");
    const body = webhookBody(linkId, referenceId, PLANS.check.amountPaise);
    const spy = vi.spyOn(t.store, "grant").mockImplementationOnce(() => {
      throw new Error("database is locked");
    });
    const first = await post(t, body, { "x-razorpay-event-id": "evt_retry" });
    expect(first.statusCode).toBe(500);
    expect(t.store.payment(linkId)!.status).toBe("created");
    spy.mockRestore();
    // Razorpay retries a failed delivery with the same event id.
    const retry = await post(t, body, { "x-razorpay-event-id": "evt_retry" });
    expect(retry.statusCode).toBe(200);
    expect(t.store.payment(linkId)!.status).toBe("paid");
    await t.app.close();
  });

  it("a body over the webhook limit is refused with a 4xx", async () => {
    const t = await makeApp();
    const body = JSON.stringify({ event: "x", pad: "a".repeat(300 * 1024) });
    const r = await post(t, body);
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(r.statusCode).toBeLessThan(500);
    await t.app.close();
  });
});

describe("plans across payments", () => {
  it("paying for 'check' during an active 'business' plan keeps 'business' and adds the days", async () => {
    const t = await makeApp();
    const biz = await newLink(t, "business", "up@example.com");
    await post(t, webhookBody(biz.linkId, biz.referenceId, PLANS.business.amountPaise));
    const afterBiz = t.store.accountByEmail("up@example.com")!;
    expect(afterBiz.plan).toBe("business");

    const chk = await newLink(t, "check", "up@example.com");
    await post(t, webhookBody(chk.linkId, chk.referenceId, PLANS.check.amountPaise));
    const after = t.store.accountByEmail("up@example.com")!;
    expect(after.plan).toBe("business");
    expect(after.paidUntil).toBe(afterBiz.paidUntil + PLANS.check.days * DAY);
    expect(accountCount(t)).toBe(1);
    await t.app.close();
  });

  it("the same downgrade check holds through the return page, with no second key", async () => {
    const t = await makeApp();
    const biz = await newLink(t, "business", "up2@example.com");
    t.links.pay(biz.linkId);
    const first = await returnPage(t, biz.linkId, biz.referenceId);
    const key = keyFrom(first.body)!;
    expect(key).toBeDefined();

    const chk = await newLink(t, "check", "up2@example.com");
    t.links.pay(chk.linkId);
    const second = await returnPage(t, chk.linkId, chk.referenceId, "pay_2");
    expect(second.statusCode).toBe(200);
    expect(keyFrom(second.body)).toBeUndefined();
    const acct = await t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization: `Bearer ${key}` } });
    expect(acct.json()).toMatchObject({ plan: "business", testsPerMonth: PLANS.business.testsPerMonth });
    await t.app.close();
  });

  it("paying for 'business' during an active 'check' plan upgrades it", async () => {
    const t = await makeApp();
    const chk = await newLink(t, "check", "c2b@example.com");
    await post(t, webhookBody(chk.linkId, chk.referenceId, PLANS.check.amountPaise));
    const biz = await newLink(t, "business", "c2b@example.com");
    await post(t, webhookBody(biz.linkId, biz.referenceId, PLANS.business.amountPaise));
    const a = t.store.accountByEmail("c2b@example.com")!;
    expect(a.plan).toBe("business");
    expect(a.paidUntil).toBe(t.clock.t + (PLANS.check.days + PLANS.business.days) * DAY);
    await t.app.close();
  });

  it("after a business plan has ended, a 'check' payment starts from now on the check plan", async () => {
    const t = await makeApp();
    const biz = await newLink(t, "business", "old@example.com");
    await post(t, webhookBody(biz.linkId, biz.referenceId, PLANS.business.amountPaise));
    t.clock.t += (PLANS.business.days + 5) * DAY;
    const chk = await newLink(t, "check", "old@example.com");
    await post(t, webhookBody(chk.linkId, chk.referenceId, PLANS.check.amountPaise));
    const a = t.store.accountByEmail("old@example.com")!;
    expect(a.plan).toBe("check");
    expect(a.paidUntil).toBe(t.clock.t + PLANS.check.days * DAY);
    await t.app.close();
  });

  it("an email differing only in case pays into the same account", async () => {
    const t = await makeApp();
    const a = await newLink(t, "check", "Case@Example.com");
    await post(t, webhookBody(a.linkId, a.referenceId, PLANS.check.amountPaise));
    const b = await newLink(t, "check", "case@EXAMPLE.com");
    await post(t, webhookBody(b.linkId, b.referenceId, PLANS.check.amountPaise));
    expect(accountCount(t)).toBe(1);
    await t.app.close();
  });
});

describe("payment link requests", () => {
  it("refuses odd bodies with 4xx: wrong types, a huge email, non-JSON", async () => {
    const t = await makeApp();
    const bad = [
      { plan: ["check"], email: "a@example.com" },
      { plan: "check", email: ["a@example.com"] },
      { plan: "check", email: `${"a".repeat(250)}@example.com` },
      { plan: "check", email: "a@b" },
      { plan: "check", email: "a@example.com\n" + "b@example.com" },
      { plan: "Check", email: "a@example.com" },
      { plan: "__proto__", email: "a@example.com" },
    ];
    for (const payload of bad) {
      const r = await t.app.inject({ method: "POST", url: "/v1/billing/links", payload });
      expect(r.statusCode, JSON.stringify(payload).slice(0, 60)).toBe(400);
    }
    const text = await t.app.inject({ method: "POST", url: "/v1/billing/links", headers: { "content-type": "application/json" }, payload: "{oops" });
    expect(text.statusCode).toBe(400);
    expect(t.links.links.size).toBe(0);
    await t.app.close();
  });

  it("a Razorpay failure while creating a link is a 5xx with no internal details, and stores nothing", async () => {
    const t = await makeApp();
    t.links.create = async () => {
      throw new Error("Razorpay answered 401 secret-detail");
    };
    const r = await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan: "check", email: "a@example.com" } });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain("secret-detail");
    expect(t.logs()).not.toContain("secret-detail");
    expect(Number((t.store.db.prepare("select count(*) n from payments").get() as { n: number }).n)).toBe(0);
    await t.app.close();
  });
});
