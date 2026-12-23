import { describe, expect, it } from "vitest";
import { createWaterMaterial, disposeWaterMaterial } from "./water-material";

describe("water material", () => {
  it("keeps wave noise on hardware and flat fresnel on software", () => {
    const full = createWaterMaterial();
    const fast = createWaterMaterial({ software: true });
    expect(full.material.fragmentShader).toContain("lisboaValueNoise");
    expect(full.material.fragmentShader).toContain("waterNormal");
    expect(fast.material.fragmentShader).not.toContain("lisboaValueNoise");
    expect(fast.material.fragmentShader).not.toContain("waterNormal");
    expect(fast.material.fragmentShader).not.toContain("pow(");
    expect(fast.material.fragmentShader).toContain("uSkyZenith");
    expect(fast.material.fragmentShader).toContain("uDeepColor");
    expect(fast.material.userData.software).toBe(true);
    expect(full.material.userData.software).toBe(false);
    disposeWaterMaterial(full.material);
    disposeWaterMaterial(fast.material);
  });
});
