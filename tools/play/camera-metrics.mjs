// R13.5 camera route metrics. Pure functions over a QA camera trace:
// rows of [step s, x, y, z, pitch rad, inside (0/1), blocked (0/1)].

/** Linear-interpolated percentile (p in 0..1) of finite values. */
export function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return NaN;
  const at = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const low = Math.floor(at);
  const high = Math.min(sorted.length - 1, low + 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

export function variance(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  return values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
}

/**
 * Jerk magnitude (m/s³) per sample, from nested finite differences on the
 * non-uniform simulation clock. Frames with a zero step and spans containing a
 * jump faster than `maxSpeed` (a teleport or reset) are skipped.
 */
export function cameraJerk(trace, { maxSpeed = 80 } = {}) {
  const jerks = [];
  let t = 0;
  const velocity = [];
  for (let i = 1; i < trace.length; i++) {
    const dt = trace[i][0];
    t += dt;
    if (!(dt > 1e-4)) {
      velocity.length = 0;
      continue;
    }
    const v = [1, 2, 3].map((k) => (trace[i][k] - trace[i - 1][k]) / dt);
    if (Math.hypot(...v) > maxSpeed) {
      velocity.length = 0;
      continue;
    }
    velocity.push({ t: t - dt / 2, v });
    if (velocity.length > 3) velocity.shift();
    if (velocity.length < 3) continue;
    const [v0, v1, v2] = velocity;
    const a1 = v1.v.map((c, k) => (c - v0.v[k]) / (v1.t - v0.t));
    const a2 = v2.v.map((c, k) => (c - v1.v[k]) / (v2.t - v1.t));
    const span = (v2.t - v0.t) / 2;
    jerks.push(Math.hypot(...a2.map((c, k) => (c - a1[k]) / span)));
  }
  return jerks;
}

/** Pitch (deg) minus its centred moving average over `window` seconds. */
export function pitchResidual(trace, window = 1) {
  const times = [];
  let t = 0;
  for (const row of trace) times.push((t += row[0]));
  const pitch = trace.map((row) => (row[4] * 180) / Math.PI);
  const residual = [];
  let lo = 0,
    hi = 0,
    sum = 0;
  for (let i = 0; i < trace.length; i++) {
    while (hi < trace.length && times[hi] <= times[i] + window / 2) sum += pitch[hi++];
    while (times[lo] < times[i] - window / 2) sum -= pitch[lo++];
    residual.push(pitch[i] - sum / (hi - lo));
  }
  return residual;
}

/** Summary row for one route run. */
export function routeMetrics(trace) {
  const jerk = cameraJerk(trace);
  const pitch = trace.map((row) => (row[4] * 180) / Math.PI);
  return {
    frames: trace.length,
    seconds: +trace.reduce((sum, row) => sum + row[0], 0).toFixed(2),
    jerkP50: +percentile(jerk, 0.5).toFixed(2),
    jerkP99: +percentile(jerk, 0.99).toFixed(2),
    clipFrames: trace.filter((row) => row[5]).length,
    blockedFrames: trace.filter((row) => row[6]).length,
    pitchVarianceDeg2: +variance(pitch).toFixed(4),
    pitchResidualVarianceDeg2: +variance(pitchResidual(trace)).toFixed(4),
  };
}

/** Relative change from `before` to `after` (negative = reduction). */
export function change(before, after) {
  return before ? (after - before) / before : NaN;
}
