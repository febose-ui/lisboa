// R17.3 soak evidence: copy the soak reports into docs/perf and draw one SVG
// chart per preset (frame p95/p99/max, heap, geometries, textures per minute).
//   node tools/perf/soak-report.mjs .cache/soak/high-30.json .cache/soak/low-30.json
// Writes docs/perf/r17-soak-<preset>.json, docs/perf/r17-soak-<preset>.svg and
// the table in docs/perf/r17-soak.md.
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { returnDrift } from "./soak-metrics.mjs";

const COLOURS = ["#1f6fb2", "#c2571a", "#2f8a4c", "#8a3fa0", "#9a7b12", "#b32d4a"];

/** One small-multiple panel: polylines for each series over minutes. */
function panel(title, series, unit, x0, y0, width, height) {
  const values = series.flatMap(({ values }) => values).filter(Number.isFinite);
  const top = Math.max(1e-9, ...values) * 1.1;
  const count = Math.max(...series.map(({ values }) => values.length));
  const sx = (i) => x0 + 40 + ((width - 50) * i) / Math.max(1, count - 1);
  const sy = (v) => y0 + height - 20 - ((height - 40) * v) / top;
  const lines = series.map(({ values, label }, k) => {
    const points = values
      .map((v, i) => (Number.isFinite(v) ? `${sx(i).toFixed(1)},${sy(v).toFixed(1)}` : null))
      .filter(Boolean)
      .join(" ");
    return (
      `<polyline fill="none" stroke="${COLOURS[k]}" stroke-width="1.6" points="${points}"/>` +
      `<text x="${x0 + 44 + k * 90}" y="${y0 + 14}" fill="${COLOURS[k]}" font-size="11">${label}</text>`
    );
  });
  return [
    `<text x="${x0}" y="${y0 + 14}" font-size="12" font-weight="600">${title}</text>`,
    `<line x1="${x0 + 40}" y1="${sy(0)}" x2="${x0 + width - 10}" y2="${sy(0)}" stroke="#999"/>`,
    `<line x1="${x0 + 40}" y1="${sy(0)}" x2="${x0 + 40}" y2="${sy(top / 1.1)}" stroke="#999"/>`,
    `<text x="${x0 + 36}" y="${sy(top / 1.1) + 4}" font-size="10" text-anchor="end">${(top / 1.1).toFixed(top < 10 ? 1 : 0)}</text>`,
    `<text x="${x0 + 36}" y="${sy(0) + 4}" font-size="10" text-anchor="end">0</text>`,
    `<text x="${x0 + width - 10}" y="${y0 + height - 4}" font-size="10" text-anchor="end">minute (${unit})</text>`,
    ...lines,
  ].join("\n");
}

function chart(report) {
  const rows = report.minutes;
  const pick = (f) => rows.map((row) => f(row) ?? NaN);
  const w = 460,
    h = 180;
  const panels = [
    panel(
      "Visible frame time",
      [
        { label: "p95", values: pick((r) => r.visible.p95Ms) },
        { label: "p99", values: pick((r) => r.visible.p99Ms) },
        { label: "max", values: pick((r) => r.visible.worstMs) },
      ],
      "ms",
      0,
      0,
      w,
      h,
    ),
    panel(
      "Frames over 33 / 50 ms",
      [
        { label: ">33 ms", values: pick((r) => r.visible.over33Ms) },
        { label: ">50 ms", values: pick((r) => r.visible.over50Ms) },
      ],
      "count",
      w,
      0,
      w,
      h,
    ),
    panel("JS heap", [{ label: "MiB", values: pick((r) => r.heapMiB) }], "MiB", 0, h, w, h),
    panel(
      "Renderer resources",
      [
        { label: "geometries", values: pick((r) => r.geometries) },
        { label: "textures", values: pick((r) => r.textures) },
        { label: "programs", values: pick((r) => r.rendererPrograms) },
      ],
      "count",
      w,
      h,
      w,
      h,
    ),
  ];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2 + 24}" font-family="Inter, system-ui, sans-serif">`,
    `<rect width="100%" height="100%" fill="#fff"/>`,
    `<g transform="translate(0,24)">`,
    ...panels,
    `</g>`,
    `<text x="4" y="16" font-size="13" font-weight="700">${report.preset} soak · ${report.width}×${report.height} · ${rows.length} min · ${report.commit.slice(0, 7)}</text>`,
    `</svg>`,
  ].join("\n");
}

export function soakRow(report) {
  const rows = report.minutes;
  const max = (f) => Math.max(...rows.map(f).filter(Number.isFinite));
  const sum = (f) => rows.reduce((total, row) => total + (f(row) ?? 0), 0);
  return {
    preset: report.preset,
    minutes: rows.length,
    p95: max((r) => r.visible.p95Ms),
    p99: max((r) => r.visible.p99Ms),
    worst: max((r) => r.visible.worstMs),
    over33: sum((r) => r.visible.over33Ms),
    over50: sum((r) => r.visible.over50Ms),
    gpu: max((r) => r.profile?.gpu?.totalMs),
    heapStart: rows[0]?.heapMiB,
    heapEnd: rows.at(-1)?.heapMiB,
    completed: report.completed,
    teleports: report.teleports,
    drift: returnDrift(report.returns ?? []),
    errors: report.errors.length,
    failures: report.failures,
  };
}

const inputs = process.argv.slice(2);
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!inputs.length) throw Error("Pass soak report paths");
  const table = [];
  for (const input of inputs) {
    const report = JSON.parse(await readFile(input, "utf8"));
    const name = `r17-soak-${report.preset}`;
    await writeFile(`docs/perf/${name}.json`, JSON.stringify(report, null, 2) + "\n");
    await writeFile(`docs/perf/${name}.svg`, chart(report) + "\n");
    table.push({ ...soakRow(report), source: basename(input), name });
  }
  const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "–");
  const lines = [
    "# R17 soak results",
    "",
    "Generated by `node tools/perf/soak-report.mjs` from `npm run soak:city -- <preset> 30`.",
    "Worst minute shown for frame percentiles and GPU time; frame counts are totals.",
    "",
    "| Preset | Minutes | p95 ms | p99 ms | Worst ms | >33 ms | >50 ms | GPU ms | Heap MiB start → end | Completed | Errors | Failures |",
    "| ------ | ------- | ------ | ------ | -------- | ------ | ------ | ------ | -------------------- | --------- | ------ | -------- |",
    ...table.map(
      (r) =>
        `| ${r.preset} | ${r.minutes} | ${f(r.p95)} | ${f(r.p99)} | ${f(r.worst)} | ${r.over33} | ${r.over50} | ${f(r.gpu, 2)} | ${f(r.heapStart)} → ${f(r.heapEnd)} | ${r.completed.join(", ")} | ${r.errors} | ${r.failures.length} |`,
    ),
    "",
    ...table.flatMap((r) => [
      `## ${r.preset}`,
      "",
      r.drift,
      "",
      `![${r.preset} soak](${r.name}.svg)`,
      "",
      r.failures.length
        ? r.failures.map((failure) => `- ${failure}`).join("\n")
        : "No budget failures.",
      "",
    ]),
  ];
  await writeFile("docs/perf/r17-soak.md", lines.join("\n"));
}
