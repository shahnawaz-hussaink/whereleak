import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/coverage/**", "**/fixtures/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["**/*.ts"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // Tooling, tests and the CLI run in Node.
    files: ["packages/cli/**", "packages/sample/**", "**/test/**", "**/scripts/**", "*.config.*"],
    languageOptions: { globals: globals.node },
  },
  {
    // The engine must stay pure: no browser or Node APIs, so it runs the same
    // in a Web Worker, the CLI and the API server.
    files: ["packages/engine/src/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["node:*", "fs", "path", "os", "crypto", "stream", "buffer"] }],
      "no-restricted-globals": ["error", "window", "document", "navigator", "fetch", "XMLHttpRequest",
        "localStorage", "sessionStorage", "process", "require", "Buffer", "self", "postMessage",
        "TextDecoder", "TextEncoder", "setTimeout", "setInterval"],
    },
  },
);
