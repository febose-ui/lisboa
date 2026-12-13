#!/usr/bin/env node
// Enforce fixed-view complexity, frame-time and texture-policy budgets against
// a tools/visual/capture.mjs capture.json report.
//   node tools/perf/validate-capture.mjs .cache/visual/verify/cinematic/capture.json
import { readFile } from "node:fs/promises";

const [capturePath] = process.argv.slice(2);
if (!capturePath) {
  console.error("Usage: node tools/perf/validate-capture.mjs <capture.json>");
  process.exit(2);
}
const budgets = JSON.parse(await readFile("tools/perf/budgets.json", "utf8")).visualCapture;
const capture = JSON.parse(await readFile(capturePath, "utf8"));
const preset = budgets.presets[capture.preset];
if (!preset) {
  console.error(`No visual capture budget for preset ${capture.preset}`);
  process.exit(2);
}
const ignored = new Set(budgets.ignoreViews ?? []);
const failures = [];
for (const row of capture.rows ?? []) {
  if (ignored.has(row.name) || row.transitional) continue;
  if ((row.drawCallsPerFrame ?? 0) > preset.maxDrawCallsPerFrame)
    failures.push(
      `${row.name}: draw calls ${row.drawCallsPerFrame?.toFixed?.(0) ?? row.drawCallsPerFrame} > ${preset.maxDrawCallsPerFrame}`,
    );
  if ((row.trianglesPerFrame ?? 0) > preset.maxTrianglesPerFrame)
    failures.push(
      `${row.name}: triangles ${row.trianglesPerFrame?.toFixed?.(0) ?? row.trianglesPerFrame} > ${preset.maxTrianglesPerFrame}`,
    );
  if ((row.fps ?? 0) < preset.minFps)
    failures.push(`${row.name}: fps ${row.fps} < ${preset.minFps}`);
  if ((row.frameTimeMs?.p95 ?? 0) > preset.p95FrameMs)
    failures.push(`${row.name}: p95 ${row.frameTimeMs?.p95} ms > ${preset.p95FrameMs} ms`);
  if (preset.p99FrameMs !== undefined && (row.frameTimeMs?.p99 ?? 0) > preset.p99FrameMs)
    failures.push(`${row.name}: p99 ${row.frameTimeMs?.p99} ms > ${preset.p99FrameMs} ms`);
  const textureIssues = row.texturePolicyIssues?.length ?? 0;
  if (textureIssues > budgets.texturePolicyIssues)
    failures.push(`${row.name}: ${textureIssues} texture-policy issues`);
}
if (failures.length) {
  console.error(`visual capture budget failed (${capture.preset}):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`visual capture budget passed (${capture.preset}, ${capture.rows?.length ?? 0} rows)`);
