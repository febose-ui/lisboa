#!/usr/bin/env node
/**
 * LISBOA perf regression check.
 *
 * Compares a `tools/perf/budget.mjs` report against `tools/perf/baseline.json`
 * and exits non-zero when a metric regresses past its limit.
 *
 *   node tools/perf/check.mjs --input test-results/perf/budget.json
 *   node tools/perf/check.mjs --run --world lisbon --skip-build --seconds 20
 *   node tools/perf/check.mjs --input test-results/perf/budget.json --update
 *
 * `--run` invokes budget.mjs first (passing through --world, --seconds, --out,
 * --mode, --spot, --skip-build and --label). `--update` rewrites the profile's
 * baseline metrics from the input report; use it only after an intentional
 * improvement or a deliberate baseline refresh.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_LIMITS,
  evaluateRegression,
  extractMetrics,
  formatRegressionMarkdown,
  profileForReport,
} from "./regression.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DEFAULT_BASELINE = join(ROOT, "tools/perf/baseline.json");
const BUDGET = join(ROOT, "tools/perf/budget.mjs");

function parseArgs(argv) {
  const options = {
    input: null,
    baseline: DEFAULT_BASELINE,
    profile: null,
    run: false,
    update: false,
    json: false,
    world: "lisbon",
    seconds: 20,
    out: "test-results/perf",
    mode: "preview",
    spot: undefined,
    label: null,
    skipBuild: false,
  };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg === "--input") options.input = argv[++index] ?? options.input;
    else if (arg === "--baseline") options.baseline = argv[++index] ?? options.baseline;
    else if (arg === "--profile") options.profile = argv[++index] ?? options.profile;
    else if (arg === "--run") options.run = true;
    else if (arg === "--update") options.update = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--world") options.world = argv[++index] ?? options.world;
    else if (arg === "--seconds") options.seconds = Number(argv[++index] ?? options.seconds);
    else if (arg === "--out") options.out = argv[++index] ?? options.out;
    else if (arg === "--mode") options.mode = argv[++index] ?? options.mode;
    else if (arg === "--spot") options.spot = argv[++index] ?? options.spot;
    else if (arg === "--label") options.label = argv[++index] ?? options.label;
    else if (arg === "--skip-build") options.skipBuild = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node tools/perf/check.mjs [--input test-results/perf/budget.json]\n" +
          "       [--baseline tools/perf/baseline.json] [--profile fixture|lisbon]\n" +
          "       [--run] [--world fixture|lisbon|streamed] [--seconds 20]\n" +
          "       [--out test-results/perf] [--mode preview|dev] [--spot <name>]\n" +
          "       [--label <name>] [--skip-build] [--update] [--json]",
      );
      process.exit(0);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  options.input ??= join(options.out, "budget.json");
  return options;
}

function runBudget(options) {
  const args = [
    BUDGET,
    "--world",
    options.world,
    "--seconds",
    String(options.seconds),
    "--out",
    options.out,
    "--mode",
    options.mode,
  ];
  if (options.skipBuild) args.push("--skip-build");
  if (options.spot) args.push("--spot", options.spot);
  if (options.label) args.push("--label", options.label);
  const result = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`budget.mjs exited with code ${result.status}`);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.run) runBudget(options);

  const reportPath = join(ROOT, options.input);
  if (!existsSync(reportPath)) {
    throw new Error(`No budget report at ${reportPath}; run budget.mjs or pass --run`);
  }
  const report = readJson(reportPath);
  const profile = options.profile ?? profileForReport(report);
  if (!profile) {
    throw new Error(
      `Could not infer a profile from world.kind=${report?.world?.kind ?? "unknown"}; pass --profile fixture|lisbon`,
    );
  }

  const baseline = existsSync(options.baseline)
    ? readJson(options.baseline)
    : { version: 1, profiles: {} };
  baseline.profiles ??= {};

  if (options.update) {
    baseline.version = baseline.version ?? 1;
    baseline.description =
      baseline.description ??
      "Recorded perf baselines for tools/perf/check.mjs on the reference cloud SwiftShader host.";
    baseline.profiles[profile] = {
      scenario: report.route?.name ?? null,
      commit: report.git?.commit ?? null,
      generatedAt: report.generatedAt ?? null,
      host: {
        cpuCount: report.hardware?.cpuCount ?? null,
        totalMemGB: report.hardware?.totalMemGB ?? null,
        gpuRenderer: report.hardware?.gpuRenderer ?? null,
        softwareRendering: report.hardware?.softwareRendering ?? null,
      },
      metrics: extractMetrics(report),
      limits: DEFAULT_LIMITS,
    };
    writeFileSync(options.baseline, `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(`Updated ${profile} baseline in ${options.baseline}`);
    return;
  }

  const entry = baseline.profiles[profile];
  if (!entry) {
    throw new Error(
      `No baseline for profile ${profile} in ${options.baseline}; record one with --update`,
    );
  }
  if (entry.scenario && report.route?.name && entry.scenario !== report.route.name) {
    throw new Error(
      `Scenario ${report.route.name} cannot be compared with baseline scenario ${entry.scenario}`,
    );
  }
  const result = evaluateRegression(report, entry, { profile });
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(formatRegressionMarkdown(result));
  if (result.status === "fail") process.exitCode = 1;
}

try {
  main();
} catch (error) {
  console.error(`Perf check failed: ${error.message}`);
  process.exitCode = 1;
}
