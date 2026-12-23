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
        "void main() {\n#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <lights_physical_fragment>\n}",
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
    // Calcada setts and grout joints fade out by screen-space footprint.
    expect(shader.fragmentShader).toContain("terrainSettJoint");
    expect(shader.fragmentShader).toContain("fwidth(terrainSett.x)");
    expect(material.customProgramCacheKey()).toBe("lisboa-terrain-splat-v4");
    disposeTerrainSplatMaterial(material);
  });

  it("uses a flat Lambert splat on software renderers", () => {
    const material = createTerrainSplatMaterial({ software: true });
    expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
    const shader = {
      uniforms: {} as Record<string, THREE.IUniform>,
      vertexShader:
        "void main() {\n#include <common>\n#include <begin_vertex>\n#include <project_vertex>\n}",
      fragmentShader:
        "void main() {\n#include <common>\n#include <color_fragment>\n#include <lights_lambert_fragment>\n}",
    } as unknown as THREE.WebGLProgramParametersWithUniforms;

    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("attribute vec4 aSplat");
    expect(shader.vertexShader).toContain("vTerrainWorld");
    expect(shader.fragmentShader).toContain("terrainDetail");
    expect(shader.fragmentShader).toContain("terrainAlbedo");
    expect(shader.fragmentShader).not.toContain("streetNormal");
    expect(shader.fragmentShader).not.toContain("terrainSettJoint");
    expect(shader.uniforms.uTerrainDetail?.value).toBeInstanceOf(THREE.DataTexture);
    expect(material.customProgramCacheKey()).toBe("lisboa-terrain-splat-software-v1");
    disposeTerrainSplatMaterial(material);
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
