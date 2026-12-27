import { GRAPHICS_PRESETS } from "../game/graphics-presets";
import type { AntiAliasingMode } from "../game/graphics-presets";

export type RuntimeGraphicsQuality = import("../game/graphics-presets").ResolvedPreset;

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
    // TAA resolves geometry and shading aliasing over time. A multisample
    // buffer or a morphological pass on top only spends bandwidth.
    samples: mode === "msaa-smaa" ? 4 : 0,
    fxaa: mode === "fxaa",
    smaa: mode === "smaa" || mode === "msaa-smaa",
    temporal: mode === "taa",
  };
}

export function defaultAntiAliasingMode(quality: RuntimeGraphicsQuality): AntiAliasingMode {
  return GRAPHICS_PRESETS[quality].antiAliasing;
}
