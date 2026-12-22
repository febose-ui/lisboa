import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DOM_JOSE_STATUE, domJoseKind } from "./lisbon-statue";

interface Gltf {
  nodes: { name: string; mesh: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}

const file = readFileSync("src/assets/models/statue.glb");
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as Gltf;
const boundsOf = (name: string) => {
  const mesh = gltf.nodes.find((node) => node.name === name)!.mesh;
  return gltf.accessors[gltf.meshes[mesh]!.primitives[0]!.attributes.POSITION]!;
};

it("models the D. José I monument at its surveyed footprint and height", () => {
  const stone = boundsOf("stone");
  const bronze = boundsOf("bronze");
  expect(stone.min[1]).toBeCloseTo(0, 1);
  expect(Math.abs(bronze.max[1]! - DOM_JOSE_STATUE.heightM)).toBeLessThan(0.8);
  // The mapped footprint spans about 15 m by 14 m around the centroid.
  expect(stone.max[0]! - stone.min[0]!).toBeLessThan(16);
  expect(stone.max[2]! - stone.min[2]!).toBeLessThan(15);
  // The horse stands within its pedestal.
  expect(Math.max(bronze.max[2]!, -bronze.min[2]!)).toBeLessThan(3.6);
});

it("has nothing to draw until the model has loaded", () => {
  expect(domJoseKind((material) => material)).toBeUndefined();
});
