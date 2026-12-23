import { readFileSync } from "node:fs";
import { Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import type { TerrainSampler } from "../contracts";
import {
  COLUMN_DESIGNS,
  COLUMN_MONUMENTS,
  columnFallbackCollision,
  columnFallbackKind,
  columnKind,
  columnPlace,
  type ColumnDesign,
} from "./lisbon-columns";

interface Gltf {
  nodes: { name: string; mesh: number }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
}

const file = readFileSync("src/assets/models/columns.glb");
const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as Gltf;
const boundsOf = (name: string) => {
  const mesh = gltf.nodes.find((node) => node.name === name)!.mesh;
  return gltf.accessors[gltf.meshes[mesh]!.primitives[0]!.attributes.POSITION]!;
};
const designs = Object.keys(COLUMN_DESIGNS) as ColumnDesign[];

it.each(designs)("models %s at its stated size, at every level of detail", (design) => {
  const { tall, half } = COLUMN_DESIGNS[design];
  for (const level of ["", "-1", "-2"]) {
    const stone = boundsOf(`${design}_stone${level}`);
    const bronze = boundsOf(`${design}_bronze${level}`);
    expect(stone.min[1]).toBeCloseTo(0, 1);
    expect(stone.max[0]).toBeCloseTo(half, 0);
    expect(Math.abs(Math.max(stone.max[1]!, bronze.max[1]!) - tall)).toBeLessThan(0.8);
  }
  expect(boundsOf(`${design}_collider`).max[0]).toBeCloseTo(half, 1);
});

it("stands on the lowest ground under its steps", () => {
  const slope: TerrainSampler = {
    getHeightAt: (x) => x / 10,
    raycastGround: () => undefined,
  };
  const monument = COLUMN_MONUMENTS.find(({ design }) => design === "marques")!;
  const at = new Vector3().setFromMatrixPosition(columnPlace(monument, slope));
  expect(at.x).toBeCloseTo(monument.centre.x);
  expect(at.y).toBeCloseTo((monument.centre.x - COLUMN_DESIGNS.marques.half) / 10);
});

it("has nothing to draw until the model has loaded", () => {
  expect(columnKind("rossio", (material) => material)).toBeUndefined();
});

it.each(designs)("provides a procedural %s with its designed bounds", (design) => {
  const kind = columnFallbackKind(design, (material) => material);
  const { tall, half } = COLUMN_DESIGNS[design];
  const bounds = kind.levels[0]!.parts.map(({ geometry }) => {
    geometry.computeBoundingBox();
    return geometry.boundingBox!;
  });
  expect(bounds[0]!.max.x).toBeCloseTo(half, 1);
  expect(Math.max(bounds[0]!.max.y, bounds[1]!.max.y)).toBeCloseTo(tall, 0);
  const solid = columnFallbackCollision(
    COLUMN_MONUMENTS.find((item) => item.design === design)!,
    new Matrix4(),
  );
  expect(solid.geometry.getAttribute("position").count).toBeGreaterThan(0);
});
