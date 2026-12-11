import { InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { expect, it } from "vitest";
import { chunkBounds } from "../contracts";
import { createSplatContext, pointInFootprint, splatWeightsAt } from "../world/terrain/splat";
import { createMutableTerrainSampler } from "../world/terrain/terrain-sampler";
import { flatGrid, makeArea, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { createLisbonGrass } from "./lisbon-grass";

it("scatters stable grass within a mapped park and clears it when the tile unloads", () => {
  const park = makeArea("park", { leisure: "park" }, 80, 80, 130, 110);
  const building = makeArea("building", { building: "yes" }, 98, 83, 106, 88);
  const pond = makeArea("pond", { natural: "water" }, 107, 92, 113, 99);
  const road = makeRoad(
    "park-path",
    [
      { x: 82, z: 90 },
      { x: 118, z: 90 },
    ],
    "path",
  );
  const chunk = {
    ...makeChunk("0,0", flatGrid(chunkBounds(0, 0), 2, 2, 5), { landuse: [park], roads: [road] }),
    buildings: [building],
    water: [pond],
  };
  const scene = new Scene();
  const terrain = createMutableTerrainSampler([chunk]);
  const context = createSplatContext(chunk);
  const grass = createLisbonGrass(scene, terrain, () => context);
  const mesh = scene.getObjectByName("lisbon:grass") as InstancedMesh;
  const camera = { x: 102, y: 7, z: 96 };
  grass.update(camera, 0);
  expect(mesh.count).toBeGreaterThan(50);
  const original = mesh.instanceMatrix.array.slice(0, mesh.count * 16);
  const matrix = new Matrix4();
  const point = new Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix);
    for (const { footprint } of [building, pond]) {
      expect(pointInFootprint(footprint.outer, footprint.holes, point.x, point.z)).toBe(false);
    }
    const weights = splatWeightsAt(context, point.x, point.z);
    expect(weights.grass + weights.forest).toBeGreaterThanOrEqual(0.78);
    expect(point.y).toBeCloseTo(4.976, 5);
  }
  terrain.removeChunk(chunk.id);
  grass.update(camera, 1);
  expect(mesh.count).toBe(0);
  terrain.addChunk(chunk);
  grass.update(camera, 2);
  expect(mesh.instanceMatrix.array.slice(0, mesh.count * 16)).toEqual(original);
  grass.dispose();
  expect(scene.children).toHaveLength(0);
});
