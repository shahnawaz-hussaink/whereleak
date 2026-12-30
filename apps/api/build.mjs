// Bundles the API and the engine into one file. Fastify stays external (installed from package.json).
import { build } from "esbuild";

await build({
  entryPoints: ["src/server.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  outfile: "dist/server.js",
  packages: "external",
  alias: { "@whereleak/engine": "../../packages/engine/src/index.ts" },
  legalComments: "none",
});
