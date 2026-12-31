import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { tilesConnectSrc } from "./src/map/tiles";

/**
 * A strict Content-Security-Policy for built pages: no outside connections at
 * all, except the street-map tile host when one is configured (and even then
 * only used after the person agrees). Tiles on this site itself allow 'self'. Not applied to the dev server, whose
 * hot-reload needs inline scripts.
 */
function csp(tilesUrl: string | undefined): Plugin {
  const tiles = tilesUrl ? tilesConnectSrc(tilesUrl) : "";
  const policy = [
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
  return {
    name: "whereleak-csp",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
  };
}

const page = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), csp(env.VITE_TILES_URL)],
    worker: { format: "es" },
    // MapLibre (about 1 MB) is in its own chunk, loaded only for an opted-in street map.
    build: {
      target: "es2022",
      sourcemap: false,
      chunkSizeWarningLimit: 1100,
      // The checker, plus the static company pages. Each gets the same strict CSP.
      rollupOptions: {
        input: Object.fromEntries(["index", "business/index", "pricing/index", "book/index"].map((p) => [p, page(`${p}.html`)])),
      },
    },
  };
});
