import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config";
import { PLANS } from "../src/plans";
import { returnSignatureValid, signatureMatches, webhookSignatureValid } from "../src/razorpay";
import { SECRETS, makeApp, returnQuery, signWebhook, webhookBody, type TestApp } from "./helpers";

async function newLink(t: TestApp, plan = "business", email = "ops@example.com") {
  const r = await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan, email } });
  expect(r.statusCode).toBe(200);
  const linkId = r.json().url.split("/").at(-1) as string;
  return { linkId, referenceId: t.store.payment(linkId)!.referenceId, body: r.json() };
}

const keyFrom = (html: string) => html.match(/<code>(wl_[A-Za-z0-9_-]{43})<\/code>/)?.[1];

describe("test mode only", () => {
  it("refuses live or partial Razorpay settings", () => {
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(ConfigError);
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "abc", RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" })).toThrow(/test keys/);
    expect(() => loadConfig({ RAZORPAY_KEY_ID: "rzp_test_abc" })).toThrow(/together/);
    expect(loadConfig({}).razorpay).toBeNull();
    expect(loadConfig({ ...{ RAZORPAY_KEY_ID: SECRETS.keyId, RAZORPAY_KEY_SECRET: "s", RAZORPAY_WEBHOOK_SECRET: "w" } }).razorpay?.keyId).toBe(SECRETS.keyId);
  });

  it("says payments aren't set up when there are no keys", async () => {
    const t = await makeApp({ payments: false });
    expect((await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan: "check", email: "a@example.com" } })).statusCode).toBe(503);
    expect((await t.app.inject({ method: "POST", url: "/v1/billing/webhook", headers: { "content-type": "application/json" }, payload: "{}" })).statusCode).toBe(503);
    await t.app.close();
  });
});

describe("signatures (as in Razorpay's SDK)", () => {
  it("checks the return signature over link|reference|status|payment with the key secret", () => {
    const q = returnQuery("plink_1", "ref_1");
    expect(returnSignatureValid(SECRETS.keySecret, q)).toBe(true);
    expect(returnSignatureValid("other-secret", q)).toBe(false);
    expect(returnSignatureValid(SECRETS.keySecret, { ...q, razorpay_payment_link_status: "created" })).toBe(false);
    expect(returnSignatureValid(SECRETS.keySecret, { ...q, razorpay_signature: undefined })).toBe(false);
  });

  it("checks the webhook signature over the raw body, and fails closed on an empty secret", () => {
    const body = '{"a":1}';
    expect(webhookSignatureValid(SECRETS.webhookSecret, body, signWebhook(body))).toBe(true);
    expect(webhookSignatureValid(SECRETS.webhookSecret, '{"a": 1}', signWebhook(body))).toBe(false);
    expect(signatureMatches("", body, signWebhook(body, ""))).toBe(false);
  });
});

describe("paying with a Payment Link", () => {
  it("creates a link for a valid plan and email, and stores the payment", async () => {
    const t = await makeApp();
    const { linkId, body } = await newLink(t, "check", "Ops@Example.com");
    expect(body).toMatchObject({ plan: "check", amountPaise: PLANS.check.amountPaise });
    const p = t.store.payment(linkId)!;
    expect(p).toMatchObject({ plan: "check", email: "ops@example.com", status: "created", amountPaise: 1_500_000 });
    expect(p.referenceId.length).toBeLessThanOrEqual(40);
    expect(t.links.links.get(linkId)!.amount).toBe(1_500_000);
    for (const bad of [{ plan: "gold", email: "a@example.com" }, { plan: "check", email: "nope" }, {}])
      expect((await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: bad })).statusCode).toBe(400);
    await t.app.close();
  });

  it("limits how many links one address can make in an hour", async () => {
    const t = await makeApp();
    for (let i = 0; i < 10; i++) await newLink(t);
    expect((await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan: "check", email: "a@example.com" } })).statusCode).toBe(429);
    t.clock.t += 3_600_001;
    expect((await t.app.inject({ method: "POST", url: "/v1/billing/links", payload: { plan: "check", email: "a@example.com" } })).statusCode).toBe(200);
    await t.app.close();
  });

  it("after paying, the return page shows a working API key once", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "business");
    t.links.pay(linkId);
    const r = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId) });
    expect(r.statusCode).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
    const key = keyFrom(r.body)!;
    expect(key).toBeDefined();
    expect(r.body).toMatch(/shown only once/);

    const acct = await t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization: `Bearer ${key}` } });
    expect(acct.statusCode).toBe(200);
    expect(acct.json().plan).toBe("business");

    const again = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId) });
    expect(again.statusCode).toBe(200);
    expect(keyFrom(again.body)).toBeUndefined();
    expect(again.body).toMatch(/existing API key/);
    expect(t.store.dump()).not.toContain(key);
    await t.app.close();
  });

  it("doesn't trust a forged or premature return", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t);
    const forged = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId, "paid", "pay_x", "wrong-secret") });
    expect(forged.statusCode).toBe(400);
    // Correctly signed, but Razorpay doesn't show it as paid yet.
    const early = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId) });
    expect(early.statusCode).toBe(402);
    // Paid too little.
    t.links.pay(linkId, 100);
    expect((await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId) })).statusCode).toBe(402);
    expect(t.store.payment(linkId)!.status).toBe("created");
    const unknown = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery("plink_nope", "ref") });
    expect(unknown.statusCode).toBe(404);
    await t.app.close();
  });
});

describe("webhook", () => {
  const post = (t: TestApp, body: string, headers: Record<string, string> = {}) =>
    t.app.inject({ method: "POST", url: "/v1/billing/webhook", headers: { "content-type": "application/json", "x-razorpay-signature": signWebhook(body), ...headers }, payload: body });

  it("activates the account on payment_link.paid; the key is then shown on the return page", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "check", "check@example.com");
    const r = await post(t, webhookBody(linkId, referenceId, PLANS.check.amountPaise), { "x-razorpay-event-id": "evt_1" });
    expect(r.statusCode).toBe(200);
    expect(t.store.payment(linkId)!.status).toBe("paid");
    expect(t.store.accountByEmail("check@example.com")!.plan).toBe("check");

    t.links.pay(linkId);
    const page = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(linkId, referenceId) });
    expect(keyFrom(page.body)).toBeDefined();
    await t.app.close();
  });

  it("rejects a bad signature and ignores repeats, low amounts and other events", async () => {
    const t = await makeApp();
    const { linkId, referenceId } = await newLink(t, "business", "b@example.com");
    const body = webhookBody(linkId, referenceId, PLANS.business.amountPaise);
    expect((await post(t, body, { "x-razorpay-signature": "0".repeat(64) })).statusCode).toBe(400);
    expect((await post(t, webhookBody(linkId, referenceId, 100))).statusCode).toBe(200);
    expect(t.store.payment(linkId)!.status).toBe("created");
    expect((await post(t, JSON.stringify({ event: "payment.captured", payload: {} }))).statusCode).toBe(200);

    expect((await post(t, body, { "x-razorpay-event-id": "evt_9" })).statusCode).toBe(200);
    const until = t.store.accountByEmail("b@example.com")!.paidUntil;
    const dup = await post(t, body, { "x-razorpay-event-id": "evt_9" });
    expect(dup.json().duplicate).toBe(true);
    // Even a new event id for the same payment adds access only once.
    await post(t, body, { "x-razorpay-event-id": "evt_10" });
    expect(t.store.accountByEmail("b@example.com")!.paidUntil).toBe(until);
    await t.app.close();
  });

  it("a second month's payment extends access without a new key", async () => {
    const t = await makeApp();
    const first = await newLink(t, "business", "renew@example.com");
    t.links.pay(first.linkId);
    const page = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(first.linkId, first.referenceId) });
    const key = keyFrom(page.body)!;
    const until = t.store.accountByEmail("renew@example.com")!.paidUntil;

    const second = await newLink(t, "business", "renew@example.com");
    await post(t, webhookBody(second.linkId, second.referenceId, PLANS.business.amountPaise));
    expect(t.store.accountByEmail("renew@example.com")!.paidUntil).toBe(until + PLANS.business.days * 86_400_000);
    t.links.pay(second.linkId);
    const page2 = await t.app.inject({ method: "GET", url: "/billing/return", query: returnQuery(second.linkId, second.referenceId, "paid", "pay_2") });
    expect(keyFrom(page2.body)).toBeUndefined();
    expect((await t.app.inject({ method: "GET", url: "/v1/account", headers: { authorization: `Bearer ${key}` } })).statusCode).toBe(200);
    await t.app.close();
  });
});
