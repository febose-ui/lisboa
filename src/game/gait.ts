// Both rigs face -Z. Solve in local metres for the shared 42 cm thigh and
// 41 cm shin. The stance ankle travels backwards exactly as far as the root
// advances. During recovery a cubic reverses that velocity at both ends.
const thigh = 0.42;
const shin = 0.41;

function ankle(t: number, stride: number, run: number) {
  const stance = 0.54 - 0.22 * run;
  const u = Math.max(0, (t - stance) / (1 - stance));
  const forward = stride * (stance / 2 - t + u * u * (3 - 2 * u));
  const lift = (0.105 + 0.24 * run) * Math.sin(Math.PI * u) ** 2 * (1.35 - 0.7 * u);
  // Keep a little flex even at full extension. Either ankle may limit hip height.
  const ceiling = Math.sqrt(Math.max(0, (thigh + shin - 0.004) ** 2 - forward ** 2)) + lift;
  return { forward, lift, ceiling };
}

function solve(target: ReturnType<typeof ankle>, height: number) {
  const down = height - target.lift;
  const cosine = (down * down + target.forward ** 2 - thigh ** 2 - shin ** 2) / (2 * thigh * shin);
  const knee = -Math.acos(Math.max(-1, Math.min(1, cosine)));
  const hip =
    Math.atan2(target.forward, down) -
    Math.atan2(shin * Math.sin(knee), thigh + shin * Math.cos(knee));
  return { hip, knee };
}

/** Normalized cycle starting at left heel strike, full stride in local metres. */
export function sampleGait(phase: number, stride: number, run: number) {
  const left = ankle(phase, stride, run);
  const right = ankle((phase + 0.5) % 1, stride, run);
  const weight = Math.sin(2 * Math.PI * phase);
  const height = Math.min(
    left.ceiling,
    right.ceiling,
    0.79 - run * 0.06 + (0.024 + run * 0.07) * Math.cos((phase - 0.25 + 0.32 * run) * 4 * Math.PI),
  );
  return {
    left: solve(left, height),
    right: solve(right, height),
    bob: height - thigh - shin,
    weight,
    swing: Math.cos(phase * 2 * Math.PI),
  };
}
