#!/usr/bin/env node
// Summarise a Chrome .cpuprofile: self and inclusive time per function.
//   node tools/perf/cpu-hotspots.mjs <file.cpuprofile> [--top=25]
import { readFileSync } from "node:fs";

/** Self and total milliseconds per "function url:line", sorted by self time. */
export function hotspots(profile) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = new Map();
  for (const node of profile.nodes)
    for (const child of node.children ?? []) parent.set(child, node.id);
  const self = new Map();
  const deltas = profile.timeDeltas ?? [];
  profile.samples.forEach((id, index) => {
    const ms = (deltas[index + 1] ?? deltas[index] ?? 0) / 1000;
    self.set(id, (self.get(id) ?? 0) + ms);
  });
  const key = (node) => {
    const frame = node.callFrame;
    const file = frame.url.split("/").pop()?.split("?")[0] || "(native)";
    return `${frame.functionName || "(anonymous)"} ${file}:${frame.lineNumber + 1}`;
  };
  const rows = new Map();
  const totalMs = [...self.values()].reduce((sum, ms) => sum + ms, 0);
  for (const [id, ms] of self) {
    const name = key(nodes.get(id));
    const row = rows.get(name) ?? { name, selfMs: 0, totalMs: 0 };
    row.selfMs += ms;
    rows.set(name, row);
    // Inclusive time: charge every distinct ancestor frame once per sample.
    const seen = new Set([name]);
    for (let up = parent.get(id); up !== undefined; up = parent.get(up)) {
      const ancestor = key(nodes.get(up));
      if (seen.has(ancestor)) continue;
      seen.add(ancestor);
      const entry = rows.get(ancestor) ?? { name: ancestor, selfMs: 0, totalMs: 0 };
      entry.totalMs += ms;
      rows.set(ancestor, entry);
    }
    rows.get(name).totalMs += ms;
  }
  return { totalMs, rows: [...rows.values()].sort((a, b) => b.selfMs - a.selfMs) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2];
  const top = Number(process.argv.find((arg) => arg.startsWith("--top="))?.slice(6) ?? 25);
  const by = process.argv.includes("--total") ? "totalMs" : "selfMs";
  const { totalMs, rows } = hotspots(JSON.parse(readFileSync(file, "utf8")));
  rows.sort((a, b) => b[by] - a[by]);
  console.log(`sampled ${totalMs.toFixed(0)} ms`);
  for (const row of rows.slice(0, top))
    console.log(
      `${((row.selfMs / totalMs) * 100).toFixed(1).padStart(5)}% self ${((row.totalMs / totalMs) * 100).toFixed(1).padStart(5)}% total  ${row.name}`,
    );
}
