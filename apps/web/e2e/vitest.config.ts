import { defineConfig } from "vitest/config";

// Browser tests: a Vite dev server driven by Playwright. Separate from the unit tests so `pnpm test` stays fast.
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["**/*.e2e.ts"],
    globalSetup: ["./server.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
