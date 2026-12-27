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

/** Owners whose detached buffers rise on every return. A shared cache fills once
 * and stops; only a leak keeps climbing. */
export function leakFailures(returns) {
  const censuses = returns.map((row) => row.resources).filter(Boolean);
  if (censuses.length < 3) return [];
  const failures = [];
  for (const kind of ["geometries", "textures"]) {
    const owners = new Set(censuses.flatMap((census) => Object.keys(census[kind])));
    for (const owner of owners) {
      const counts = censuses.map((census) => census[kind][owner]?.detached ?? 0);
      if (counts.every((count, i) => !i || count > counts[i - 1]))
        failures.push("Leaking " + kind + " of " + owner + ": " + counts.join(", "));
    }
  }
  return failures;
}

/** A passing vehicle can leave the view with all of its uploaded parts. Match
 * the roster by removing only the smallest live upload of an owner absent on
 * another visit. Extra copies, growth within a model and every detached buffer
 * remain chargeable. Never adjust the heap, textures or raw report. */
export function matchedReturns(returns) {
  if (!returns.every((row) => row.resources?.geometries)) return returns;
  const owners = new Set(returns.flatMap((row) => Object.keys(row.resources.geometries)));
  const totals = returns.map(({ geometries }) => geometries);
  for (const owner of owners) {
    if (!owner.startsWith("vehicle-")) continue;
    const live = returns.map((row) => row.resources.geometries[owner]?.held ?? 0);
    if (!live.includes(0)) continue;
    const common = Math.min(...live.filter((count) => count > 0));
    live.forEach((count, i) => {
      if (count > 0) totals[i] -= common;
    });
  }
  return returns.map((row, i) => ({ ...row, geometries: totals[i] }));
}

export function returnDrift(returns) {
  const describe = (rows) => {
    const stats = growth(rows, "geometries");
    if (!stats) return "not enough matched returns";
    return `${rows.map((row) => row.geometries).join(" → ")} (${(100 * stats.maxReturnDeviation).toFixed(2)}%)`;
  };
  return `Praça geometry drift: raw ${describe(returns)}; matched ${describe(matchedReturns(returns))}`;
}

function driftFailures(returns, limits) {
  const failures = [];
  const matched = matchedReturns(returns);
  for (const key of ["textures", "geometries", "heapMiB"]) {
    const stats = growth(matched, key);
    if (!stats) failures.push("Missing matched returns for " + key);
    else if (key === "heapMiB") {
      if (stats.change >= limits.heapGrowth) failures.push("Heap growth " + stats.change);
    } else if (
      stats.maxReturnDeviation > limits.resourceDrift + 1e-10 ||
      stats.trend > limits.resourceDrift
    )
      failures.push(key + " drift " + stats.maxReturnDeviation + ", trend " + stats.trend);
  }
  return failures;
}

/** `arrival` precedes the first lap: Praça is still streaming in and no shared
 * model has loaded, so drift is measured between the returns that follow it. */
export function returnFailures(arrival, returns, limits) {
  const failures = driftFailures(returns, limits);
  if ([arrival, ...returns].some((row) => !row?.resources))
    failures.push("Missing resource census");
  return [...failures, ...leakFailures([arrival, ...returns].filter(Boolean))];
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
  failures.push(
    ...(report.arrival
      ? returnFailures(report.arrival, report.returns, limits)
      : driftFailures(report.returns, limits)),
  );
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
