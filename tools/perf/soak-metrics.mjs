import { resourceFailures, gpuFailures } from "./capture-budgets.mjs";

/** Least-squares change per equally spaced sample. */
export function slope(values) {
  if (values.length < 2) throw Error("Need at least two observations");
  const center = (values.length - 1) / 2;
  let numerator = 0;
  let denominator = 0;
  for (const [i, value] of values.entries()) {
    if (!Number.isFinite(value)) throw Error("Missing observation");
    numerator += (i - center) * value;
    denominator += (i - center) ** 2;
  }
  return numerator / denominator;
}

export function growth(samples, key) {
  const values = samples.map((row) => row[key]);
  if (!values.every((value) => Number.isFinite(value) && value > 0) || values.length < 2)
    return null;
  const start = values[0];
  const rate = slope(values);
  return {
    perSample: rate,
    trend: (rate * (values.length - 1)) / start,
    change: (values.at(-1) - start) / start,
    maxReturnDeviation: Math.max(...values.map((value) => Math.abs(value / start - 1))),
  };
}

export function soakFailures(report, budgets) {
  const limits = budgets.soak;
  const preset = budgets.visualCapture.presets[report.preset];
  const failures = [...report.errors];
  if (report.minutes.length < limits.minutes) failures.push("Incomplete duration");
  if (!(report.coldStartMs <= budgets.scaffold.coldStartMs))
    failures.push("Cold start over budget");
  if (report.teleports < limits.teleports) failures.push("Incomplete teleport sequence");
  for (const stage of ["alfama", "tram", "ferry", "outbound", "return", "day-night"])
    if (!report.completed.includes(stage)) failures.push("Incomplete " + stage);
  for (const key of ["textures", "geometries", "heapMiB"]) {
    const stats = growth(report.returns, key);
    if (!stats) failures.push("Missing matched returns for " + key);
    else if (key === "heapMiB") {
      if (stats.change >= limits.heapGrowth) failures.push("Heap growth " + stats.change);
    } else if (
      stats.maxReturnDeviation > limits.resourceDrift + 1e-10 ||
      stats.trend > limits.resourceDrift
    )
      failures.push(key + " drift " + stats.maxReturnDeviation + ", trend " + stats.trend);
  }
  for (const row of report.minutes) {
    const name = "Minute " + row.minute;
    const frame = row.visible;
    if (!frame.frames || !row.cpu?.count) failures.push(name + ": missing frame samples");
    for (const [actual, budget, label] of [
      [frame.p95Ms, preset.p95FrameMs, "p95 ms"],
      [frame.p99Ms, preset.p99FrameMs, "p99 ms"],
      [frame.worstMs, preset.maxFrameMs, "max ms"],
      [frame.over50Ms, 0, "frames over 50 ms"],
      [row.draws, preset.maxDrawCallsPerFrame, "draws"],
      [row.triangles, preset.maxTrianglesPerFrame, "triangles"],
      [row.latePrograms, 0, "late programs"],
    ])
      if (!Number.isFinite(actual) || actual > budget)
        failures.push(name + ": " + label + " " + actual + " exceeds " + budget);
    failures.push(...resourceFailures({ ...row, name }, preset));
    // Metal queries overlap. The independent whole-frame query is still useful
    // as a diagnostic, but only a separate fenced window can gate those passes.
    const gpu = row.profile?.gpu;
    if (gpu?.exclusive !== false) failures.push(...gpuFailures(name, preset, gpu));
    else if (!Number.isFinite(gpu.totalMs)) failures.push(name + ": missing GPU sample");
  }
  return failures;
}
