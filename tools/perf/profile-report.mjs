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
const lines = [
  "# R1 · GPU pass timings",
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
