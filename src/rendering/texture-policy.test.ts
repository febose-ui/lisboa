import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  applyTexturePolicy,
  expectedTextureColorSpace,
  inspectTexturePolicy,
} from "./texture-policy";

describe("texture policy", () => {
  it("uses sRGB only for colour and emissive textures", () => {
    expect(expectedTextureColorSpace("color")).toBe(THREE.SRGBColorSpace);
    expect(expectedTextureColorSpace("emissive")).toBe(THREE.SRGBColorSpace);
    expect(expectedTextureColorSpace("normal")).toBe(THREE.NoColorSpace);
    expect(expectedTextureColorSpace("roughness")).toBe(THREE.NoColorSpace);
  });

  it("applies mipmapping, wrapping and device anisotropy centrally", () => {
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    applyTexturePolicy(texture, "color", 16);
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.anisotropy).toBe(16);
    expect(texture.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(texture.wrapS).toBe(THREE.RepeatWrapping);
    expect(inspectTexturePolicy(texture, "color")).toEqual([]);
  });

  it("reports mismatched colour spaces", () => {
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    texture.name = "unit-test";
    expect(inspectTexturePolicy(texture, "color")).toHaveLength(1);
  });
});
