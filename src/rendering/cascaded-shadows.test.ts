import { describe, expect, it } from "vitest";
import { cascadedShadowPreset } from "./cascaded-shadows";

describe("cascaded shadow presets", () => {
  it("scales cascade count, resolution and distance by quality", () => {
    expect(cascadedShadowPreset("fast")).toEqual({ cascades: 2, mapSize: 1024, distanceM: 220 });
    expect(cascadedShadowPreset("balanced").cascades).toBe(3);
    expect(cascadedShadowPreset("cinematic").distanceM).toBe(650);
    expect(cascadedShadowPreset("ultra").mapSize).toBe(2048);
    expect(cascadedShadowPreset("cinematic").mapSize).toBe(1536);
  });
});
