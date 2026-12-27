import { describe, expect, it } from "vitest";
import { skyPalette } from "./sky";

describe("sky palette", () => {
  it("darkens and blues the dome at night", () => {
    const noon = skyPalette(70);
    const night = skyPalette(-24);
    expect(noon.zenith.getHex()).not.toBe(night.zenith.getHex());
    expect(night.zenith.r + night.zenith.g + night.zenith.b).toBeLessThan(
      (noon.zenith.r + noon.zenith.g + noon.zenith.b) * 0.3,
    );
    expect(night.night).toBe(1);
    expect(noon.daylight).toBeGreaterThan(0.95);
    expect(night.exposure).toBeGreaterThan(noon.exposure);
  });

  it("keeps the sunset glow to a band around the horizon", () => {
    expect(skyPalette(0).sunset).toBeGreaterThan(0.8);
    expect(skyPalette(8).sunset).toBeGreaterThan(0.3);
    expect(skyPalette(8).sunset).toBeLessThan(0.9);
    expect(skyPalette(40).sunset).toBe(0);
    expect(skyPalette(-24).sunset).toBe(0);
  });

  it("keeps overcast night clouds dimly lit by the city instead of black", () => {
    const clearNight = skyPalette(-24, { cloudCover: 0.05 });
    const rainyNight = skyPalette(-24, { cloudCover: 0.93, precipitation: 0.78 });
    const luminance = (colour: { r: number; g: number; b: number }) =>
      colour.r * 0.2126 + colour.g * 0.7152 + colour.b * 0.0722;
    expect(luminance(rainyNight.cloudShadow)).toBeGreaterThan(
      luminance(clearNight.cloudShadow) * 1.5,
    );
    expect(luminance(rainyNight.cloudShadow)).toBeLessThan(0.025);
    expect(rainyNight.cloudShadow.r).toBeGreaterThan(rainyNight.cloudShadow.b * 0.55);
  });

  it("desaturates the dome under overcast weather", () => {
    const spread = (colour: { r: number; g: number; b: number }) =>
      Math.max(colour.r, colour.g, colour.b) - Math.min(colour.r, colour.g, colour.b);
    const clear = skyPalette(40, { cloudCover: 0.05 });
    const overcast = skyPalette(40, { cloudCover: 1, precipitation: 0.6 });
    expect(spread(overcast.zenith)).toBeLessThan(spread(clear.zenith));
    expect(spread(overcast.fog)).toBeLessThan(spread(clear.fog));
    expect(overcast.fog.getHex()).not.toBe(clear.fog.getHex());
  });
});

it("scatters city lights into a cooler night horizon and the river fog", () => {
  const clear = skyPalette(-22),
    cloud = skyPalette(-22, { cloudCover: 1 });
  expect(clear.horizon.b).toBeGreaterThan(clear.horizon.r);
  expect(clear.horizon.g).toBeGreaterThan(clear.zenith.g);
  expect(clear.fog.g).toBeCloseTo(clear.horizon.g);
  expect(cloud.horizon.g).toBeGreaterThan(clear.horizon.g);
});
