import * as THREE from "three";
import { expect, it } from "vitest";
import {
  createFoliageMaterial,
  foliageWind,
  setFoliageWind,
  swayOffset,
  windStrength,
} from "./foliage-material";

it("strengthens wind with cloud and rain but keeps calm days gentle", () => {
  expect(windStrength(0, 0)).toBeCloseTo(0.55, 6);
  expect(windStrength(0, 1)).toBeLessThan(windStrength(1, 1));
  expect(windStrength(1, 1)).toBeCloseTo(2.5, 6);
  expect(windStrength(5, -2)).toBe(windStrength(1, 0));
});

it("roots trunks and bends crowns more than lower wood", () => {
  for (let t = 0; t < 20; t += 0.37) {
    expect(swayOffset(0, t, 0.4, 2)).toBeCloseTo(0, 12);
    expect(swayOffset(-1, t, 0.4, 2)).toBeCloseTo(0, 12);
    expect(Math.abs(swayOffset(4, t, 0.4, 1))).toBeLessThanOrEqual(
      Math.abs(swayOffset(8, t, 0.4, 1)) + 1e-12,
    );
  }
  // An 8 m crown in a storm moves decimetres, never metres.
  let peak = 0;
  for (let t = 0; t < 60; t += 0.05) peak = Math.max(peak, Math.abs(swayOffset(8, t, 0, 2.5)));
  expect(peak).toBeGreaterThan(0.2);
  expect(peak).toBeLessThan(1);
});

it("eases wind strength toward the weather target", () => {
  foliageWind.strength.value = 0.5;
  setFoliageWind(12, 2.5);
  expect(foliageWind.time.value).toBe(12);
  expect(foliageWind.strength.value).toBeGreaterThan(0.5);
  expect(foliageWind.strength.value).toBeLessThan(0.6);
});

it("patches every shader hook it relies on", () => {
  const material = createFoliageMaterial(new THREE.Texture());
  const shader = {
    uniforms: {} as Record<string, unknown>,
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  material.onBeforeCompile(shader as never, undefined as never);
  expect(shader.uniforms.treeWindTime).toBe(foliageWind.time);
  expect(shader.vertexShader).toContain("treeWindStrength * 0.0035 * h * h");
  expect(shader.fragmentShader).toContain("diffuseColor.a *= 1.0 + mip * 0.26");
  expect(shader.fragmentShader).toContain("normal *= faceDirection; // crown normals");
  expect(shader.fragmentShader).toContain("directionalLights[0].direction");
  expect(material.alphaTest).toBe(0.5);
});
