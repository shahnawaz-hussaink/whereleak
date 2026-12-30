import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Writable } from "node:stream";
import { buildApp } from "../src/app";
import { loadConfig, type Config } from "../src/config";
import { Store } from "../src/db";
import { hashKey, keyHint, newId, newKey } from "../src/keys";
import type { PlanId } from "../src/plans";
import { hmacHex, type LinkState, type PaymentLinks } from "../src/razorpay";

export const FIX = join(import.meta.dirname, "..", "..", "..", "packages", "sample", "fixtures");
export const fixture = (name: string) => readFileSync(join(FIX, name));

export const SECRETS = { keyId: "rzp_test_FAKE123", keySecret: "test-key-secret", webhookSecret: "test-webhook-secret" };

/** A stand-in for Razorpay: remembers links and lets a test mark them paid. */
export class FakeLinks implements PaymentLinks {
  links = new Map<string, LinkState & { amount: number; email: string }>();
  private n = 0;
  async create(i: { amountPaise: number; referenceId: string; email: string }) {
    const id = `plink_fake${++this.n}`;
    this.links.set(id, { id, status: "created", amountPaid: 0, referenceId: i.referenceId, amount: i.amountPaise, email: i.email });
    return { id, url: `https://rzp.example/${id}` };
  }
  async fetch(id: string): Promise<LinkState> {
    const l = this.links.get(id);
    if (!l) throw new Error("no such link");
    return { id: l.id, status: l.status, amountPaid: l.amountPaid, referenceId: l.referenceId };
  }
  pay(id: string, amount?: number) {
    const l = this.links.get(id)!;
    l.status = "paid";
    l.amountPaid = amount ?? l.amount;
  }
}

export interface TestApp {
  app: Awaited<ReturnType<typeof buildApp>>;
  store: Store;
  links: FakeLinks;
  logs: () => string;
  clock: { t: number };
  config: Config;
}

export async function makeApp(opts: { payments?: boolean; maxUploadMb?: number } = {}): Promise<TestApp> {
  const env: Record<string, string> = { DATABASE_PATH: ":memory:", PUBLIC_URL: "https://api.test", MAX_UPLOAD_MB: String(opts.maxUploadMb ?? 50) };
  if (opts.payments !== false) Object.assign(env, { RAZORPAY_KEY_ID: SECRETS.keyId, RAZORPAY_KEY_SECRET: SECRETS.keySecret, RAZORPAY_WEBHOOK_SECRET: SECRETS.webhookSecret });
  const config = loadConfig(env);
  const store = new Store(config.databasePath);
  const links = new FakeLinks();
  let out = "";
  const logStream = new Writable({
    write(chunk, _enc, done) {
      out += chunk.toString();
      done();
    },
  });
  const clock = { t: Date.UTC(2027, 0, 15) };
  const app = await buildApp({ config, store, payments: opts.payments === false ? null : links, now: () => clock.t, logStream, logLevel: "debug" });
  return { app, store, links, logs: () => out, clock, config };
}

/** An account with an API key, for tests that don't go through payment. */
export function account(t: TestApp, plan: PlanId = "business", days = 30, email = `ops-${Math.random().toString(36).slice(2)}@example.com`) {
  const a = t.store.grant(newId("acct"), email, plan, days, t.clock.t);
  const key = newKey();
  t.store.addKey(hashKey(key), a.id, keyHint(key), t.clock.t);
  return { account: a, key, auth: { authorization: `Bearer ${key}` } };
}

/** A multipart/form-data body, built the way a browser or curl would. */
export async function multipart(parts: { name: string; content: string | Buffer; filename?: string }[]) {
  const fd = new FormData();
  for (const p of parts) fd.append(p.name, new Blob([typeof p.content === "string" ? p.content : new Uint8Array(p.content)]), p.filename ?? `${p.name}.csv`);
  const r = new Request("http://local/", { method: "POST", body: fd });
  return { payload: Buffer.from(await r.arrayBuffer()), headers: { "content-type": r.headers.get("content-type")! } };
}

export const returnQuery = (linkId: string, referenceId: string, status = "paid", paymentId = "pay_fake1", secret = SECRETS.keySecret) => ({
  razorpay_payment_id: paymentId,
  razorpay_payment_link_id: linkId,
  razorpay_payment_link_reference_id: referenceId,
  razorpay_payment_link_status: status,
  razorpay_signature: hmacHex(secret, `${linkId}|${referenceId}|${status}|${paymentId}`),
});

export function webhookBody(linkId: string, referenceId: string, amountPaid: number, status = "paid") {
  return JSON.stringify({
    entity: "event",
    event: "payment_link.paid",
    payload: {
      payment_link: { entity: { id: linkId, reference_id: referenceId, status, amount: amountPaid, amount_paid: amountPaid } },
      payment: { entity: { id: "pay_fake1", status: "captured" } },
    },
  });
}

export const signWebhook = (body: string, secret = SECRETS.webhookSecret) => hmacHex(secret, body);
