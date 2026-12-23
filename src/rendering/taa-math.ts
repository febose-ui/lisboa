/** Pure maths for temporal anti-aliasing (see taa.ts). */

/** Radical inverse of `index` in `base`; index 1 is the first sample. */
export function halton(index: number, base: number) {
  let fraction = 1;
  let result = 0;
  let i = Math.max(0, Math.floor(index));
  while (i > 0) {
    fraction /= base;
    result += fraction * (i % base);
    i = Math.floor(i / base);
  }
  return result;
}

/** Sub-pixel offsets in [-0.5, 0.5) pixels from the Halton (2, 3) sequence. */
export function jitterSequence(length: number): ReadonlyArray<readonly [number, number]> {
  const count = Math.max(1, Math.floor(length));
  return Array.from({ length: count }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);
}

/**
 * Projection matrix entries that shift a perspective projection by a pixel
 * offset. Column-major elements 8 and 9 multiply view-space z, and clip w is
 * -z, so adding `-2 * offset / size` there moves NDC by `+2 * offset / size`.
 */
export function jitterTerms(offsetX: number, offsetY: number, width: number, height: number) {
  return {
    x: (-2 * offsetX) / Math.max(1, width),
    y: (-2 * offsetY) / Math.max(1, height),
  };
}

// Tuned on tram-wires-chiado, High 1920x1080, with tools/visual/shimmer.mjs
// (docs/perf/r12-shimmer.json). A wider clip box keeps one-pixel wires from
// being clipped back to the jittered sample every frame.
export const TAA_POLICY = {
  /** Samples in one jitter cycle. Eight Halton points cover the pixel evenly. */
  samples: 8,
  /** Weight of the current frame when history is valid and still. */
  stillBlend: 0.04,
  /**
   * Weight of the current frame once the camera has held still for
   * `settleFrames`. A still view converges towards the full supersampled
   * average instead of carrying a few percent of every jitter offset; moving
   * objects still raise their weight through their motion vectors.
   */
  settledBlend: 0.006,
  /** Frames of a motionless camera over which the weight eases to settled. */
  settleFrames: 64,
  /** Upper bound on the current frame's weight under fast motion. */
  movingBlend: 0.3,
  /** Extra current-frame weight per pixel of reprojected motion. */
  blendPerPixel: 0.015,
  /** Neighbourhood box half-width in standard deviations. */
  clipGamma: 2,
  /** A camera step larger than this many metres in one frame is a cut. */
  cutMetres: 12,
  /** Sharpening added after the temporal resolve softens texture detail. */
  sharpenBoost: 0.05,
} as const;

/** Current-frame weight for a history sample that moved `pixels` on screen. */
export function temporalBlend(pixels: number, valid: boolean) {
  if (!valid || !Number.isFinite(pixels)) return 1;
  return Math.min(
    TAA_POLICY.movingBlend,
    TAA_POLICY.stillBlend + Math.max(0, pixels) * TAA_POLICY.blendPerPixel,
  );
}

/** Luma-weighted tonemap used so single bright samples cannot dominate history. */
export function karisWeight(r: number, g: number, b: number) {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1 / (1 + Math.max(0, luma));
}

export function rgbToYCoCg(r: number, g: number, b: number): [number, number, number] {
  return [0.25 * r + 0.5 * g + 0.25 * b, 0.5 * r - 0.5 * b, -0.25 * r + 0.5 * g - 0.25 * b];
}

export function yCoCgToRgb(y: number, co: number, cg: number): [number, number, number] {
  return [y + co - cg, y + cg, y - co - cg];
}

/**
 * Clip a history colour toward the neighbourhood mean so it lies inside the
 * axis-aligned box `mean ± extent`. Points already inside are unchanged.
 */
export function clipToBox(
  history: readonly [number, number, number],
  mean: readonly [number, number, number],
  extent: readonly [number, number, number],
): [number, number, number] {
  let scale = 1;
  for (let i = 0; i < 3; i++) {
    const offset = history[i]! - mean[i]!;
    const limit = Math.max(1e-6, extent[i]!);
    if (Math.abs(offset) > limit) scale = Math.min(scale, limit / Math.abs(offset));
  }
  return [
    mean[0] + (history[0] - mean[0]) * scale,
    mean[1] + (history[1] - mean[1]) * scale,
    mean[2] + (history[2] - mean[2]) * scale,
  ];
}

/** True when the camera jumped far enough that history describes another place. */
export function isCameraCut(
  previous: readonly [number, number, number] | undefined,
  current: readonly [number, number, number],
) {
  if (!previous) return true;
  return (
    Math.hypot(current[0] - previous[0], current[1] - previous[1], current[2] - previous[2]) >
    TAA_POLICY.cutMetres
  );
}

/**
 * Current-frame weight for still pixels after the camera has been motionless
 * for `stillFrames` frames. It eases from `still` to `settled` so a camera that
 * stops does not snap from responsive to converged.
 */
export function settlingBlend(
  stillFrames: number,
  still: number = TAA_POLICY.stillBlend,
  settled: number = TAA_POLICY.settledBlend,
  frames: number = TAA_POLICY.settleFrames,
) {
  const t = Math.min(1, Math.max(0, stillFrames) / Math.max(1, frames));
  return still + (Math.min(still, settled) - still) * t;
}

/**
 * Minimum current-frame weight `frames` resolves after a history reset: an
 * exact running mean (1/2, 1/3, ...) so the first jitter cycle averages
 * evenly instead of leaving the first, aliased sample dominant.
 */
export function accumulationWeight(frames: number) {
  return 1 / (Math.max(0, Math.floor(frames)) + 1);
}
