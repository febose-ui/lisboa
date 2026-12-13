import { describe, expect, it } from "vitest";
import { ShaderChunk, ShaderLib } from "three";
import { addCloudLight, cloudShadowStrength, patchCloudShadows } from "./cloud-shadows";

const ANCHOR = "uniform vec3 lisboaLightDirection;";

function lit() {
  return ShaderLib.standard.fragmentShader
    .replace("#include <fog_pars_fragment>", "#include <fog_pars_fragment>\n" + ANCHOR)
    .replace("#include <lights_fragment_begin>", ShaderChunk.lights_fragment_begin);
}

describe("cloud shadows", () => {
  it("scales every directional light by one cloud term computed per fragment", () => {
    const source = addCloudLight(patchCloudShadows(lit(), ANCHOR), "-lisboaLightDirection");
    const calls = source.match(/getDirectionalLightInfo\([^;]*directLight\s*\);/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);
    expect(source.split("directLight.color *= lisboaCloudLight;").length - 1).toBe(calls.length);
    const declared = source.indexOf("float lisboaCloudLight =");
    expect(declared).toBeGreaterThan(source.indexOf("void main()"));
    expect(declared).toBeLessThan(source.indexOf("directLight.color *= lisboaCloudLight;"));
    expect(source).toContain("vec2 lisboaCloudField(");
  });

  it("anchors the shadow field to the world, not to the camera", () => {
    const source = patchCloudShadows(lit(), ANCHOR);
    const shade = source.slice(source.indexOf("float lisboaCloudShade("));
    const body = shade.slice(0, shade.indexOf("\n}") + 2);
    expect(body).toContain("lisboaCloudField(");
    expect(body).not.toContain("cameraPosition");
  });

  it("leaves shaders without the anchor or with their own clouds alone", () => {
    const plain = ShaderLib.standard.fragmentShader;
    expect(patchCloudShadows(plain, ANCHOR)).toBe(plain);
    const once = patchCloudShadows(lit(), ANCHOR);
    expect(patchCloudShadows(once, ANCHOR)).toBe(once);
    expect(addCloudLight(plain, "vec3(0.0,1.0,0.0)")).toBe(plain);
  });

  it("is strongest under broken cloud and fades under a closed deck", () => {
    expect(cloudShadowStrength(0.5)).toBeCloseTo(0.72, 6);
    expect(cloudShadowStrength(1)).toBe(0);
    expect(cloudShadowStrength(0.875)).toBeCloseTo(0.36, 6);
  });
});
