// Build, capture the committed fixed views on every preset, and enforce the blessed baselines.
//   npm run verify:visual            # production preview
//   node tools/visual/verify.mjs --dev --skip-build
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { localGame } from "../play/local-game.mjs";
import { defaultCaptureSize } from "../perf/capture-budgets.mjs";
import { findFreePort, previewPort } from "../local-preview.mjs";

const args = process.argv.slice(2);
const skipBuild = args.includes("--skip-build");
const dev = args.includes("--dev");
const outRoot = args.find((arg) => arg.startsWith("--out="))?.slice(6) ?? ".cache/visual/verify";
const presets = (
  args.find((arg) => arg.startsWith("--presets="))?.slice(10) ?? "low,medium,high,ultra"
)
  .split(",")
  .filter(Boolean);
const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8"));

function run(command, commandArgs, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, commandArgs, { stdio: "inherit", shell: false, ...options });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`)),
    );
  });
}

if (!skipBuild) await run("npm", ["run", "build"], { shell: process.platform === "win32" });
const port = await findFreePort(previewPort());
process.env.LISBOA_PORT = String(port);
await mkdir(outRoot, { recursive: true });
console.log(`visual verification server port: ${port}`);
await localGame(
  async (origin) => {
    const results = [];
    for (const preset of presets) {
      const captureOut = join(outRoot, preset);
      await run(
        process.execPath,
        [
          "tools/visual/capture.mjs",
          captureOut,
          `--preset=${preset}`,
          `--size=${defaultCaptureSize(budgets, preset)}`,
        ],
        {
          env: { ...process.env, LISBOA_ORIGIN: origin },
        },
      );
      const baseline = join("docs/screenshots/rev/R0/baseline", preset);
      if (!existsSync(baseline))
        throw new Error(
          `Missing blessed baseline ${baseline}; run npm run vis:bless intentionally first`,
        );
      const compareOut = join(outRoot, `${preset}-compare`);
      await run(process.execPath, ["tools/visual/compare.mjs", baseline, captureOut, compareOut]);
      await run(process.execPath, [
        "tools/perf/validate-capture.mjs",
        join(captureOut, "capture.json"),
      ]);
      results.push({ preset, captureOut, compareOut });
    }
    console.log(`visual verification passed: ${results.map((result) => result.preset).join(", ")}`);
  },
  { dev },
);
