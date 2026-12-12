import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyRoadPaint } from "./paint";
import { createTerrainDetailTexture } from "../terrain/material";

function fakeShader() {
  return {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader:
      "void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}",
    fragmentShader:
      "void main() {\n#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n}",
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
}

describe("road paint shader", () => {
  it("builds weathered asphalt with lane wear, patches and cracks when detail is present", () => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    const detail = createTerrainDetailTexture(64, 7);
    applyRoadPaint(material, detail);
    const shader = fakeShader();
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const fragment = shader.fragmentShader;

    // Binder plus exposed aggregate composition lifts the surface off pure black.
    expect(fragment).toContain("binderTone");
    expect(fragment).toContain("stoneTone");
    expect(fragment).toContain("exposure");
    // Lane-scale wear: tyre polish, centre grime, kerbside dust and utility cuts.
    expect(fragment).toContain("wheelPolish");
    expect(fragment).toContain("oilMask");
    expect(fragment).toContain("dustMask");
    expect(fragment).toContain("cellRnd");
    // Cracks fade with pixel footprint instead of aliasing.
    expect(fragment).toContain("roadCrack");
    expect(fragment).toContain("roadPixel");
    // Roughness answers polishing and tar: wet streets multiply on top afterwards.
    expect(fragment).toContain("asphaltRoughness");
    expect(fragment).toContain("calcadaRoughness");
    expect(shader.uniforms.roadDetail?.value).toBe(detail);
    expect(material.customProgramCacheKey()).toBe("lisbon-road-material-v3");
    detail.dispose();
    material.dispose();
  });

  it("keeps the calçada branch on the sett height field with joints and basalt", () => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    const detail = createTerrainDetailTexture(64, 7);
    applyRoadPaint(material, detail);
    const shader = fakeShader();
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const fragment = shader.fragmentShader;
    expect(fragment).toContain("textureGrad(roadDetail, settUV, settDx, settDy).a");
    expect(fragment).toContain("jointTone");
    expect(fragment).toContain("roadBasalt");
    expect(fragment).toContain("surfaceRelief(normal, -vViewPosition, roadRelief)");
    // The lane paint pass still runs after the surface composition.
    expect(fragment.indexOf("stoneTone")).toBeLessThan(fragment.indexOf("edgePaint"));
    detail.dispose();
    material.dispose();
  });

  it("leaves the marking-only fallback untouched when no detail texture is given", () => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true });
    applyRoadPaint(material);
    const shader = fakeShader();
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain("edgePaint");
    expect(shader.fragmentShader).not.toContain("roadDetail");
    expect(shader.fragmentShader).not.toContain("wheelPolish");
    expect(material.customProgramCacheKey()).toBe("road-markings-v2");
    material.dispose();
  });
});
