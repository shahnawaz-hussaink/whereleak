/**
 * Where the street-map tiles live. VITE_TILES_URL is either a full http(s)
 * address of a PMTiles file (for example on R2), or a path on this site
 * itself, such as /tiles/hyderabad.pmtiles. Used by the build (to allow that
 * one host in the Content-Security-Policy) and by the street map.
 */

const SELF_PROBE = "http://self.invalid";
/** One CSP host-source: scheme, a plain host name or bracketed IPv6 address, and an optional port. Nothing that could start a new token or directive. */
const HOST_SOURCE = /^https?:\/\/(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;

const bad = (tilesUrl: string, why: string) => new Error(`VITE_TILES_URL ${why}, not ${JSON.stringify(tilesUrl)}`);

/** The CSP connect-src source for the tiles: 'self' for a path on this site, else the file's origin. */
export function tilesConnectSrc(tilesUrl: string): string {
  const u = tilesUrl.trim();
  // The URL parser reads "\" as "/" and drops tabs and line breaks, so "/\evil.example" or
  // "/\t/evil.example" would look like a path here but resolve to another host.
  if (/[\\\p{Cc}]/u.test(u)) throw bad(tilesUrl, "must not contain backslashes or control characters");
  if (u.startsWith("/") && !u.startsWith("//")) {
    if (new URL(u, SELF_PROBE).origin !== SELF_PROBE) throw bad(tilesUrl, "must be a path on this site");
    return "'self'";
  }
  // "https:host/x" without "//" is an absolute address on its own but a relative path on an https page.
  if (!/^https?:\/\//i.test(u)) throw bad(tilesUrl, 'must be an http(s) address starting with "http://" or "https://", or a path starting with "/"');
  let parsed: URL;
  try {
    parsed = new URL(u);
  } catch {
    throw bad(tilesUrl, "must be a valid http(s) address");
  }
  if (parsed.username || parsed.password) throw new Error("VITE_TILES_URL must not contain a user name or password");
  // A decoded host can still hold ";" (from %3B) or "*", which would add a directive or allow every subdomain.
  if (!HOST_SOURCE.test(parsed.origin)) throw bad(tilesUrl, "must have a plain host name");
  return parsed.origin;
}

/** The full address of the tiles file, for MapLibre: a path is resolved against this page. */
export function tilesHref(tilesUrl: string, base: string): string {
  return new URL(tilesUrl.trim(), base).href;
}
