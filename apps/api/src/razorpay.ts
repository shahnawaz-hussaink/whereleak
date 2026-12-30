/**
 * Razorpay Payment Links, test mode only. Signatures follow Razorpay's own
 * SDK (razorpay 2.9.9, utils/razorpay-utils.js): HMAC-SHA256, hex,
 * compared in constant time, and an empty secret always fails.
 *
 * - Return (callback) signature: link_id|reference_id|status|payment_id, keyed by the key secret.
 * - Webhook signature (X-Razorpay-Signature): the raw body, keyed by the webhook secret.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export interface CreatedLink {
  id: string;
  url: string;
}

export interface LinkState {
  id: string;
  status: string;
  amountPaid: number;
  referenceId: string;
}

/** The two calls the API makes. A fake implements this in tests. */
export interface PaymentLinks {
  create(input: { amountPaise: number; referenceId: string; description: string; email: string; callbackUrl: string }): Promise<CreatedLink>;
  fetch(id: string): Promise<LinkState>;
}

export function hmacHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message).digest("hex");
}

/** Constant-time check of a hex signature; false for an empty secret or a missing signature. */
export function signatureMatches(secret: string, message: string, signature: string | undefined): boolean {
  if (!secret || !signature) return false;
  const want = Buffer.from(hmacHex(secret, message), "utf8");
  const got = Buffer.from(signature, "utf8");
  return want.length === got.length && timingSafeEqual(want, got);
}

export interface ReturnParams {
  razorpay_payment_id?: string;
  razorpay_payment_link_id?: string;
  razorpay_payment_link_reference_id?: string;
  razorpay_payment_link_status?: string;
  razorpay_signature?: string;
}

export function returnSignatureValid(keySecret: string, q: ReturnParams): boolean {
  const { razorpay_payment_link_id: id, razorpay_payment_link_reference_id: ref, razorpay_payment_link_status: status, razorpay_payment_id: pay } = q;
  if (!id || ref === undefined || !status || !pay) return false;
  return signatureMatches(keySecret, `${id}|${ref}|${status}|${pay}`, q.razorpay_signature);
}

export const webhookSignatureValid = (webhookSecret: string, rawBody: string, signature: string | undefined) => signatureMatches(webhookSecret, rawBody, signature);

/** The real client: https://api.razorpay.com/v1/payment_links, HTTP Basic with the key id and secret. */
export class RazorpayLinks implements PaymentLinks {
  constructor(
    private readonly keyId: string,
    private readonly keySecret: string,
    private readonly base = "https://api.razorpay.com/v1",
  ) {}

  private async call(method: "GET" | "POST", path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        authorization: "Basic " + Buffer.from(`${this.keyId}:${this.keySecret}`).toString("base64"),
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) throw new Error(`Razorpay answered ${res.status}`);
    return json;
  }

  async create(i: { amountPaise: number; referenceId: string; description: string; email: string; callbackUrl: string }): Promise<CreatedLink> {
    const r = await this.call("POST", "/payment_links", {
      amount: i.amountPaise,
      currency: "INR",
      accept_partial: false,
      reference_id: i.referenceId,
      description: i.description,
      customer: { email: i.email },
      notify: { email: true, sms: false },
      callback_url: i.callbackUrl,
      callback_method: "get",
    });
    return { id: String(r.id), url: String(r.short_url) };
  }

  async fetch(id: string): Promise<LinkState> {
    const r = await this.call("GET", `/payment_links/${encodeURIComponent(id)}`);
    return { id: String(r.id), status: String(r.status), amountPaid: Number(r.amount_paid ?? 0), referenceId: String(r.reference_id ?? "") };
  }
}
