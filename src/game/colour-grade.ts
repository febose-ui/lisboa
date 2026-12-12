/** Data-driven colour grade mirrored by the post-processing shader. */
export interface ColourChannelCurve {
  readonly shadows: readonly [number, number, number];
  readonly midtones: readonly [number, number, number];
  readonly highlights: readonly [number, number, number];
}

export interface ColourGradeSettings {
  readonly saturation: number;
  readonly contrast: number;
  readonly whiteBalance: readonly [number, number, number];
  readonly liftGammaGain: ColourChannelCurve;
  readonly vignette: { readonly strength: number; readonly shape: number };
  readonly grain: number;
  readonly chromaticAberration: number;
}

export type ColourLookName = "lisboa" | "natural" | "golden" | "noir-night";

const neutralCurve: ColourChannelCurve = {
  shadows: [0, 0, 0],
  midtones: [1, 1, 1],
  highlights: [1, 1, 1],
};

export const COLOUR_LOOKS: Readonly<Record<ColourLookName, ColourGradeSettings>> = Object.freeze({
  lisboa: {
    saturation: 1.08,
    contrast: 1.045,
    whiteBalance: [1.018, 1.0, 0.982],
    liftGammaGain: {
      shadows: [0.012, 0.005, -0.007],
      midtones: [1.0, 1.0, 0.992],
      highlights: [1.018, 1.006, 0.975],
    },
    vignette: { strength: 0.14, shape: 1.45 },
    grain: 0.012,
    chromaticAberration: 0,
  },
  natural: {
    saturation: 1.0,
    contrast: 1.0,
    whiteBalance: [1, 1, 1],
    liftGammaGain: neutralCurve,
    vignette: { strength: 0.04, shape: 1.6 },
    grain: 0,
    chromaticAberration: 0,
  },
  golden: {
    saturation: 1.1,
    contrast: 1.06,
    whiteBalance: [1.055, 1.0, 0.935],
    liftGammaGain: {
      shadows: [0.018, 0.006, -0.012],
      midtones: [1.025, 1.0, 0.955],
      highlights: [1.045, 1.01, 0.94],
    },
    vignette: { strength: 0.18, shape: 1.35 },
    grain: 0.016,
    chromaticAberration: 0,
  },
  "noir-night": {
    saturation: 0.82,
    contrast: 1.12,
    whiteBalance: [0.94, 1.0, 1.08],
    liftGammaGain: {
      shadows: [-0.006, 0.0, 0.018],
      midtones: [0.965, 1.0, 1.04],
      highlights: [0.97, 1.0, 1.06],
    },
    vignette: { strength: 0.24, shape: 1.2 },
    grain: 0.025,
    chromaticAberration: 0,
  },
});

export function luminance(rgb: readonly [number, number, number]) {
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Pure reference implementation of the display-referred grade. */
export function applyColourGrade(
  input: readonly [number, number, number],
  grade: ColourGradeSettings,
): readonly [number, number, number] {
  const balanced = [
    input[0] * grade.whiteBalance[0],
    input[1] * grade.whiteBalance[1],
    input[2] * grade.whiteBalance[2],
  ] as [number, number, number];
  const luma = luminance(balanced);
  const shadowWeight = 1 - smoothstep(0.08, 0.42, luma);
  const highlightWeight = smoothstep(0.38, 0.82, luma);
  const midWeight = Math.max(0, 1 - shadowWeight - highlightWeight);
  const out = balanced.map((channel, index) => {
    const curved =
      channel +
      grade.liftGammaGain.shadows[index]! * shadowWeight +
      (grade.liftGammaGain.midtones[index]! - 1) * midWeight * channel +
      (grade.liftGammaGain.highlights[index]! - 1) * highlightWeight * channel;
    const saturated = luma + (curved - luma) * grade.saturation;
    return (saturated - 0.5) * grade.contrast + 0.5;
  }) as [number, number, number];
  return out.map((channel) => Math.max(0, Math.min(1, channel))) as [number, number, number];
}

export function vignetteMultiplier(
  uvX: number,
  uvY: number,
  grade: Pick<ColourGradeSettings, "vignette">,
) {
  const x = uvX - 0.5;
  const y = uvY - 0.5;
  const radius = Math.pow(Math.hypot(x, y) * Math.SQRT2, grade.vignette.shape);
  return Math.max(0, 1 - grade.vignette.strength * radius);
}
