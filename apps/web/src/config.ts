/**
 * Street-map tiles (a PMTiles file on this site's own storage). Empty means
 * not set up: the app then offers points-only maps, which need no network.
 */
export const TILES_URL: string = import.meta.env.VITE_TILES_URL ?? "";
