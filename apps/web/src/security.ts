/** Security policy and Cloudflare headers for the site. Used by vite.config.ts at build time and by the tiles Worker. */
import { tilesConnectSrc } from "./map/tiles";

/**
 * A strict Content-Security-Policy for built pages: no outside connections at
 * all, except the street-map tile host when one is configured (and even then
 * only used after the person agrees). Tiles on this site itself allow 'self'.
 * Not applied to the dev server, whose hot-reload needs inline scripts.
 */
export function contentSecurityPolicy(tilesUrl: string | undefined): string {
  const tiles = tilesUrl ? tilesConnectSrc(tilesUrl) : "";
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${tiles || "'none'"}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

/** Headers for every response from this site, pages or map tiles; the policy is added per kind. */
export const SITE_HEADERS: Readonly<Record<string, string>> = {
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "accelerometer=(), browsing-topics=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()",
};

/**
 * Cloudflare's _headers file: the same policy as each page's <meta> tag, plus
 * what only a real header can do (frame-ancestors, HSTS and the rest).
 *
 * No long cache on /assets/: Cloudflare would send it on a 404 too, so a file
 * missing for a moment (during a deploy, or after a rollback) could stay
 * broken in a browser for a year. Cloudflare's default (revalidate, answered
 * with a small 304) costs one round-trip and can't get stuck.
 */
export function headersFile(policy: string): string {
  const all = { "Content-Security-Policy": `${policy}; frame-ancestors 'none'`, ...SITE_HEADERS };
  const lines = ["/*", ...Object.entries(all).map(([k, v]) => `  ${k}: ${v}`)];
  return lines.join("\n") + "\n";
}
