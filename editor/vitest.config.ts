import { defineConfig } from "vitest/config";
export default defineConfig({
  // RESSOA: não herdar o postcss.config.js do app web na raiz do repositório.
  css: { postcss: {} },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: [".research/**", "node_modules/**", "dist/**"],
    testTimeout: 30000,
    hookTimeout: 30000,
    maxWorkers: 4,
  },
});
