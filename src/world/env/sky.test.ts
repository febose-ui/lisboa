import { describe, expect, it } from "vitest";
import { createSkyDome, skyPalette } from "./sky";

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

  it("uses a noise-free gradient dome on software renderers", () => {
    const full = createSkyDome();
    const fast = createSkyDome({ software: true });
    expect(full.material.fragmentShader).toContain("lisboaFbm");
    expect(full.material.fragmentShader).toContain("skyStars");
    expect(fast.material.fragmentShader).not.toContain("lisboaFbm");
    expect(fast.material.fragmentShader).not.toContain("skyStars");
    expect(fast.material.fragmentShader).not.toContain("pow(");
    expect(fast.material.vertexShader).toContain("lisboaSkyGradient");
    expect(fast.mesh.renderOrder).toBeGreaterThan(0);
    expect(fast.material.depthTest).toBe(true);
    expect(fast.material.userData.software).toBe(true);
    expect(full.material.userData.software).toBe(false);
    full.dispose();
    fast.dispose();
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
