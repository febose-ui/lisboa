import { ShaderLib, ShaderMaterial, Texture } from "three";
import { expect, it } from "vitest";
import { weightOcclusion, writeLightMask } from "./indirect-occlusion";

it("writes the light mask after all supported opaque lighting models resolve", () => {
  for (const library of [
    ShaderLib.standard,
    ShaderLib.physical,
    ShaderLib.lambert,
    ShaderLib.phong,
  ]) {
    const source = writeLightMask(library.fragmentShader);
    expect(source.indexOf("float lisboaShare")).toBeGreaterThan(
      source.indexOf("#include <opaque_fragment>"),
    );
    expect(source).toContain("!defined(USE_TRANSMISSION)");
  }
});
it("reads the resolved light mask separately from the denoised occlusion", () => {
  const scene = new Texture(),
    material = new ShaderMaterial();
  weightOcclusion(material, scene);
  expect(material.uniforms.lisboaScene?.value).toBe(scene);
  expect(material.fragmentShader).toContain("texture2D(tDiffuse");
});
