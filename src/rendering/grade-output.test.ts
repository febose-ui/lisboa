import { describe, expect, it } from "vitest";
import { COLOUR_LOOKS } from "../game/colour-grade";
import { createGradedOutput } from "./grade-output";

describe("graded output pass", () => {
  it("injects typed uniforms and the grading shader once", () => {
    const graded = createGradedOutput();
    expect(graded.pass.uniforms.gradeSaturation).toBeDefined();
    expect(graded.pass.uniforms.gradeWhiteBalance).toBeDefined();
    expect(graded.pass.material.fragmentShader.match(/gradeSaturation/g)?.length).toBeGreaterThan(
      1,
    );
    expect(graded.pass.material.fragmentShader).toContain("lisboaGrainHash");
  });

  it("updates every uniform from the selected look", () => {
    const graded = createGradedOutput();
    expect(graded.pass.uniforms.gradeGrain!.value).toBe(0);
    expect(graded.pass.uniforms.gradeLutSize!.value).toBe(32);
    const lut = graded.pass.uniforms.gradeLut!.value;
    graded.setLook("lisboa", true, false);
    expect(graded.pass.uniforms.gradeLut!.value).toBe(lut);
    expect(graded.pass.uniforms.gradeGrain!.value).toBeGreaterThan(0);
    expect(graded.pass.uniforms.gradeVignetteStrength!.value).toBe(0);
    graded.setLook("noir-night", true);
    const look = COLOUR_LOOKS["noir-night"];
    expect(graded.pass.uniforms.gradeSaturation!.value).toBe(look.saturation);
    expect(graded.pass.uniforms.gradeContrast!.value).toBe(look.contrast);
    expect(graded.pass.uniforms.gradeVignetteStrength!.value).toBe(look.vignette.strength);
    expect(graded.pass.uniforms.gradeGrain!.value).toBe(look.grain);
  });
});
