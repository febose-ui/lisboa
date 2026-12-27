import { describe, expect, it } from "vitest";
import { BoxGeometry, MeshStandardMaterial, ShaderChunk, ShaderLib } from "three";
import {
  SKY_VIEW_ATTRIBUTE,
  applySkyView,
  patchSkyViewFragment,
  patchSkyViewVertex,
  recessSkyView,
  setSkyView,
  soffitSkyView,
} from "./sky-view";

describe("sky view", () => {
  it("is open air at the facade and falls toward the back of a deep arcade", () => {
    expect(recessSkyView(0, 2, 5.8)).toBe(1);
    const front = recessSkyView(0.5, 1.5, 5.8);
    const back = recessSkyView(4.6, 1.5, 5.8);
    expect(front).toBeGreaterThan(back);
    // Praça arcade back wall at eye height: about half the open-air light.
    expect(back).toBeGreaterThan(0.35);
    expect(back).toBeLessThan(0.5);
    // Never fully black: the recess still bounces light around.
    expect(recessSkyView(50, 0, 1)).toBeCloseTo(0.12, 6);
  });

  it("darkens a ceiling from the front edge to the back wall", () => {
    expect(soffitSkyView(0, 4.6)).toBeCloseTo(0.6, 6);
    expect(soffitSkyView(4.6, 4.6)).toBeCloseTo(0.22, 6);
  });

  it("stores one clamped value per vertex", () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const values = setSkyView(geometry, (_x, y) => (y > 0 ? 2 : -1));
    expect(values.length).toBe(geometry.getAttribute("position").count);
    expect(Math.max(...values)).toBe(1);
    expect(Math.min(...values)).toBe(0);
    expect(geometry.getAttribute(SKY_VIEW_ATTRIBUTE).itemSize).toBe(1);
  });

  it("scales indirect light only, before the lights resolve", () => {
    const fragment = patchSkyViewFragment(ShaderLib.standard.fragmentShader);
    const vertex = patchSkyViewVertex(ShaderLib.standard.vertexShader);
    expect(vertex).toContain(`attribute float ${SKY_VIEW_ATTRIBUTE}`);
    expect(vertex).toContain("vLisboaSkyView =");
    const scale = fragment.indexOf("irradiance *= vLisboaSkyView");
    expect(scale).toBeGreaterThan(0);
    expect(scale).toBeLessThan(fragment.indexOf("#include <lights_fragment_end>"));
    // The direct sun loop is untouched.
    expect(ShaderChunk.lights_fragment_begin).not.toContain("vLisboaSkyView");
  });

  it("chains earlier shader hooks and keys its program separately", () => {
    const material = new MeshStandardMaterial();
    const calls: string[] = [];
    material.onBeforeCompile = () => calls.push("earlier");
    applySkyView(material);
    const shader = {
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as unknown as Parameters<MeshStandardMaterial["onBeforeCompile"]>[0];
    material.onBeforeCompile(shader, undefined as never);
    expect(calls).toEqual(["earlier"]);
    expect(shader.fragmentShader).toContain("vLisboaSkyView");
    expect(material.customProgramCacheKey().endsWith("-sky-view")).toBe(true);
  });
});
