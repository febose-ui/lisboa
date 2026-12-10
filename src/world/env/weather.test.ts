import { describe, expect, it } from "vitest";
import type { WeatherState } from "../../contracts";
import { damp, resolveWeather } from "./weather";

const clear: WeatherState = { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 };

describe("weather response", () => {
  it("keeps clear weather dry and thin", () => {
    const resolved = resolveWeather(clear, 0, 1);
    expect(resolved.precipitation).toBe(0);
    expect(resolved.rainIntensity).toBe(0);
    expect(resolved.wetness).toBe(0);
    expect(resolved.fogDensity).toBeLessThan(0.0005);
  });

  it("raises rain, wetness and fog density", () => {
    const rain = resolveWeather({ ...clear, kind: "rain" }, 0, 20);
    const fog = resolveWeather({ ...clear, kind: "fog" }, 0, 20);
    expect(rain.rainIntensity).toBeGreaterThan(0.7);
    expect(rain.wetness).toBeGreaterThan(0.5);
    expect(fog.fogDensity).toBeGreaterThan(rain.fogDensity);
    expect(fog.mist).toBeGreaterThan(rain.mist);
  });

  it("lets explicit channels raise the preset", () => {
    const resolved = resolveWeather(
      { kind: "clear", cloudCover: 0.9, precipitation: 0.5, fog: 0.4 },
      0,
      1,
    );
    expect(resolved.cloudCover).toBe(0.9);
    expect(resolved.precipitation).toBe(0.5);
    expect(resolved.fog).toBe(0.4);
  });

  it("wets quickly and dries slowly", () => {
    let wet = 0;
    for (let step = 0; step < 12; step++) {
      wet = resolveWeather({ ...clear, kind: "rain" }, wet, 3).wetness;
    }
    expect(wet).toBeGreaterThan(0.7);
    const afterOneSecond = resolveWeather(clear, wet, 1).wetness;
    const afterTwentySeconds = resolveWeather(clear, wet, 20).wetness;
    expect(afterOneSecond).toBeLessThan(wet);
    expect(afterTwentySeconds).toBeLessThan(afterOneSecond);
    expect(afterTwentySeconds).toBeGreaterThan(0.6);
  });

  it("damps without overshoot in either direction", () => {
    expect(damp(0, 1, 0, 10)).toBe(0);
    expect(damp(0, 1, 10, 10)).toBeCloseTo(0.632, 3);
    expect(damp(1, 0, 10, 10)).toBeCloseTo(0.368, 3);
    expect(damp(1, 0, 1000, 10)).toBeCloseTo(0, 6);
  });
});
