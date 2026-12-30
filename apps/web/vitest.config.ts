import { defineConfig } from "vitest/config";

/** Unit tests for the page code (browser tests live in e2e/ and run with Playwright). */
export default defineConfig({
  test: { name: "web", include: ["src/**/*.test.ts"], environment: "node" },
});
