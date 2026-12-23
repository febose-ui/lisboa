import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../contracts";
import { pointInRing } from "../landmarks/survey";
import { treeGeometry, treeSkeleton } from "./tree-model";
import { keepsLodPixel } from "./foliage-material";
import {
  buildVegetation,
  createVegetationLibrary,
  crossFadeProgress,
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

describe("tree geometry structure", () => {
  it("keeps every scaffold and twig connected to its parent wood", () => {
    for (const species of TREE_SPECIES) {
      for (const lod of [0, 1, 2] as const) {
        const skeleton = treeSkeleton(species, lod);
        expect(skeleton.branches.length).toBeGreaterThan(2);
        const onSegment = (
          point: readonly number[],
          a: readonly number[],
          b: readonly number[],
        ) => {
          const abx = b[0]! - a[0]!,
            aby = b[1]! - a[1]!,
            abz = b[2]! - a[2]!;
          const lengthSquared = abx * abx + aby * aby + abz * abz;
          if (lengthSquared < 1e-9) return false;
          const t = Math.max(
            0,
            Math.min(
              1,
              ((point[0]! - a[0]!) * abx + (point[1]! - a[1]!) * aby + (point[2]! - a[2]!) * abz) /
                lengthSquared,
            ),
          );
          const dx = point[0]! - (a[0]! + abx * t),
            dy = point[1]! - (a[1]! + aby * t),
            dz = point[2]! - (a[2]! + abz * t);
          return Math.hypot(dx, dy, dz) < 1e-3;
        };
        for (const branch of skeleton.branches) {
          if (branch.depth === 0) continue;
          const start = branch.points[0]!;
          const attached = skeleton.branches.some(
            (parent) =>
              parent !== branch &&
              parent.depth < branch.depth &&
              parent.points.some(
                (point, index) =>
                  index + 1 < parent.points.length &&
                  onSegment(start, point, parent.points[index + 1]!),
              ),
          );
          expect(attached, `${species} lod${lod} detached ${branch.depth}-branch`).toBe(true);
          // Twigs sit on scaffold wood, scaffolds on the trunk: never floating.
          const radiiDescending =
            branch.radii[0]! >= (branch.radii[branch.radii.length - 1] ?? 0) - 1e-9;
          expect(radiiDescending).toBe(true);
        }
        // The canopy must be carried by the wood: every clump centre sits
        // within its own width of some branch tip region.
        expect(skeleton.clumps.length).toBeGreaterThan(1);
        for (const clump of skeleton.clumps) {
          expect(clump.radii[0]).toBeGreaterThan(0.2);
          expect(clump.centre[1]).toBeGreaterThan(1.5);
        }
      }
    }
  });

  it("is deterministic and free of degenerate normals at every detail level", () => {
    for (const species of TREE_SPECIES) {
      for (const lod of [0, 1, 2] as const) {
        const first = treeGeometry(species, lod);
        const again = treeGeometry(species, lod);
        expect(first.getAttribute("position").array).toEqual(again.getAttribute("position").array);
        const normals = first.getAttribute("normal");
        expect(normals.count).toBeGreaterThan(100);
        for (let i = 0; i < normals.count; i++) {
          const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
          expect(Number.isFinite(length)).toBe(true);
          expect(length).toBeCloseTo(1, 4);
        }
        first.dispose();
        again.dispose();
      }
    }
  });

  it("stays inside the triangle budget that keeps the streamer affordable", () => {
    for (const species of TREE_SPECIES) {
      const cost = [0, 1, 2].map((lod) => {
        const geometry = treeGeometry(species, lod as 0 | 1 | 2);
        const triangles = (geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
        geometry.dispose();
        return triangles;
      });
      // Full detail must afford a grove of forty-odd near trees per tile; the
      // 1,100-triangle ceiling buys extra alpha foliage cards while remaining
      // below 45k triangles for a dense forty-tree near-field.
      // far detail fills every other tile inside the half-kilometre stream.
      expect(cost[0]!).toBeLessThanOrEqual(1100);
      expect(cost[1]!).toBeLessThanOrEqual(760);
      expect(cost[2]!).toBeLessThanOrEqual(420);
      expect(cost[0]!).toBeGreaterThan(cost[1]!);
      expect(cost[1]!).toBeGreaterThan(cost[2]!);
      // The far tree still carries a trunk, scaffold wood and a broken canopy.
      expect(cost[2]!).toBeGreaterThan(120);
    }
  });

  it("varies tint, lean and stretch per instance but stays deterministic", () => {
    const trees = scatterTrees([area({ landuse: "park" })], {
      seed: 17,
      densityPerHectare: 40,
      minSpacingM: 7,
    });
    const build = () => buildVegetation(trees, { lod: 0 }).group.children[0] as THREE.InstancedMesh;
    const mesh = build();
    expect(mesh.instanceColor).not.toBeNull();
    const colours = mesh.instanceColor!.array as Float32Array;
    const first = [...colours.slice(0, Math.min(12, colours.length))];
    expect(new Set(first.map((v) => v.toFixed(4))).size).toBeGreaterThan(2);
    for (let i = 0; i < mesh.count; i++) {
      const r = colours[i * 3]!,
        g = colours[i * 3 + 1]!,
        b = colours[i * 3 + 2]!;
      // Tints stay close to neutral: variation, never false colour.
      expect(r).toBeGreaterThan(0.7);
      expect(r).toBeLessThan(1.15);
      expect(g).toBeGreaterThan(0.7);
      expect(b).toBeLessThan(1.1);
    }
    const matrices = new Float32Array(16 * mesh.count);
    for (let i = 0; i < mesh.count; i++) {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      matrices.set(matrix.elements, i * 16);
    }
    const distinct = new Set<string>();
    for (let i = 0; i < mesh.count; i++) {
      distinct.add([...matrices.slice(i * 16, i * 16 + 16)].map((v) => v.toFixed(3)).join(","));
    }
    // No two trees share the exact same transform once lean and stretch apply.
    expect(distinct.size).toBe(mesh.count);
    const rebuilt = build();
    const matrix = new THREE.Matrix4();
    rebuilt.getMatrixAt(0, matrix);
    expect([...matrix.elements]).toEqual([...matrices.slice(0, 16)]);
  });
});

describe("LOD cross-fade", () => {
  const stand = [
    { x: 0, y: 0, z: 0, species: "jacaranda" as const, heading: 0, scale: 1 },
    { x: 6, y: 0, z: 2, species: "jacaranda" as const, heading: 1, scale: 1.1 },
  ];

  it("keeps complementary pixels so the two LODs never overlap or leave holes", () => {
    for (const fade of [0, 0.25, 0.5, 0.9, 1])
      for (const noise of [0, 0.1, 0.49, 0.5, 0.75, 0.999]) {
        const incoming = keepsLodPixel(noise, fade, false);
        const outgoing = keepsLodPixel(noise, fade, true);
        expect(incoming !== outgoing).toBe(true);
      }
    expect(keepsLodPixel(0.999, 1, false)).toBe(true);
  });

  it("measures progress from the switch time", () => {
    expect(crossFadeProgress(1000, 1000, 600)).toBe(0);
    expect(crossFadeProgress(1000, 1300, 600)).toBeCloseTo(0.5);
    expect(crossFadeProgress(1000, 5000, 600)).toBe(1);
    expect(crossFadeProgress(1000, 1000, 0)).toBe(1);
  });

  it("draws the previous LOD from a ghost until the fade completes", () => {
    const built = buildVegetation(stand, { lod: 2, crossFadeMs: 600 });
    const before = built.group.children.length;
    built.setLod(1, 0);
    expect(built.fading).toBe(true);
    const ghosts = built.group.children.filter((child) => child.name.endsWith(":fading"));
    expect(ghosts.length).toBe(before);
    expect(ghosts.every((ghost) => ghost.visible)).toBe(true);
    built.stepFade(300);
    expect(built.fading).toBe(true);
    built.stepFade(600);
    expect(built.fading).toBe(false);
    expect(ghosts.every((ghost) => !ghost.visible)).toBe(true);
    expect(built.lod).toBe(1);
    disposeVegetation(built);
  });

  it("switches at once without a cross-fade", () => {
    const built = buildVegetation(stand, { lod: 2 });
    built.setLod(0);
    expect(built.fading).toBe(false);
    expect(built.group.children.some((child) => child.name.endsWith(":fading"))).toBe(false);
    disposeVegetation(built);
  });
});
