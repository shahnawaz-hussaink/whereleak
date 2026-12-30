// Bundles the CLI and the engine into one file for `npx whereleak`, and the
// GitHub Action into action/index.mjs at the repo root (committed, because
// Actions run straight from the repository).
import { build } from "esbuild";

const common = { bundle: true, platform: "node", format: "esm", legalComments: "none" };

await build({ ...common, entryPoints: ["src/main.ts"], target: "node20", outfile: "dist/cli.js", banner: { js: "#!/usr/bin/env node" } });
await build({
  ...common,
  entryPoints: ["src/action-main.ts"],
  target: "node24",
  outfile: "../../action/index.mjs",
  banner: { js: "// Built by packages/cli/build.mjs from packages/cli/src/action.ts. Do not edit; run `pnpm build`." },
});
