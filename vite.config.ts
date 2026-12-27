import wasm from "vite-plugin-wasm";
import { defineConfig } from "vitest/config";
import { packedArt } from "./tools/blender/pack-art.mjs";
import { previewServerOptions } from "./tools/local-preview.mjs";

const localPreview = previewServerOptions();

export default defineConfig({
  plugins: [packedArt(), wasm()],
  server: localPreview,
  preview: localPreview,
  optimizeDeps: { exclude: ["@dimforge/rapier3d"] },
  test: { include: ["src/**/*.test.ts", "tests/unit/**/*.test.ts", "tools/**/*.test.ts"] },
});
