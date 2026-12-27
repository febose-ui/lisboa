#!/usr/bin/env node
// With no paths, validate the entire output of verify:visual.
import { readFile } from "node:fs/promises";
import { evaluateVisualCapture } from "./capture-budgets.mjs";

const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8"));
const paths = process.argv.slice(2);
const inputs = paths.length
  ? paths.map((path) => ({ path }))
  : Object.keys(budgets.visualCapture.presets).map((preset) => ({
      preset,
      path: `.cache/visual/verify/${preset}/capture.json`,
    }));
for (const { path, preset } of inputs) {
  try {
    const capture = JSON.parse(await readFile(path, "utf8"));
    if (preset && capture.preset !== preset)
      throw new Error(`expected ${preset}, received ${capture.preset}`);
    const result = evaluateVisualCapture(budgets, capture);
    if (!result.ok) {
      console.error(`visual capture budget failed (${capture.preset}):`);
      for (const failure of result.failures) console.error(`  - ${failure}`);
      process.exitCode = 1;
    } else
      console.log(`visual capture budget passed (${capture.preset}, ${capture.rows.length} rows)`);
  } catch (error) {
    console.error(path, error.message);
    process.exitCode = 1;
  }
}
