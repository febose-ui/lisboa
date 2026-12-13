import { fixtureFailures } from "./fixture-policy.mjs";
// Build, capture the committed fixed views on every preset, and enforce the blessed baselines.
//   npm run verify:visual            # production preview
//   node tools/visual/verify.mjs --dev --skip-build
//   node tools/visual/verify.mjs --baseline=.cache/blessed/current
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir } from "node:fs/promises";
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
const views = JSON.parse(await readFile("tools/visual/views.json", "utf8"));
const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8"));
const baselineRoot =
  args.find((arg) => arg.startsWith("--baseline="))?.slice(11) ?? ".cache/blessed/current";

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
    const failures = [];
    for (const preset of presets) {
      const captureOut = join(outRoot, preset);
      try {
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
      } catch (error) {
        failures.push(preset + " capture " + error.message);
        continue;
      }
      const currentBaseline = join(baselineRoot, preset);
      const originalBaseline = join(".cache/blessed/r0", preset);
      const baseline = existsSync(join(currentBaseline, "capture.json"))
        ? currentBaseline
        : originalBaseline;
      const compareOut = join(outRoot, preset + "-compare");
      try {
        if (!existsSync(baseline))
          throw new Error(
            `Missing blessed baseline ${baseline}; run tools/visual/reference.mjs and review before blessing`,
          );

        const fixture = JSON.parse(await readFile(join(baseline, "capture.json"), "utf8"));
        const issues = fixtureFailures(
          fixture,
          await readdir(baseline),
          views,
          preset,
          defaultCaptureSize(budgets, preset),
        );
        if (issues.length) throw Error(baseline + " " + issues.join(", "));
        await run(process.execPath, ["tools/visual/compare.mjs", baseline, captureOut, compareOut]);
      } catch (error) {
        failures.push(preset + " comparison " + error.message);
      }
      try {
        await run(process.execPath, [
          "tools/perf/validate-capture.mjs",
          join(captureOut, "capture.json"),
        ]);
      } catch (error) {
        failures.push(preset + " performance " + error.message);
      }
      results.push({ preset, compareOut, baseline });
    }
    if (failures.length) throw new Error(failures.join("\n"));
    console.log(`visual verification passed: ${results.map((result) => result.preset).join(", ")}`);
  },
  { dev },
);
