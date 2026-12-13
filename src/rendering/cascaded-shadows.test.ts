import { describe, expect, it } from "vitest";
import { GRAPHICS_PRESETS } from "../game/graphics-presets";
import { CASCADE_SPLIT_LAMBDA } from "./cascaded-shadows";
import { cascadeSplits } from "./cascades";

describe("cascaded shadow presets", () => {
  it("scales cascade count, resolution and distance by quality", () => {
    expect(GRAPHICS_PRESETS.low.shadows).toMatchObject({
      cascades: 2,
      mapSize: 1024,
      distanceM: 180,
    });
    expect(GRAPHICS_PRESETS.medium.shadows.cascades).toBe(3);
    expect(GRAPHICS_PRESETS.high.shadows.distanceM).toBe(620);
    expect(GRAPHICS_PRESETS.ultra.shadows.mapSize).toBe(2048);
    expect(GRAPHICS_PRESETS.high.shadows.mapSize).toBe(1536);
  });

  it("keeps the near cascade tight enough for crisp contact shadows", () => {
    const splits = cascadeSplits({
      cascades: 4,
      nearM: 0.1,
      farM: GRAPHICS_PRESETS.high.shadows.distanceM,
      lambda: CASCADE_SPLIT_LAMBDA,
    });
    expect(splits[1]).toBeGreaterThan(18);
    expect(splits[1]).toBeLessThan(22);
  });
});
