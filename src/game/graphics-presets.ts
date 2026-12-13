/** Shared graphics settings for display, streaming, population and rendering. */
export type GraphicsPresetId = "low" | "medium" | "high" | "ultra" | "auto" | "custom";
export type ResolvedPreset = Exclude<GraphicsPresetId, "auto" | "custom">;
export type AntiAliasingMode = "off" | "fxaa" | "smaa" | "msaa-smaa" | "taa";
export type ShadowFilterMode = "pcf" | "pcss" | "vsm";
export type AmbientOcclusionMode = "off" | "cheap" | "gtao";
export type ReflectionMode = "off" | "analytic" | "screen-space" | "planar";
export type ColourLook = "lisboa" | "natural" | "golden" | "noir-night";
export type TextureQuality = "low" | "medium" | "high" | "ultra";
export type FrameRateCap = 30 | 60 | 120;

export interface GraphicsPresetDefinition {
  readonly label: string;
  readonly installationMs: number;
  readonly localLights: number;
  readonly settParallax: boolean;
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
  /** Planar reflection updates per second; zero when the mode is not planar. */
  readonly planarReflectionHz: number;
  readonly iblUpdatesPerMinute: number;
  readonly textures: { readonly size: TextureQuality; readonly anisotropy: number };
  readonly viewDistanceM: number;
  readonly unloadDistanceM: number;
  readonly lod0DistanceM: number;
  readonly pixelBudget: number;
  readonly hdr: boolean;
  readonly lodMultiplier: number;
  readonly pedestrianShadowDistanceM: number;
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
    installationMs: 1,
    localLights: 0,
    settParallax: false,
    unloadDistanceM: 850,
    lod0DistanceM: 230,
    pixelBudget: 1920 * 1080,
    hdr: false,
    renderScale: 0.8,
    maxDevicePixelRatio: 1,
    antiAliasing: "fxaa",
    shadows: { cascades: 2, mapSize: 1024, distanceM: 180, filter: "pcf" },
    ambientOcclusion: { mode: "off", resolution: 0 },
    bloom: false,
    reflections: "analytic",
    planarReflectionHz: 0,
    iblUpdatesPerMinute: 1,
    textures: { size: "low", anisotropy: 4 },
    viewDistanceM: 650,
    lodMultiplier: 0.68,
    pedestrianShadowDistanceM: 0,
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
    installationMs: 1.5,
    localLights: 0,
    settParallax: false,
    unloadDistanceM: 1070,
    lod0DistanceM: 285,
    pixelBudget: 4_000_000,
    hdr: false,
    renderScale: 0.9,
    maxDevicePixelRatio: 1.35,
    antiAliasing: "smaa",
    shadows: { cascades: 3, mapSize: 1536, distanceM: 320, filter: "pcf" },
    ambientOcclusion: { mode: "cheap", resolution: 0.5 },
    bloom: true,
    reflections: "analytic",
    planarReflectionHz: 0,
    iblUpdatesPerMinute: 2,
    textures: { size: "medium", anisotropy: 8 },
    viewDistanceM: 850,
    lodMultiplier: 0.84,
    pedestrianShadowDistanceM: 0,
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
    installationMs: 2,
    localLights: 64,
    settParallax: true,
    unloadDistanceM: 1450,
    lod0DistanceM: 340,
    pixelBudget: Infinity,
    hdr: true,
    renderScale: 0.85,
    maxDevicePixelRatio: 2,
    antiAliasing: "smaa",
    shadows: { cascades: 4, mapSize: 1536, distanceM: 620, filter: "pcss" },
    ambientOcclusion: { mode: "gtao", resolution: 0.55 },
    bloom: true,
    reflections: "planar",
    planarReflectionHz: 15,
    iblUpdatesPerMinute: 4,
    textures: { size: "high", anisotropy: 16 },
    viewDistanceM: 1180,
    lodMultiplier: 1,
    pedestrianShadowDistanceM: 40,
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
    installationMs: 2,
    localLights: 64,
    settParallax: true,
    unloadDistanceM: 1820,
    lod0DistanceM: 390,
    pixelBudget: Infinity,
    hdr: true,
    renderScale: 0.8,
    maxDevicePixelRatio: 2,
    antiAliasing: "smaa",
    shadows: { cascades: 4, mapSize: 2048, distanceM: 900, filter: "pcss" },
    ambientOcclusion: { mode: "gtao", resolution: 0.55 },
    bloom: true,
    reflections: "planar",
    planarReflectionHz: 30,
    iblUpdatesPerMinute: 8,
    textures: { size: "ultra", anisotropy: 16 },
    viewDistanceM: 1500,
    lodMultiplier: 1.15,
    pedestrianShadowDistanceM: 40,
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

export function migrateGraphicsQuality(value: unknown): ResolvedPreset | undefined {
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

export function rainDrops(quality: ResolvedPreset) {
  return Math.round(3400 * GRAPHICS_PRESETS[quality].weatherDensity);
}

export const SOFTWARE_PIXEL_BUDGET = 960 * 540;
export const SOFTWARE_DPR = 0.75;
export const LOD_HYSTERESIS = 24;
export function streamingDistances(quality: ResolvedPreset, software = false) {
  const preset = GRAPHICS_PRESETS[quality];
  return {
    viewDistance: software ? 565 : preset.viewDistanceM,
    unloadDistance: software ? 765 : preset.unloadDistanceM,
    lod0Distance: software ? 230 : preset.lod0DistanceM,
    lodHysteresis: LOD_HYSTERESIS,
  };
}

/** Shared adaptive resolution limits and timing windows for all presets. */
export const SCALE_POLICY = {
  min: 0.6,
  max: 1,
  step: 0.05,
  gpuDownMs: 180,
  gpuUpMs: 230,
  overload: 1.06,
  headroom: 0.79,

  /** Length of one judged window. */
  windowMs: 1000,
  /** A frame this much longer than the refresh interval counts as late. */
  lateFactor: 1.5,
  /** Step down when this share of a window's frames is late. */
  downShare: 0.3,
  /** A window this calm counts toward stepping back up. */
  calmShare: 0.03,
  /** Consecutive calm windows before stepping up. */
  calmWindows: 3,
  /** Time ignored after a change so its own hitch is not read as load. */
  settleMs: 1500,
} as const;
