import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/support/oasis-terrain.ts"],
    allowOnly: false,
    passWithNoTests: false,
    testTimeout: 300_000,
    hookTimeout: 600_000,
  },
});
