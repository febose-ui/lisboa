import { describe, expect, it } from "vitest";
import { CASCADE_SPLIT_LAMBDA, cascadedShadowPreset } from "./cascaded-shadows";
import { cascadeSplits } from "./cascades";

describe("cascaded shadow presets", () => {
  it("scales cascade count, resolution and distance by quality", () => {
    expect(cascadedShadowPreset("fast")).toEqual({ cascades: 2, mapSize: 1024, distanceM: 220 });
    expect(cascadedShadowPreset("balanced").cascades).toBe(3);
    expect(cascadedShadowPreset("cinematic").distanceM).toBe(650);
    expect(cascadedShadowPreset("ultra").mapSize).toBe(2048);
    expect(cascadedShadowPreset("cinematic").mapSize).toBe(1536);
  });

  it("keeps the near cascade tight enough for crisp contact shadows", () => {
    const splits = cascadeSplits({
      cascades: 4,
      nearM: 0.1,
      farM: 650,
      lambda: CASCADE_SPLIT_LAMBDA,
    });
    expect(splits[1]).toBeGreaterThan(18);
    expect(splits[1]).toBeLessThan(22);
  });
});
