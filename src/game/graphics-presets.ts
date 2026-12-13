/** Versioned graphics preset contract. Runtime integration lands in the visual overhaul phases. */
export type GraphicsPresetId = "low" | "medium" | "high" | "ultra" | "auto" | "custom";
export type LegacyGraphicsQuality = "fast" | "balanced" | "cinematic";
export type AntiAliasingMode = "off" | "fxaa" | "smaa" | "msaa-smaa" | "taa";
export type ShadowFilterMode = "pcf" | "pcss" | "vsm";
export type AmbientOcclusionMode = "off" | "cheap" | "gtao";
export type ReflectionMode = "off" | "analytic" | "screen-space" | "planar";
export type ColourLook = "lisboa" | "natural" | "golden" | "noir-night";
export type TextureQuality = "low" | "medium" | "high" | "ultra";
export type FrameRateCap = 30 | 60 | 120;

export interface GraphicsPresetDefinition {
  readonly label: string;
  readonly renderScale: number;
  readonly maxDevicePixelRatio: number;
  readonly antiAliasing: AntiAliasingMode;
  readonly shadows: {
    readonly cascades: number;
    readonly mapSize: number;
    readonly distanceM: number;
    readonly filter: ShadowFilterMode;
  };
  readonly ambientOcclusion: { readonly mode: AmbientOcclusionMode; readonly resolution: number };
  readonly bloom: boolean;
  readonly reflections: ReflectionMode;
  readonly iblUpdatesPerMinute: number;
  readonly textures: { readonly size: TextureQuality; readonly anisotropy: number };
  readonly viewDistanceM: number;
  readonly lodMultiplier: number;
  readonly vegetationDensity: number;
  readonly crowdDensity: number;
  readonly trafficDensity: number;
  readonly weatherDensity: number;
  readonly motionBlur: number;
  readonly photoDepthOfField: boolean;
  readonly volumetricShafts: boolean;
  readonly colourLook: ColourLook;
  readonly frameRateCap: FrameRateCap;
}

export const GRAPHICS_PRESETS: Readonly<
  Record<Exclude<GraphicsPresetId, "auto" | "custom">, GraphicsPresetDefinition>
> = Object.freeze({
  low: {
    label: "Low",
    renderScale: 0.8,
    maxDevicePixelRatio: 1,
    antiAliasing: "fxaa",
    shadows: { cascades: 2, mapSize: 1024, distanceM: 180, filter: "pcf" },
    ambientOcclusion: { mode: "off", resolution: 0 },
    bloom: false,
    reflections: "analytic",
    iblUpdatesPerMinute: 1,
    textures: { size: "low", anisotropy: 4 },
    viewDistanceM: 650,
    lodMultiplier: 0.68,
    vegetationDensity: 0.55,
    crowdDensity: 0.55,
    trafficDensity: 0.65,
    weatherDensity: 0.55,
    motionBlur: 0,
    photoDepthOfField: true,
    volumetricShafts: false,
    colourLook: "lisboa",
    frameRateCap: 60,
  },
  medium: {
    label: "Medium",
    renderScale: 0.9,
    maxDevicePixelRatio: 1.35,
    antiAliasing: "smaa",
    shadows: { cascades: 3, mapSize: 1536, distanceM: 320, filter: "pcf" },
    ambientOcclusion: { mode: "cheap", resolution: 0.5 },
    bloom: true,
    reflections: "analytic",
    iblUpdatesPerMinute: 2,
    textures: { size: "medium", anisotropy: 8 },
    viewDistanceM: 850,
    lodMultiplier: 0.84,
    vegetationDensity: 0.78,
    crowdDensity: 0.8,
    trafficDensity: 0.85,
    weatherDensity: 0.78,
    motionBlur: 0,
    photoDepthOfField: true,
    volumetricShafts: false,
    colourLook: "lisboa",
    frameRateCap: 60,
  },
  high: {
    label: "High",
    renderScale: 1,
    maxDevicePixelRatio: 2,
    antiAliasing: "msaa-smaa",
    shadows: { cascades: 4, mapSize: 1536, distanceM: 620, filter: "pcss" },
    ambientOcclusion: { mode: "gtao", resolution: 0.55 },
    bloom: true,
    reflections: "screen-space",
    iblUpdatesPerMinute: 4,
    textures: { size: "high", anisotropy: 16 },
    viewDistanceM: 1180,
    lodMultiplier: 1,
    vegetationDensity: 1,
    crowdDensity: 1,
    trafficDensity: 1,
    weatherDensity: 1,
    motionBlur: 0.18,
    photoDepthOfField: true,
    volumetricShafts: true,
    colourLook: "lisboa",
    frameRateCap: 60,
  },
  ultra: {
    label: "Ultra",
    renderScale: 1,
    maxDevicePixelRatio: 2,
    antiAliasing: "msaa-smaa",
    shadows: { cascades: 4, mapSize: 2048, distanceM: 900, filter: "pcss" },
    ambientOcclusion: { mode: "gtao", resolution: 0.75 },
    bloom: true,
    reflections: "planar",
    iblUpdatesPerMinute: 8,
    textures: { size: "ultra", anisotropy: 16 },
    viewDistanceM: 1500,
    lodMultiplier: 1.15,
    vegetationDensity: 1.15,
    crowdDensity: 1.1,
    trafficDensity: 1,
    weatherDensity: 1.15,
    motionBlur: 0.25,
    photoDepthOfField: true,
    volumetricShafts: true,
    colourLook: "lisboa",
    frameRateCap: 120,
  },
});

export function migrateGraphicsQuality(
  value: unknown,
): Exclude<GraphicsPresetId, "auto" | "custom"> | undefined {
  if (value === "fast" || value === "low") return "low";
  if (value === "balanced" || value === "medium") return "medium";
  if (value === "cinematic" || value === "high") return "high";
  if (value === "ultra") return "ultra";
  return undefined;
}

export function parseGraphicsPreset(value: unknown): GraphicsPresetId | undefined {
  if (value === "auto" || value === "custom") return value;
  return migrateGraphicsQuality(value);
}

export function presetDefinition(id: GraphicsPresetId): GraphicsPresetDefinition {
  return GRAPHICS_PRESETS[id === "auto" || id === "custom" ? "high" : id];
}
