import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  SOFTWARE_PIXEL_RATIO,
  hideInactiveSoftwareRigs,
  isSoftwareRenderer,
  rendererPixelRatio,
} from "./scene";

describe("software renderer detection", () => {
  it("recognises SwiftShader, llvmpipe and generic software renderers", () => {
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero))))")).toBe(
      true,
    );
    expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(isSoftwareRenderer("Mesa software rasterizer")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Apple, Apple M2, Metal)")).toBe(false);
    expect(isSoftwareRenderer("NVIDIA GeForce RTX 4070")).toBe(false);
  });

  it("renders software at a reduced pixel ratio and caps hardware at 1.5", () => {
    expect(rendererPixelRatio(2, true)).toBe(SOFTWARE_PIXEL_RATIO);
    expect(rendererPixelRatio(1, true)).toBe(SOFTWARE_PIXEL_RATIO);
    expect(rendererPixelRatio(2, false)).toBe(1.5);
    expect(rendererPixelRatio(1, false)).toBe(1);
    expect(SOFTWARE_PIXEL_RATIO).toBeLessThan(1);
  });

  it("hides inactive character rigs but keeps the active container", () => {
    const scene = new THREE.Scene();
    const container = new THREE.Group();
    container.name = "lisboa-player";
    const activeRig = new THREE.Group();
    activeRig.name = "lisboa-player";
    container.add(activeRig);
    const inactive = new THREE.Group();
    inactive.name = "lisboa-player";
    inactive.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const other = new THREE.Group();
    other.name = "props";
    scene.add(container, inactive, other);
    expect(hideInactiveSoftwareRigs(scene)).toBe(1);
    expect(container.visible).toBe(true);
    expect(inactive.visible).toBe(false);
    expect(other.visible).toBe(true);
    expect(hideInactiveSoftwareRigs(scene)).toBe(0);
  });
});
