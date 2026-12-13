#!/usr/bin/env node
// Enforce fixed-view complexity, frame-time and texture-policy budgets against
// a tools/visual/capture.mjs capture.json report.
//   node tools/perf/validate-capture.mjs .cache/visual/verify/cinematic/capture.json
import { readFile } from "node:fs/promises";
import { evaluateVisualCapture } from "./capture-budgets.mjs";

const [capturePath] = process.argv.slice(2);
if (!capturePath) {
  console.error("Usage: node tools/perf/validate-capture.mjs <capture.json>");
  process.exit(2);
}
const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8"));
const capture = JSON.parse(await readFile(capturePath, "utf8"));
const result = evaluateVisualCapture(budgets, capture);
if (!result.ok) {
  console.error(`visual capture budget failed (${capture.preset}):`);
  for (const failure of result.failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`visual capture budget passed (${capture.preset}, ${capture.rows?.length ?? 0} rows)`);
