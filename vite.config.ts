import wasm from "vite-plugin-wasm";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [wasm()],
  optimizeDeps: { exclude: ["@dimforge/rapier3d"] },
  test: { include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts", "tools/**/*.test.ts"] },
});
