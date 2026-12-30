/**
 * The whereleak business API.
 *
 * Privacy rules this file keeps (and test/privacy.test.ts checks):
 * - Uploads are read as streams straight into the parser, in memory. They
 *   are never written to disk and are gone when the request ends.
 * - Only leak-test totals are stored: no coordinates, no user ids from the
 *   upload, no file names.
 * - Logs hold method, route, status and time. Never bodies, query strings,
 *   headers, file names or error details from parsing.
 * - Paid access is checked on the server before an upload is read.
 */
import multipart from "@fastify/multipart";
import { FormatError, Parser, ZoneResolver, leakSummary, leakTest, type ParseResult } from "@whereleak/engine";
import Fastify, { LogController, type FastifyHttpOptions, type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import type { Server } from "node:http";
import type { Writable } from "node:stream";
import type { Config } from "./config";
import type { Account, Store } from "./db";
import { hashKey, keyHint, newId, newKey } from "./keys";
import { PLANS, isPlanId, type PlanId } from "./plans";
import { returnSignatureValid, webhookSignatureValid, type PaymentLinks, type ReturnParams } from "./razorpay";
import { auditReport } from "./report";

/**
 * Fastify's own log lines can include URLs, request objects and error
 * messages. These overrides keep each one to a type name, so nothing from a
 * request (query strings, file names, parse errors) reaches the logs.
 */
class QuietLogs extends LogController {
  constructor() {
    super({ disableRequestLogging: true });
  }
  override routeNotFound(request: FastifyRequest): void {
    request.log.info({ method: request.method, route: "unmatched" }, "route not found");
  }
  override defaultErrorLog(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.error({ type: error?.name }, "request failed");
  }
  override streamError(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn({ type: error?.name }, "stream error");
  }
  override writeHeadError(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.warn({ type: error?.name }, "write head error");
  }
  override serializerError(error: Error, _request: FastifyRequest, reply: FastifyReply, metadata: { statusCode: number }): void {
    reply.log.error({ type: error?.name, status: metadata.statusCode }, "serializer error");
  }
  override onRequestAbortError(error: Error, _request: FastifyRequest, reply: FastifyReply): void {
    reply.log.error({ type: error?.name }, "abort hook failed");
  }
}

export interface Deps {
  config: Config;
  store: Store;
  /** Razorpay, or a fake in tests; null when payments aren't set up. */
  payments: PaymentLinks | null;
  now?: () => number;
  /** Where logs go (defaults to stdout). */
  logStream?: Writable;
  logLevel?: string;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

declare module "fastify" {
  interface FastifyRequest {
    account?: Account;
  }
}

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:".]{2,}$/;
const LINK_LIMIT_PER_HOUR = 10;

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const { config, store, payments } = deps;
  const now = deps.now ?? Date.now;

  const options: FastifyHttpOptions<Server> = {
    logger: {
      level: deps.logLevel ?? "info",
      ...(deps.logStream ? { stream: deps.logStream } : {}),
    },
    // Nothing about a request is logged automatically: see the onResponse hook and QuietLogs.
    logController: new QuietLogs(),
    bodyLimit: 64 * 1024,
    trustProxy: false,
  };
  const app = Fastify(options);

  await app.register(multipart, {
    limits: { fileSize: config.maxUploadBytes, files: 2, fields: 4, parts: 6, fieldSize: 1024 },
  });

  app.addHook("onResponse", async (req, reply) => {
    req.log.info({ method: req.method, route: req.routeOptions.url ?? "unmatched", status: reply.statusCode, ms: Math.round(reply.elapsedTime) }, "request");
  });

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
    if (!reply.hasHeader("cache-control")) reply.header("cache-control", "no-store");
    return payload;
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
    if (err instanceof FormatError) return reply.status(422).send({ error: "This doesn't look like location data whereleak can read." });
    if (err.code === "FST_REQ_FILE_TOO_LARGE" || err.code === "FST_FILES_LIMIT" || err.code === "FST_PARTS_LIMIT")
      return reply.status(413).send({ error: "The upload is too large." });
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) return reply.status(err.statusCode).send({ error: "The request isn't valid." });
    req.log.error({ type: err.name, code: err.code }, "unexpected error");
    return reply.status(500).send({ error: "Something went wrong on our side." });
  });

  // ------------------------------------------------------------------ auth

  /** Paid access, checked on the server: a valid key, an active plan, and quota left this month. */
  async function requireAccount(req: FastifyRequest): Promise<void> {
    // The scheme name is case-insensitive (RFC 7235).
    const key = /^bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
    const account = key ? store.accountByKeyHash(hashKey(key)) : null;
    if (!account) throw new HttpError(401, "Send a valid API key as: Authorization: Bearer wl_…");
    if (account.paidUntil <= now()) throw new HttpError(402, "This account's paid access has ended. Renew to continue.");
    req.account = account;
  }

  function quotaLeft(account: Account): void {
    if (store.testsThisMonth(account.id, now()) >= PLANS[account.plan].testsPerMonth)
      throw new HttpError(429, `This plan allows ${PLANS[account.plan].testsPerMonth} leak tests a month, and they've been used.`);
  }

  // ------------------------------------------------------------------ routes

  app.get("/health", async () => ({ ok: true }));

  app.get("/v1/account", { preHandler: requireAccount }, async (req) => {
    const a = req.account!;
    return {
      plan: a.plan,
      paidUntil: new Date(a.paidUntil).toISOString(),
      testsThisMonth: store.testsThisMonth(a.id, now()),
      testsPerMonth: PLANS[a.plan].testsPerMonth,
    };
  });

  app.post("/v1/leak-tests", { preHandler: requireAccount }, async (req, reply) => {
    const account = req.account!;
    quotaLeft(account);
    const q = req.query as { tz?: string; rows?: string };
    const tz = q.tz ?? "UTC";
    if (!ZoneResolver.isValid(tz)) throw new HttpError(400, "Unknown time zone. Use a name like Asia/Kolkata.");
    if (!req.isMultipart()) throw new HttpError(415, "Send the data as multipart/form-data, with a 'file' part and an optional 'original' part.");

    const parsed: Partial<Record<"file" | "original", ParseResult>> = {};
    for await (const part of req.parts()) {
      if (part.type !== "file") continue;
      const name = part.fieldname;
      if (name !== "file" && name !== "original") throw new HttpError(400, "Only 'file' and 'original' parts are accepted.");
      if (parsed[name]) throw new HttpError(400, `Send only one '${name}' part.`);
      // The file name only helps tell formats apart. It is never stored or logged.
      const parser = new Parser({ timeZone: tz, fileName: part.filename || "upload" });
      const decoder = new TextDecoder("utf-8");
      for await (const chunk of part.file) parser.push(decoder.decode(chunk as Buffer, { stream: true }));
      if (part.file.truncated) throw new HttpError(413, "The upload is too large.");
      parser.push(decoder.decode());
      parsed[name] = parser.finish();
    }
    if (!parsed.file) throw new HttpError(400, "Add the dataset as a 'file' part.");
    if (parsed.file.datasets.length === 0) throw new FormatError("not_location_data");

    const result = leakTest(parsed.file, parsed.original);
    const summary = leakSummary(result);
    const id = newId("lt");
    store.addLeakTest(id, account.id, summary, now());
    reply.status(201);
    return { id, ...summary, ...(q.rows === "1" ? { rows: result.rows } : {}) };
  });

  app.get("/v1/leak-tests/:id", { preHandler: requireAccount }, async (req) => {
    const t = store.leakTest((req.params as { id: string }).id, req.account!.id);
    if (!t) throw new HttpError(404, "No such leak test on this account.");
    return { id: t.id, createdAt: new Date(t.createdAt).toISOString(), ...(t.summary as object) };
  });

  app.get("/v1/leak-tests/:id/report", { preHandler: requireAccount }, async (req, reply) => {
    const t = store.leakTest((req.params as { id: string }).id, req.account!.id);
    if (!t) throw new HttpError(404, "No such leak test on this account.");
    return reply
      .type("text/html; charset=utf-8")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
      .send(auditReport(t.id, t.createdAt, t.summary as Parameters<typeof auditReport>[2]));
  });

  // ------------------------------------------------------------------ billing (Razorpay test mode)

  const linkAttempts = new Map<string, number[]>();

  app.post("/v1/billing/links", async (req) => {
    if (!payments || !config.razorpay) throw new HttpError(503, "Payments aren't set up on this server.");
    const attempts = (linkAttempts.get(req.ip) ?? []).filter((t) => t > now() - 3_600_000);
    if (attempts.length >= LINK_LIMIT_PER_HOUR) throw new HttpError(429, "Too many payment links from here. Try again in an hour.");
    linkAttempts.set(req.ip, [...attempts, now()]);

    const b = (req.body ?? {}) as { plan?: unknown; email?: unknown };
    if (!isPlanId(b.plan)) throw new HttpError(400, "Choose a plan: 'check' or 'business'.");
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, "Give a valid work email.");
    const plan = PLANS[b.plan];
    const referenceId = newId("wlpay");
    const link = await payments.create({
      amountPaise: plan.amountPaise,
      referenceId,
      description: `whereleak: ${plan.name}`,
      email,
      callbackUrl: `${config.publicUrl}/billing/return`,
    });
    store.addPayment({ linkId: link.id, referenceId, plan: plan.id, email, now: now() });
    return { url: link.url, plan: plan.id, amountPaise: plan.amountPaise };
  });

  /** Grant access for a confirmed payment. Safe to call twice: access is added once. */
  function activate(linkId: string): Account | null {
    const p = store.payment(linkId);
    if (!p) return null;
    return store.transaction(() => {
      const current = store.payment(linkId)!;
      if (current.status === "paid") return store.accountById(current.accountId!);
      const account = store.grant(newId("acct"), p.email, p.plan, PLANS[p.plan].days, now());
      store.markPaid(linkId, account.id, now());
      return account;
    });
  }

  app.get("/billing/return", async (req, reply) => {
    const page = (title: string, body: string, status = 200) =>
      reply
        .status(status)
        .type("text/html; charset=utf-8")
        .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'")
        .send(billingPage(title, body));
    if (!payments || !config.razorpay) return page("Payments aren't set up", "<p>This server doesn't take payments.</p>", 503);
    const q = req.query as ReturnParams;
    if (!returnSignatureValid(config.razorpay.keySecret, q)) return page("We couldn't confirm this payment", "<p>The payment details didn't check out. If you paid, write to us and we'll sort it out.</p>", 400);
    const linkId = q.razorpay_payment_link_id!;
    const p = store.payment(linkId);
    if (!p) return page("We couldn't find this payment", "<p>If you paid, write to us and we'll sort it out.</p>", 404);
    // Don't trust the redirect alone: ask Razorpay.
    const state = await payments.fetch(linkId);
    if (state.status !== "paid" || state.amountPaid < p.amountPaise || state.referenceId !== p.referenceId)
      return page("Payment not complete", "<p>Razorpay doesn't show this payment as complete yet. If money left your account, wait a few minutes and reload this page.</p>", 402);
    const account = activate(linkId)!;
    const until = new Date(account.paidUntil).toISOString().slice(0, 10);
    if (store.claimKeyShowing(linkId) && store.keyCount(account.id) === 0) {
      const key = newKey();
      store.addKey(hashKey(key), account.id, keyHint(key), now());
      return page(
        "Your API key",
        `<p>Payment received. Access runs until ${until}.</p><p>This is your API key. <strong>It is shown only once</strong>, and we keep only a scrambled copy, so save it now:</p><p><code>${key}</code></p><p>Use it as <code>Authorization: Bearer ${key.slice(0, 7)}…</code>. Test mode: no real money was taken.</p>`,
      );
    }
    return page("Payment received", `<p>Access runs until ${until}. Keep using your existing API key. If you've lost it, write to us.</p>`);
  });

  await app.register(async (scope) => {
    // The webhook signature covers the exact bytes Razorpay sent, so keep the body as a string.
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 256 * 1024 }, (_req, body, done) => done(null, body));
    scope.post("/v1/billing/webhook", async (req, reply) => {
      if (!config.razorpay) throw new HttpError(503, "Payments aren't set up on this server.");
      const raw = typeof req.body === "string" ? req.body : "";
      const sig = req.headers["x-razorpay-signature"];
      if (!webhookSignatureValid(config.razorpay.webhookSecret, raw, typeof sig === "string" ? sig : undefined)) throw new HttpError(400, "Bad signature.");
      const header = req.headers["x-razorpay-event-id"];
      const eventId = typeof header === "string" && header ? header : null;
      if (eventId && store.seenEvent(eventId)) return reply.send({ ok: true, duplicate: true });
      let event: { event?: string; payload?: { payment_link?: { entity?: { id?: string; status?: string; amount_paid?: number; reference_id?: string } } } };
      try {
        event = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "Bad JSON.");
      }
      if (typeof event !== "object" || event === null || Array.isArray(event)) throw new HttpError(400, "Expected a JSON object.");
      if (event.event === "payment_link.paid") {
        const e = event.payload?.payment_link?.entity;
        const p = e?.id ? store.payment(e.id) : null;
        if (p && e?.status === "paid" && Number(e.amount_paid ?? 0) >= p.amountPaise && e.reference_id === p.referenceId) activate(p.linkId);
      }
      // Recorded only after the event was handled, so a delivery that failed can be retried.
      if (eventId) store.recordEvent(eventId, now());
      return reply.send({ ok: true });
    });
  });

  return app;
}

function billingPage(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}: whereleak</title>
<style>body{font:17px/1.6 system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;background:#f7f4ec;color:#111}h1{font:900 2rem/1.1 Georgia,serif}code{background:#ffe500;padding:.1rem .3rem;word-break:break-all}</style>
</head><body><h1>${title}</h1>${body}</body></html>`;
}

export type { PlanId, FastifyReply };
