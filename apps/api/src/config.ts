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
  const portText = env.PORT ?? "8787";
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port < 1 || port > 65535) throw new ConfigError("PORT must be a port number.");
  const publicUrl = publicOrigin(env.PUBLIC_URL ?? `http://localhost:${port}`);
  const maxMb = Number(env.MAX_UPLOAD_MB ?? 200);
  if (!Number.isFinite(maxMb) || maxMb <= 0 || maxMb > 2048) throw new ConfigError("MAX_UPLOAD_MB must be more than 0 and at most 2048.");
  return {
    port,
    host: env.HOST ?? "127.0.0.1",
    databasePath: env.DATABASE_PATH ?? "whereleak-api.db",
    publicUrl,
    maxUploadBytes: Math.round(maxMb * 1024 * 1024),
    razorpay: anyRazorpay ? { keyId, keySecret, webhookSecret } : null,
  };
}

/** PUBLIC_URL must be a bare http(s) origin: no path, query, fragment, credentials or spaces. */
function publicOrigin(raw: string): string {
  const text = raw.replace(/\/+$/, "");
  const bad = () => new ConfigError("PUBLIC_URL must look like https://api.example.com.");
  if (/\s/.test(text)) throw bad();
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    throw bad();
  }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || u.username || u.password || u.search || u.hash || u.pathname !== "/" || text !== u.origin) throw bad();
  return u.origin;
}
