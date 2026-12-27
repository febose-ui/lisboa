import { fixtureViews } from "./fixture-policy.mjs";
// Reconstruct full-size R0 candidates without replacing any approved images.
// Usage: LISBOA_PORT=5291 node tools/visual/reference.mjs high low medium ultra
import { spawn } from "node:child_process";
import { preview } from "vite";
import views from "./views.json" with { type: "json" };
import {
  findFreePort,
  previewOrigin,
  previewPort,
  previewServerOptions,
} from "../local-preview.mjs";

const originalViews = fixtureViews(views, true).map((view) => view.name);
const presets = process.argv.slice(2);
const supported = ["low", "medium", "high", "ultra"];
if (presets.some((preset) => !supported.includes(preset))) throw Error("Unknown preset");
await import("./build-reference.mjs");
process.env.LISBOA_PORT = String(await findFreePort(previewPort()));
const server = await preview({
  build: { outDir: ".cache/reference-build" },
  preview: previewServerOptions(),
  logLevel: "error",
});
try {
  for (const preset of presets.length ? presets : supported) {
    await new Promise((resolve, reject) => {
      const job = spawn(
        process.execPath,
        [
          "tools/visual/capture.mjs",
          ".cache/reference/" + preset,
          "--preset=" + preset,
          "--only=" + originalViews.join(","),
        ],
        { env: { ...process.env, LISBOA_ORIGIN: previewOrigin() }, stdio: "inherit" },
      );
      job.once("error", reject);
      job.once("exit", (code) =>
        code === 0 ? resolve() : reject(Error("Capture failed for " + preset)),
      );
    });
  }
} finally {
  await server.close();
}
