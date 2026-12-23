import { describe, expect, it } from "vitest";
import {
  GRAPHICS_PRESETS,
  rainDrops,
  streamingDistances,
  migrateGraphicsQuality,
  parseGraphicsPreset,
  presetDefinition,
} from "./graphics-presets";

describe("graphics presets", () => {
  it("keeps the original rain field on High and scales the same seeded field across tiers", () => {
    expect(rainDrops("high")).toBe(3400);
    expect(rainDrops("low")).toBeLessThan(rainDrops("medium"));
    expect(rainDrops("medium")).toBeLessThan(rainDrops("high"));
    expect(rainDrops("high")).toBeLessThan(rainDrops("ultra"));
  });
  it("maps legacy quality names without losing player intent", () => {
    expect(migrateGraphicsQuality("fast")).toBe("low");
    expect(migrateGraphicsQuality("balanced")).toBe("medium");
    expect(migrateGraphicsQuality("cinematic")).toBe("high");
    expect(migrateGraphicsQuality("ultra")).toBe("ultra");
    expect(migrateGraphicsQuality("corrupt")).toBeUndefined();
  });

  it("keeps auto and custom as modes while resolving them through High defaults", () => {
    expect(parseGraphicsPreset("auto")).toBe("auto");
    expect(parseGraphicsPreset("custom")).toBe("custom");
    expect(presetDefinition("auto")).toEqual(GRAPHICS_PRESETS.high);
    expect(presetDefinition("custom")).toEqual(GRAPHICS_PRESETS.high);
  });

  it("defines a complete monotonic quality ladder", () => {
    const { low, medium, high, ultra } = GRAPHICS_PRESETS;
    expect(low.shadows.distanceM).toBeLessThan(medium.shadows.distanceM);
    expect(medium.shadows.distanceM).toBeLessThan(high.shadows.distanceM);
    expect(high.shadows.distanceM).toBeLessThan(ultra.shadows.distanceM);
    expect(low.textures.anisotropy).toBeLessThan(medium.textures.anisotropy);
    expect(medium.textures.anisotropy).toBeLessThanOrEqual(high.textures.anisotropy);
    expect(high.maxDevicePixelRatio).toBe(2);
    for (const preset of Object.values(GRAPHICS_PRESETS)) {
      expect(preset.renderScale).toBeGreaterThan(0.5);
      expect(preset.renderScale).toBeLessThanOrEqual(1);
      expect(preset.shadows.cascades).toBeGreaterThanOrEqual(2);
      expect(preset.shadows.cascades).toBeLessThanOrEqual(4);
    }
  });
});

it("keeps loaded detail inside the streaming and eviction radii", () => {
  for (const id of ["low", "medium", "high", "ultra"] as const) {
    const preset = GRAPHICS_PRESETS[id];
    const band = streamingDistances(id);
    expect(band.viewDistance).toEqual(preset.viewDistanceM);
    expect(band.lod0Distance).toBeLessThan(band.viewDistance);
    expect(band.unloadDistance).toBeGreaterThan(band.viewDistance);
    expect(streamingDistances(id, true).viewDistance).toBeLessThan(band.viewDistance);
  }
});
