import { describe, expect, it } from "vitest";
import { COLOUR_LOOKS } from "../game/colour-grade";
import { Texture } from "three";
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

  it("samples GPU exposure only when a source is wired and tone mapping is on", () => {
    const graded = createGradedOutput();
    const shader = graded.pass.material.fragmentShader;
    expect(shader).toContain("texture2D(gradeAdaptation, vec2(0.5)).g");
    // Exposure must scale the HDR colour before the tone curve, as
    // toneMappingExposure does, and never when tone mapping is off.
    expect(shader.indexOf("gradeAdaptation, vec2")).toBeLessThan(
      shader.indexOf("ToneMapping( gl_FragColor.rgb )"),
    );
    expect(shader).toMatch(/#if defined\( LINEAR_TONE_MAPPING \)[^\n]*\nif \(gradeUseAdaptation/);
    expect(graded.pass.uniforms.gradeUseAdaptation!.value).toBe(0);
    const source = { value: new Texture() };
    graded.setExposureSource(source);
    expect(graded.pass.material.uniforms.gradeAdaptation).toBe(source);
    expect(graded.pass.uniforms.gradeUseAdaptation!.value).toBe(1);
    source.value = new Texture();
    expect(graded.pass.material.uniforms.gradeAdaptation!.value).toBe(source.value);
    graded.setExposureSource(null);
    expect(graded.pass.uniforms.gradeUseAdaptation!.value).toBe(0);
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
