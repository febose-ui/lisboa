import { defineConfig } from "vitest/config";

export default defineConfig({
  build: { chunkSizeWarningLimit: 700 },
  test: { include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts", "tools/**/*.test.ts"] },
});
