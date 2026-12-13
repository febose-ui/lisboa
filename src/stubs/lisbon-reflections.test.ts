import { describe, expect, it } from "vitest";
import { dynamicSkyGradientPixels, type DynamicSkyReflectionState } from "./lisbon-reflections";

const colour = (r: number, g: number, b: number) => ({ r, g, b });
const base: DynamicSkyReflectionState = {
  zenith: colour(0.02, 0.06, 0.16),
  horizon: colour(0.12, 0.15, 0.18),
  ground: colour(0.04, 0.03, 0.02),
  sunTint: colour(1.0, 0.72, 0.42),
  sunDirection: [0, 0.65, 1],
  daylight: 1,
  sunset: 0,
  cloudCover: 0,
  night: 0,
};

function pixel(data: Uint8Array, width: number, x: number, y: number) {
  const index = (y * width + x) * 4;
  return [data[index]!, data[index + 1]!, data[index + 2]!] as const;
}

describe("dynamicSkyGradientPixels", () => {
  it("keeps the sunward sky brighter than the opposite horizon", () => {
    const width = 64;
    const height = 32;
    const data = dynamicSkyGradientPixels(base, width, height);
    // z+ is column 32 in this parameterisation; z- is column 0.
    const sunward = pixel(data, width, 32, 20);
    const opposite = pixel(data, width, 0, 20);
    expect(sunward[0] + sunward[1] + sunward[2]).toBeGreaterThan(
      opposite[0] + opposite[1] + opposite[2],
    );
  });

  it("dims the directional response under cloud cover", () => {
    const width = 64;
    const clear = dynamicSkyGradientPixels(base, width, 32);
    const cloudy = dynamicSkyGradientPixels({ ...base, cloudCover: 1 }, width, 32);
    const clearSun = pixel(clear, width, 32, 20);
    const cloudySun = pixel(cloudy, width, 32, 20);
    expect(cloudySun[0] + cloudySun[1] + cloudySun[2]).toBeLessThan(
      clearSun[0] + clearSun[1] + clearSun[2],
    );
  });

  it("leaves only a faint night horizon rather than daylight glow", () => {
    const width = 64;
    const night = dynamicSkyGradientPixels(
      {
        ...base,
        zenith: colour(0.002, 0.005, 0.02),
        horizon: colour(0.01, 0.018, 0.04),
        daylight: 0,
        night: 1,
        sunDirection: [0, -0.5, 1],
      },
      width,
      32,
    );
    const horizon = pixel(night, width, 32, 16);
    expect(Math.max(...horizon)).toBeLessThan(64);
  });
});
