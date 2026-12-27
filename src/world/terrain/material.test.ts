import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  createTerrainDetailTexture,
  createTerrainSplatMaterial,
  disposeTerrainSplatMaterial,
} from "./material";

describe("terrain splat material", () => {
  it("generates a deterministic tileable detail texture", () => {
    const first = createTerrainDetailTexture(64, 42);
    const second = createTerrainDetailTexture(64, 42);
    expect(first.image.width).toBe(64);
    expect(first.image.height).toBe(64);
    expect(first.wrapS).toBe(THREE.RepeatWrapping);
    expect(first.wrapT).toBe(THREE.RepeatWrapping);
    expect(first.generateMipmaps).toBe(true);
    const a = first.image.data as Uint8Array;
    const b = second.image.data as Uint8Array;
    expect(a.length).toBe(64 * 64 * 4);
    for (const index of [0, 17, 4095, 8191]) expect(a[index]).toBe(b[index]);
    expect(new Set(a).size).toBeGreaterThan(1);
    first.dispose();
    second.dispose();
  });

  it("injects the splat attribute, albedo blend and roughness into the standard shader", () => {
    const material = createTerrainSplatMaterial();
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader:
        "void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}",
      fragmentShader:
        "void main() {\n#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n}",
    } as unknown as THREE.WebGLProgramParametersWithUniforms;

    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("attribute vec4 aSplat");
    expect(shader.vertexShader).toContain("vTerrainWorld");
    expect(shader.fragmentShader).toContain("terrainAlbedo");
    expect(shader.fragmentShader).toContain("terrainRoughness");
    expect(shader.fragmentShader).toContain("uTerrainDetail");
    expect(shader.fragmentShader.indexOf("terrainAlbedo")).toBeGreaterThan(
      shader.fragmentShader.indexOf("#include <color_fragment>"),
    );
    expect(shader.fragmentShader).not.toContain("#include <roughnessmap_fragment>");
    expect(shader.uniforms.uTerrainAsphalt).toBeDefined();
    expect(shader.uniforms.uTerrainDetail?.value).toBeInstanceOf(THREE.DataTexture);
    expect(shader.fragmentShader).toContain(
      "textureGrad(uTerrainDetail, stoneUV, stoneDx, stoneDy).a",
    );
    expect(shader.fragmentShader).toContain("surfaceRelief(normal, -vViewPosition, terrainRelief)");
    expect(material.customProgramCacheKey()).toBe("lisboa-terrain-splat-v6");
    disposeTerrainSplatMaterial(material);
  });

  it("composes weathered surfaces: exposed aggregate, cracks, basalt setts and stains", () => {
    const material = createTerrainSplatMaterial();
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader:
        "void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}",
      fragmentShader:
        "void main() {\n#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n}",
    } as unknown as THREE.WebGLProgramParametersWithUniforms;

    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const fragment = shader.fragmentShader;
    // Asphalt: binder plus exposed aggregate stones, resealed repairs and cracks
    // that fade out instead of turning into subpixel noise.
    expect(fragment).toContain("stoneTone");
    expect(fragment).toContain("exposure");
    expect(fragment).toContain("reseal");
    expect(fragment).toContain("crackShow");
    expect(fragment).toContain("terrainPixel");
    // Calçada: joint definition, per-stone wear tones, proud basalt setts and
    // broad low-amplitude stains.
    expect(fragment).toContain("basalt");
    expect(fragment).toContain("jointTone");
    expect(fragment).toContain("stain");
    expect(fragment).toContain("closeUp");
    // Roughness responds to polished aggregate, tar and stone type.
    expect(fragment).toContain("asphaltRoughness");
    expect(fragment).toContain("calcadaRoughness");
    // The wet-street and mosaic hooks depend on these names; keep them stable.
    expect(fragment).toContain("vec4 terrainWeights");
    expect(fragment).toContain("vTerrainWorld");
    disposeTerrainSplatMaterial(material);
  });

  it("bakes proud basalt setts and sparse bright grains into the detail texture", () => {
    const texture = createTerrainDetailTexture(128, 42);
    const data = texture.image.data as Uint8Array;
    let proud = 0;
    let jointLow = 0;
    let brightGrain = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3]!;
      if (alpha >= 200) proud += 1;
      if (alpha <= 24) jointLow += 1;
      if (data[index + 2]! >= 230) brightGrain += 1;
    }
    // Basalt setts stand well clear of the limestone height range, joints sit
    // near the floor and the speckle channel carries sparse bright grains.
    expect(proud).toBeGreaterThan(100);
    expect(jointLow).toBeGreaterThan(100);
    expect(brightGrain).toBeGreaterThan(10);
    expect(proud).toBeLessThan((128 * 128) / 3);
    texture.dispose();
  });

  it("disposes only textures it owns", () => {
    const owned = createTerrainSplatMaterial();
    const ownedInfo = owned.userData.terrainSplat as { detailTexture: THREE.Texture };
    const ownedDispose = vi.spyOn(ownedInfo.detailTexture, "dispose");
    disposeTerrainSplatMaterial(owned);
    expect(ownedDispose).toHaveBeenCalledTimes(1);

    const texture = createTerrainDetailTexture(32, 7);
    const shared = createTerrainSplatMaterial({ detailTexture: texture });
    const sharedDispose = vi.spyOn(texture, "dispose");
    disposeTerrainSplatMaterial(shared);
    expect(sharedDispose).not.toHaveBeenCalled();
    texture.dispose();
  });
});
