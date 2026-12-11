import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../contracts";
import { pointInRing } from "../landmarks/survey";
import {
  buildVegetation,
  createVegetationLibrary,
  disposeVegetation,
  mulberry32,
  scatterTrees,
  TREE_SPECIES,
} from "./vegetation";

const OUTER = [
  { x: -100, z: -100 },
  { x: 100, z: -100 },
  { x: 100, z: 100 },
  { x: -100, z: 100 },
];
const HOLE = [
  { x: -20, z: -20 },
  { x: 20, z: -20 },
  { x: 20, z: 20 },
  { x: -20, z: 20 },
];

function area(tags: Record<string, string> = {}, holes = false): GeoArea {
  return {
    id: "test/copse",
    tags: { landuse: "forest", ...tags },
    footprint: { outer: OUTER, holes: holes ? [HOLE] : [] },
  };
}

function sampler(height = 12): TerrainSampler {
  return { getHeightAt: () => height, raycastGround: () => undefined };
}

describe("deterministic scatter", () => {
  it("repeats for the same seed and changes with another", () => {
    const first = scatterTrees([area()], { seed: 42, densityPerHectare: 40, minSpacingM: 8 });
    const again = scatterTrees([area()], { seed: 42, densityPerHectare: 40, minSpacingM: 8 });
    const other = scatterTrees([area()], { seed: 43, densityPerHectare: 40, minSpacingM: 8 });
    expect(first.length).toBeGreaterThan(50);
    expect(first.map((tree) => tree.x)).toEqual(again.map((tree) => tree.x));
    expect(first.map((tree) => tree.z)).toEqual(again.map((tree) => tree.z));
    expect(first[0]?.x).not.toBe(other[0]?.x);
    expect(mulberry32(7)()).toBeCloseTo(mulberry32(7)(), 12);
  });

  it("keeps trees inside the polygon, out of holes and apart", () => {
    const trees = scatterTrees([area({}, true)], {
      seed: 9,
      densityPerHectare: 45,
      minSpacingM: 7,
      sampler: sampler(),
    });
    expect(trees.length).toBeGreaterThan(80);
    for (const tree of trees) {
      expect(pointInRing(tree, OUTER)).toBe(true);
      expect(pointInRing(tree, HOLE)).toBe(false);
      expect(tree.y).toBe(12);
      expect(tree.scale).toBeGreaterThanOrEqual(0.84);
      expect(tree.scale).toBeLessThanOrEqual(1.18);
    }
    for (let a = 0; a < trees.length; a++) {
      for (let b = a + 1; b < trees.length; b++) {
        const left = trees[a];
        const right = trees[b];
        if (!left || !right) continue;
        expect(Math.hypot(left.x - right.x, left.z - right.z)).toBeGreaterThanOrEqual(7 - 1e-6);
      }
    }
  });

  it("honours exclusions and species overrides", () => {
    const road: GeoArea = {
      id: "test/road",
      tags: { highway: "primary" },
      footprint: {
        outer: [
          { x: 0, z: -120 },
          { x: 120, z: -120 },
          { x: 120, z: 120 },
          { x: 0, z: 120 },
        ],
        holes: [],
      },
    };
    const trees = scatterTrees([area()], {
      seed: 3,
      densityPerHectare: 30,
      minSpacingM: 6,
      exclusions: [road],
      species: ["jacaranda"],
    });
    expect(trees.length).toBeGreaterThan(10);
    for (const tree of trees) {
      expect(tree.x).toBeLessThan(0);
      expect(tree.species).toBe("jacaranda");
    }
  });

  it("mixes pines and eucalyptus in forest areas", () => {
    const trees = scatterTrees([area({ landuse: "forest", natural: "wood" })], {
      seed: 11,
      densityPerHectare: 25,
      minSpacingM: 8,
    });
    const species = new Set(trees.map((tree) => tree.species));
    expect(species.has("stone-pine")).toBe(true);
    expect(species.has("eucalyptus")).toBe(true);
    expect(species.has("jacaranda")).toBe(false);
    for (const tree of trees) expect(TREE_SPECIES).toContain(tree.species);
  });
});

describe("instanced vegetation", () => {
  it("renders one draw call per species and halves triangles at LOD 1", () => {
    const trees = scatterTrees([area({ landuse: "park" }, true)], {
      seed: 21,
      densityPerHectare: 35,
      minSpacingM: 7,
      sampler: sampler(6.4),
    });
    const built = buildVegetation(trees, { lod: 0 });
    expect(built.stats.instances).toBe(trees.length);
    expect(built.stats.species).toBe(1);
    expect(built.stats.drawCalls).toBe(1);
    expect(built.lod).toBe(0);
    expect(built.stats.triangles).toBeGreaterThan(20_000);
    const highDetail = built.stats.triangles;
    built.setLod(1);
    expect(built.lod).toBe(1);
    expect(built.stats.triangles).toBeLessThan(highDetail);
    expect(built.stats.triangles).toBeGreaterThan(1000);
    const mesh = built.group.children[0] as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(0, matrix);
    const position = new THREE.Vector3().setFromMatrixPosition(matrix);
    expect(position.y).toBeCloseTo(6.4, 5);
    disposeVegetation(built);
  });

  it("supports a mixed-species grove", () => {
    const trees = scatterTrees([area({ landuse: "forest", natural: "wood" })], {
      seed: 31,
      densityPerHectare: 30,
      minSpacingM: 8,
    });
    const built = buildVegetation(trees, { lod: 0 });
    expect(built.stats.species).toBeGreaterThan(1);
    expect(built.stats.drawCalls).toBe(built.stats.species);
    disposeVegetation(built);
  });

  it("disposes every LOD geometry", () => {
    const trees = scatterTrees([area({ landuse: "park" })], { seed: 5, densityPerHectare: 20 });
    const built = buildVegetation(trees);
    const mesh = built.group.children[0] as THREE.InstancedMesh;
    const detailed = mesh.geometry;
    built.setLod(1);
    const medium = mesh.geometry;
    built.setLod(2);
    const geometries = new Set([detailed, medium, mesh.geometry]);
    expect(geometries.size).toBe(3);
    let disposed = 0;
    for (const geometry of geometries) geometry.addEventListener("dispose", () => (disposed += 1));
    disposeVegetation(built);
    expect(disposed).toBe(3);
  });

  it("keeps shared tree geometry alive until the scene library is disposed", () => {
    const trees = scatterTrees([area({ landuse: "park" })], { seed: 5, densityPerHectare: 20 });
    const library = createVegetationLibrary();
    const a = buildVegetation(trees, { lod: 2, library });
    const b = buildVegetation(trees, { lod: 2, library });
    const geometry = (a.group.children[0] as THREE.InstancedMesh).geometry;
    expect((b.group.children[0] as THREE.InstancedMesh).geometry).toBe(geometry);
    let disposed = false;
    geometry.addEventListener("dispose", () => {
      disposed = true;
    });
    disposeVegetation(a);
    disposeVegetation(b);
    expect(disposed).toBe(false);
    library.dispose();
    expect(disposed).toBe(true);
  });
});
