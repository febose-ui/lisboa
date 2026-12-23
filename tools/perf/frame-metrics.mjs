/** Frame-time statistics shared by stress harnesses and tests. */
export function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1))];
}

export function onePercentLowFps(frameTimesMs) {
  if (!frameTimesMs.length) return 0;
  const sorted = [...frameTimesMs].sort((a, b) => b - a);
  const count = Math.max(1, Math.ceil(sorted.length * 0.01));
  const slowest = sorted.slice(0, count);
  const average = slowest.reduce((sum, value) => sum + value, 0) / slowest.length;
  return average > 0 ? 1000 / average : 0;
}

export function timeToStableMs(samples, stableFrameMs = 16.8, consecutive = 3) {
  let run = 0;
  for (const sample of samples) {
    run = sample.frameMs <= stableFrameMs ? run + 1 : 0;
    if (run >= consecutive) return sample.atMs;
  }
  return null;
}

export function summarizeFrameSamples(samples, stableFrameMs = 16.8) {
  const times = samples.map((sample) => sample.frameMs).filter((value) => value > 0);
  const total = times.reduce((sum, value) => sum + value, 0);
  return {
    frames: times.length,
    elapsedMs: total,
    fps: total ? (times.length * 1000) / total : 0,
    p50Ms: +percentile(times, 0.5).toFixed(2),
    over50Ms: times.filter((value) => value > 50).length,
    averageMs: times.length ? +(total / times.length).toFixed(2) : 0,
    p95Ms: +percentile(times, 0.95).toFixed(2),
    p99Ms: +percentile(times, 0.99).toFixed(2),
    worstMs: times.length ? +Math.max(...times).toFixed(2) : 0,
    over25Ms: times.filter((value) => value > 25).length,
    over33Ms: times.filter((value) => value > 33).length,
    onePercentLowFps: +onePercentLowFps(times).toFixed(1),
    timeToStableMs: timeToStableMs(samples, stableFrameMs),
  };
}

/** Preserve stalls under cover separately from those the player can see. */
export function travelFailures(name, reveal, timing, budget) {
  const failures = [];
  if (reveal !== "stable") failures.push(`${name}: reveal ${reveal ?? "missing"}`);
  if (!timing.frames || timing.timeToStableMs === null || timing.timeToStableMs > budget.stableMs)
    failures.push(`${name}: no stable sequence within ${budget.stableMs} ms`);
  if (timing.over50Ms > budget.maxOver50)
    failures.push(`${name}: ${timing.over50Ms} frames over 50 ms after reveal`);
  if (timing.worstMs > budget.maxFrameMs)
    failures.push(
      `${name}: worst visible frame ${timing.worstMs} ms exceeds ${budget.maxFrameMs} ms`,
    );
  return failures;
}
