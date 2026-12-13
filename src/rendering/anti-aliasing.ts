import type { AntiAliasingMode } from "../game/graphics-presets";

export type RuntimeGraphicsQuality = "ultra" | "cinematic" | "balanced" | "fast";

export interface AntiAliasingSpec {
  readonly mode: AntiAliasingMode;
  readonly samples: number;
  readonly fxaa: boolean;
  readonly smaa: boolean;
  readonly temporal: boolean;
}

export function antiAliasingSpec(mode: AntiAliasingMode): AntiAliasingSpec {
  return {
    mode,
    samples: mode === "msaa-smaa" || mode === "taa" ? 4 : 0,
    fxaa: mode === "fxaa",
    smaa: mode === "smaa" || mode === "msaa-smaa" || mode === "taa",
    temporal: mode === "taa",
  };
}

export function defaultAntiAliasingMode(quality: RuntimeGraphicsQuality): AntiAliasingMode {
  if (quality === "fast") return "fxaa";
  if (quality === "balanced") return "smaa";
  if (quality === "cinematic") return "msaa-smaa";
  return "taa";
}
