import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import assert from "node:assert/strict";
const root = process.argv[2] ?? ".cache/texture-trial";
const output = process.argv[3] ?? "docs/perf/r7-texture-memory.md";
const lines = [
  "# R7 · Texture storage",
  "",
  "Generated textures are grouped by name, role and resolution. Counts are the largest number of concurrent instances in any sampled view. The GL peak includes render textures, excludes driver padding and multisample renderbuffers, and is measured independently of the procedural inventory. Individual row maxima need not coincide.",
  "",
];
for (const preset of ["low", "medium", "high", "ultra"]) {
  const report = JSON.parse(await readFile(join(root, preset, "capture.json"), "utf8"));
  assert.equal(report.preset, preset);
  assert.equal(report.errors.length, 0);
  const peak = new Map();
  let gl = 0;
  const sampled = report.rows.filter((row) => !row.transitional);
  assert(sampled.length > 0);
  for (const row of sampled) {
    assert(
      row.textures?.length && row.profile?.textureMB > 0,
      row.name + " has no texture inventory",
    );
    assert.equal(row.texturePolicyIssues.length, 0);
    gl = Math.max(gl, row.profile.textureMB);
    const counts = new Map();
    for (const tex of row.textures) {
      const key = JSON.stringify([
        tex.name,
        tex.role,
        tex.width,
        tex.height,
        tex.levels,
        tex.anisotropy,
        tex.bytes,
      ]);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      peak.set(key, Math.max(peak.get(key) ?? 0, count));
    }
  }
  lines.push(
    "## " + preset,
    "",
    report.browser +
      " · " +
      sampled[0].gpu +
      " · " +
      report.size.width +
      "×" +
      report.size.height +
      " · " +
      sampled.length +
      " views · peak GL storage " +
      gl.toFixed(2) +
      " MiB",
    "",
    "Texture | Role | Dimensions | Levels | Anisotropy | Peak count | MiB",
    "---|---|---|---|---|---|---",
  );
  for (const [key, count] of [...peak.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [name, role, w, h, levels, anisotropy, bytes] = JSON.parse(key);
    lines.push(
      [
        name.replaceAll("|", "\\|"),
        role,
        w + "×" + h,
        levels,
        anisotropy,
        count,
        ((count * bytes) / 1048576).toFixed(5),
      ].join(" | "),
    );
  }
  lines.push("");
}
await writeFile(output, lines.join("\n") + "\n");
