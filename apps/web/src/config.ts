/**
 * Street-map tiles (a PMTiles file on this site's own storage). Empty means
 * not set up: the app then offers points-only maps, which need no network.
 */
export const TILES_URL: string = import.meta.env.VITE_TILES_URL ?? "";

/**
 * Where "Book a check" emails go. Empty means bookings aren't open on this
 * copy: the form is shown but disabled. Set VITE_CONTACT_EMAIL at build time.
 */
export const CONTACT_EMAIL: string = import.meta.env.VITE_CONTACT_EMAIL ?? "";
