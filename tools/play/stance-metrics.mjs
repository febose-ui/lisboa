// R10 foot-slide metric. Pure functions over a QA foot trace: rows of
// [step s, left x, y, z, right x, y, z, gait phase, run weight, locomotion weight]
// (ankle bones, world metres). Stance is the gait's own planted interval
// (src/game/gait.ts: the left foot strikes at phase 0, the right at 0.5, and
// stays down for 0.54 − 0.22·run of the cycle).

export function stanceFraction(run) {
  return 0.54 - 0.22 * run;
}

/**
 * Stance segments for one foot during full locomotion. Drift is the largest
 * horizontal distance from the contact frame, so a planted foot reads 0 and a
 * skating one reads its slide. `trim` drops that share of the stance at both
 * ends (heel strike and toe-off), 0 by default.
 */
export function stanceDrift(trace, foot, { trim = 0, minFrames = 4 } = {}) {
  const offset = foot === "left" ? 1 : 4;
  const shift = foot === "left" ? 0 : 0.5;
  const planted = trace.map((row) => {
    if (row[9] < 0.999) return false;
    const t = (row[7] + shift) % 1;
    const stance = stanceFraction(row[8]);
    return t >= stance * trim && t < stance * (1 - trim);
  });
  const segments = [];
  for (let i = 0; i < trace.length;) {
    if (!planted[i]) {
      i++;
      continue;
    }
    let end = i;
    // A wrap in local phase starts a new stance even without a gap frame.
    while (
      end + 1 < trace.length &&
      planted[end + 1] &&
      (trace[end + 1][7] + shift) % 1 >= (trace[end][7] + shift) % 1
    )
      end++;
    if (end - i + 1 >= minFrames) {
      const x0 = trace[i][offset],
        z0 = trace[i][offset + 2];
      let drift = 0;
      for (let k = i; k <= end; k++)
        drift = Math.max(drift, Math.hypot(trace[k][offset] - x0, trace[k][offset + 2] - z0));
      segments.push({ start: i, frames: end - i + 1, drift });
    }
    i = end + 1;
  }
  return segments;
}

/** Both feet, summarised in centimetres. Segments touching the trace ends are dropped. */
export function footSlide(trace, options) {
  const result = {};
  for (const foot of ["left", "right"]) {
    const segments = stanceDrift(trace, foot, options).filter(
      ({ start, frames }) => start > 0 && start + frames < trace.length,
    );
    const drifts = segments.map(({ drift }) => drift * 100).sort((a, b) => a - b);
    result[foot] = {
      stances: segments.length,
      driftCmP50: drifts.length ? +drifts[Math.floor(drifts.length / 2)].toFixed(2) : null,
      driftCmMax: drifts.length ? +drifts.at(-1).toFixed(2) : null,
    };
  }
  return result;
}
