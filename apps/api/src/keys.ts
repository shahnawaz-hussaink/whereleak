import { createHash, randomBytes, randomUUID } from "node:crypto";

/** API keys look like wl_<43 random characters>. Only their SHA-256 is stored. */
export const KEY_PREFIX = "wl_";

export function newKey(): string {
  return KEY_PREFIX + randomBytes(32).toString("base64url");
}

export function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/** A short, non-secret hint shown in listings, e.g. "wl_Ab3d…". */
export const keyHint = (key: string) => key.slice(0, 7) + "…";

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, "")}`;
