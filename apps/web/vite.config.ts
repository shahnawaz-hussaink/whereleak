import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { contentSecurityPolicy, headersFile } from "./src/security";

function security(tilesUrl: string | undefined): Plugin {
  const policy = contentSecurityPolicy(tilesUrl);
  return {
    name: "whereleak-security",
    apply: "build",
    transformIndexHtml: () => [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" }],
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: headersFile(policy) });
      // Tile files are far over Cloudflare's 25 MiB per-file limit; on the real site they live on R2 (docs/maps.md).
      this.emitFile({ type: "asset", fileName: ".assetsignore", source: "tiles/\n" });
    },
  };
}

const page = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), security(env.VITE_TILES_URL)],
    worker: { format: "es" },
    // MapLibre (about 1 MB) is in its own chunk, loaded only for an opted-in street map.
    build: {
      target: "es2022",
      sourcemap: false,
      chunkSizeWarningLimit: 1100,
      // The checker, the static company pages and the 404 page. Each gets the same strict CSP.
      rollupOptions: {
        input: Object.fromEntries(["index", "business/index", "pricing/index", "book/index", "404"].map((p) => [p, page(`${p}.html`)])),
      },
    },
  };
});
