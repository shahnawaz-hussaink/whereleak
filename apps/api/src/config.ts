/**
 * Settings, from environment variables. Payments are test mode only: a
 * Razorpay key that doesn't start with rzp_test_ is refused, until the owner
 * approves going live and this check is changed on purpose.
 */
export interface Config {
  port: number;
  host: string;
  /** SQLite file, or ":memory:". */
  databasePath: string;
  /** Where buyers return after paying, e.g. https://api.example.com (no trailing slash). */
  publicUrl: string;
  /** Largest upload per file, bytes. */
  maxUploadBytes: number;
  razorpay: { keyId: string; keySecret: string; webhookSecret: string } | null;
}

export class ConfigError extends Error {}

export const TEST_KEY_PREFIX = "rzp_test_";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const keyId = env.RAZORPAY_KEY_ID ?? "";
  const keySecret = env.RAZORPAY_KEY_SECRET ?? "";
  const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET ?? "";
  const anyRazorpay = keyId || keySecret || webhookSecret;
  if (anyRazorpay) {
    if (!keyId.startsWith(TEST_KEY_PREFIX))
      throw new ConfigError(`Only Razorpay test keys (${TEST_KEY_PREFIX}…) are accepted. Live payments stay off until the owner approves them.`);
    if (!keySecret || !webhookSecret) throw new ConfigError("Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together.");
  }
  const port = Number(env.PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError("PORT must be a port number.");
  const publicUrl = (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, "");
  if (!/^https?:\/\/[^/]+$/.test(publicUrl)) throw new ConfigError("PUBLIC_URL must look like https://api.example.com.");
  const maxMb = Number(env.MAX_UPLOAD_MB ?? 200);
  if (!Number.isFinite(maxMb) || maxMb <= 0 || maxMb > 2048) throw new ConfigError("MAX_UPLOAD_MB must be from 1 to 2048.");
  return {
    port,
    host: env.HOST ?? "127.0.0.1",
    databasePath: env.DATABASE_PATH ?? "whereleak-api.db",
    publicUrl,
    maxUploadBytes: Math.round(maxMb * 1024 * 1024),
    razorpay: anyRazorpay ? { keyId, keySecret, webhookSecret } : null,
  };
}
