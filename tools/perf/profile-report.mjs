// Summarise complete GPU captures, retaining raw intervals for diagnosis.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { format, resolveConfig } from "prettier";
import { evaluateVisualCapture, trustedGpu } from "./capture-budgets.mjs";

const dir = process.argv[2] ?? ".cache/r1";
const output = process.argv[3] ?? "docs/perf/r1-gpu-profile.md";
const budgets = JSON.parse(await readFile(new URL("budgets.json", import.meta.url), "utf8"));
const reports = await Promise.all(
  ["low", "medium", "high", "ultra"].map(async (preset) => {
    const report = JSON.parse(await readFile(join(dir, preset, "capture.json"), "utf8"));
    assert.equal(report.preset, preset);
    assert.equal(report.errors.length, 0);
    assert(report.rows.length >= 8);
    for (const row of report.rows) {
      const gpu = trustedGpu(row.profile);
      assert.equal(gpu?.status, "ready", row.name);
      assert(gpu.totalFrames > 0 && gpu.frames > 0, row.name);
      assert(!row.softwareRendering, row.name);
      row.trustedGpu = gpu;
    }
    return report;
  }),
);
const names = reports[0].rows.map((row) => row.name);
for (const report of reports)
  assert.deepEqual(
    report.rows.map((row) => row.name),
    names,
  );

const revision = execFileSync(
  "git",
  ["rev-parse", "--short", "--verify", "--end-of-options", process.argv[4] ?? "HEAD"],
  {
    encoding: "utf8",
  },
).trim();
const means = {};
for (const report of reports)
  for (const row of report.rows) {
    for (const [pass, value] of Object.entries(row.trustedGpu.passes))
      means[pass] = (means[pass] ?? 0) + value / (reports.length * names.length);
  }
const priorities = Object.entries(means)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 3);
const methods = [
  ...new Set(
    reports.flatMap((report) =>
      report.rows.map((row) => row.trustedGpu.method ?? "elapsed timer query"),
    ),
  ),
];
const lines = [
  "# R1 · GPU pass timings",
  "",
  `Production runtime ${revision} on Apple M4 at DPR 1. Run the fixed-view rig against that preview with \`LISBOA_PORT=5291 node tools/visual/capture.mjs ${dir}/<preset> --preset=<preset> --only=${names.join(",")}\` for each preset. Regenerate with \`node tools/perf/profile-report.mjs ${dir} ${output} ${revision}\`.`,
  "",
  `Timing method: ${methods.join(", ")}. ANGLE Metal's elapsed timer queries are inclusive on this machine, so the capture harness serialises a short fenced window with one-pixel readbacks and subtracts an empty round trip. This makes neighbouring passes comparable, but it also drains the GPU pipeline; use the numbers for pass attribution and budget enforcement, not as proof of the unconstrained frame rate. Whole-frame pacing is enforced separately from the unfenced five-second frame-time sample.`,
  "",
  "Across all captured framesets the largest mean pass intervals are " +
    priorities.map(([pass, ms]) => pass + " (" + ms.toFixed(2) + " ms)").join(", ") +
    ".",
  "",
  "This is a diagnostic run on a shared machine. Concurrent workloads varied. The capture gate below includes every recorded miss.",
  "",
  "## Pass investigations",
  "",
  "- **Opaque** — compare the cost of overlapping pavement layers and the two shadow kernels at fixed buffer dimensions. Preserve the blocker and filter sample counts.",
  "- **Luminance** — the reduction levels now store scalar log luminance. Compare a fused reduction against the same log average, especially on the frames where metering runs.",
  "- **Bloom** — measure the HDR pyramid with the composite folded into grading against this separate bloom pass. Inspect night lamps and daylight wheels for lost highlights.",
  "",
  "Times are milliseconds per frame, averaged over the fenced sample. For fenced samples the total sums the per-pass waits after subtracting idle round trips. Elapsed queries use an independent whole-frame interval. Bold cells mark the three longest pass intervals per view. A dash means that the pass did not run.",
  "",
];
for (const report of reports) {
  const keys = [
    ...new Set(report.rows.flatMap((row) => Object.keys(row.trustedGpu.passes))),
  ].sort();
  lines.push(
    "## " + report.preset,
    "",
    `${report.size.width}×${report.size.height}, Chromium ${report.browser}, ${report.rows[0].gpu}`,
    "",
    ["View", "Total", ...keys, "Texture MiB"].join(" | "),
    Array(keys.length + 3)
      .fill("---")
      .join(" | "),
  );
  for (const row of report.rows) {
    const gpu = row.trustedGpu;
    const top = Object.keys(gpu.passes)
      .sort((a, b) => gpu.passes[b] - gpu.passes[a])
      .slice(0, 3);
    lines.push(
      [
        row.name,
        gpu.totalMs.toFixed(3),
        ...keys.map((key) => {
          const value = gpu.passes[key]?.toFixed(3) ?? "—";
          return top.includes(key) ? "**" + value + "**" : value;
        }),
        row.profile.textureMB.toFixed(1),
      ].join(" | "),
    );
  }
  const gate = evaluateVisualCapture(budgets, report);
  lines.push(
    "",
    gate.ok ? "**Capture budgets passed.**" : "**Capture budgets failed.**",
    "",
    "View | Buffer widths (px) | FPS | p50 / p95 / p99 / max (ms) | >33 / >50 ms | CPU p95 (ms) | Draws | Triangles | Programs | Geometry / textures | Heap (MiB)",
    "--- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---",
  );
  for (const row of report.rows) {
    const t = row.frameTimeMs;
    lines.push(
      [
        row.name,
        row.bufferChanges?.map((step) => step.width).join(" → ") || row.buffer[0],
        row.fps.toFixed(2),
        [t.p50, t.p95, t.p99, t.max].join(" / "),
        t.over33 + " / " + t.over50,
        row.cpuWorkMs?.total.p95 ?? "—",
        row.draws,
        row.triangles,
        row.rendererPrograms,
        row.rendererMemory.geometries + " / " + row.rendererMemory.textures,
        row.jsHeapMB ?? "—",
      ].join(" | "),
    );
  }
  lines.push("", ...gate.failures.map((failure) => "- " + failure), "");
}
await writeFile(
  output,
  await format(lines.join("\n"), { ...(await resolveConfig(output)), filepath: output }),
);
