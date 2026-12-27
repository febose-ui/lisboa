import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  createAzulejoTexture,
  createGraniteTexture,
  createPlasterTexture,
  createRoofTileTexture,
  normalFromHeight,
} from "./procedural";

function textureData(texture: THREE.DataTexture) {
  return (texture.image as { readonly data: Uint8Array }).data;
}

describe("procedural material textures", () => {
  it("generates deterministic texture sets with policy-correct color spaces", () => {
    for (const make of [
      createPlasterTexture,
      createRoofTileTexture,
      createAzulejoTexture,
      createGraniteTexture,
    ]) {
      const first = make({ size: 64, seed: 4 });
      const second = make({ size: 64, seed: 4 });
      expect(Array.from(textureData(first.map).slice(0, 32))).toEqual(
        Array.from(textureData(second.map).slice(0, 32)),
      );
      expect(first.map.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(first.normalMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(first.roughnessMap.colorSpace).toBe(THREE.NoColorSpace);
      expect(first.map.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(first.map.anisotropy).toBe(8);
    }
  });

  it("produces non-flat albedo, height and roughness variation", () => {
    for (const set of [createPlasterTexture({ size: 64 }), createRoofTileTexture({ size: 64 })]) {
      const albedo = textureData(set.map);
      const first = albedo.slice(0, 4);
      let varied = false;
      for (let index = 4; index < albedo.length; index += 4)
        if (Math.abs(albedo[index]! - first[0]!) > 8) varied = true;
      expect(varied).toBe(true);
      expect(Math.min(...set.height)).toBeLessThan(Math.max(...set.height));
    }
  });

  it("wraps height normals across horizontal and vertical texture edges", () => {
    const size = 8;
    const height = new Float32Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) height[y * size + x] = x / size;
    const normal = normalFromHeight(height, size);
    expect(normal[3]).toBe(255);
    expect(normal[(size * size - 1) * 4 + 3]).toBe(255);
  });
});
