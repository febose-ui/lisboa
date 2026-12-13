// Summarise complete GPU captures, retaining raw intervals for diagnosis.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const dir = process.argv[2] ?? ".cache/r1";
const output = process.argv[3] ?? "docs/perf/r1-gpu-profile.md";
const reports = await Promise.all(
  ["low", "medium", "high", "ultra"].map(async (preset) => {
    const report = JSON.parse(await readFile(join(dir, preset, "capture.json"), "utf8"));
    assert.equal(report.preset, preset);
    assert.equal(report.errors.length, 0);
    assert(report.rows.length >= 8);
    for (const row of report.rows) {
      assert.equal(row.profile?.gpu?.status, "ready", row.name);
      assert(row.profile.gpu.totalFrames > 0 && row.profile.gpu.frames > 0, row.name);
      assert(!row.softwareRendering, row.name);
    }
    return report;
  }),
);
const names = reports[0].rows.map((r) => r.name);
const means = {};
for (const report of reports)
  for (const row of report.rows) {
    for (const [pass, value] of Object.entries(row.profile.gpu.passes))
      means[pass] = (means[pass] ?? 0) + value / (reports.length * names.length);
  }
const priorities = Object.entries(means)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 3);
const lines = [
  "# R1 · GPU pass timings",
  "",
  "Production runtime c528f42 on Apple M4 at DPR 1. Run the fixed-view rig against that preview with `LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r1/<preset> --preset=<preset> --only=" +
    names.join(",") +
    "` for each preset. Regenerate with `node tools/perf/profile-report.mjs .cache/r1`.",
  "",
  "Across all captured framesets the largest mean intervals are " +
    priorities.map(([pass, ms]) => pass + " (" + ms.toFixed(2) + " ms)").join(", ") +
    ". The per-pass intervals can exceed the independently measured frame duration in aggregate. The pass measurements include backend scheduling and render-target transitions. They cannot establish how much time removing a shader would save. All four performance gates failed. The original limits remain in force.",
  "",
  "Investigate the final sharpen and grade together by eliminating the intermediate display target. Check AA for redundant multisample resolves and avoid sampling resolved depth outside effects which require it. Measure the effect on whole frames with identical cameras. Compare opaque geometry separately with stable nested distance tiers.",
  "",
  "",
  "Times are milliseconds per frame, averaged over the rolling sample. The total is an independent whole-frame query. Bold cells mark the three longest pass intervals per view. A dash means that the pass did not run.",
  "",
];
for (const report of reports) {
  const keys = [
    ...new Set(report.rows.flatMap((row) => Object.keys(row.profile.gpu.passes))),
  ].sort();
  assert.deepEqual(
    report.rows.map((row) => row.name),
    names,
  );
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
    const { gpu, textureMB } = row.profile;
    const top = Object.keys(gpu.passes)
      .sort((a, b) => gpu.passes[b] - gpu.passes[a])
      .slice(0, 3);
    lines.push(
      [
        row.name,
        gpu.totalMs.toFixed(3),
        ...keys.map((k) => {
          const value = gpu.passes[k]?.toFixed(3) ?? "—";
          return top.includes(k) ? "**" + value + "**" : value;
        }),
        textureMB.toFixed(1),
      ].join(" | "),
    );
  }
  lines.push("");
}
await writeFile(output, lines.join("\n") + "\n");
