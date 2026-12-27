import { InstancedMesh, Matrix4, Scene, Vector3 } from "three";
import { expect, it } from "vitest";
import { chunkBounds } from "../contracts";
import { createSplatContext, pointInFootprint, splatWeightsAt } from "../world/terrain/splat";
import { createMutableTerrainSampler } from "../world/terrain/terrain-sampler";
import { flatGrid, makeArea, makeChunk, makeRoad } from "../world/terrain/test-helpers";
import { createLisbonGrass, grassTuft } from "./lisbon-grass";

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
    expect(weights.grass + weights.forest).toBeGreaterThanOrEqual(0.62);
    expect(weights.asphalt + weights.calcada).toBeLessThanOrEqual(0.34);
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

it("keeps the tuft cheap with valid upward normals and shaded roots", () => {
  const geometry = grassTuft();
  const triangles = (geometry.index?.count ?? 0) / 3;
  // Each blade is a tapered ribbon of three triangles; the whole tuft must
  // stay cheap because a meadow writes thousands of instances per frame.
  expect(triangles).toBeLessThanOrEqual(30);
  expect(triangles).toBeGreaterThanOrEqual(15);
  const normals = geometry.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) {
    const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
    expect(length).toBeCloseTo(1, 5);
    expect(normals.getY(i)).toBeGreaterThan(0.9);
  }
  const positions = geometry.getAttribute("position");
  const colours = geometry.getAttribute("color");
  expect(positions.count).toBe(colours.count);
  let tallest = 0;
  let tipShade = 0;
  let rootShade = 1;
  for (let i = 0; i < positions.count; i++) {
    const shade = colours.getX(i);
    expect(shade).toBe(colours.getY(i));
    tipShade = Math.max(tipShade, shade);
    tallest = Math.max(tallest, positions.getY(i));
    if (positions.getY(i) === 0) rootShade = Math.min(rootShade, shade);
    // blades are ribbons: finite positions, real width and height
    expect(Number.isFinite(positions.getX(i))).toBe(true);
    expect(Number.isFinite(positions.getZ(i))).toBe(true);
  }
  // Lit tips and shadowed roots sell the tuft's depth against the turf.
  expect(tipShade).toBeGreaterThan(1.05);
  expect(rootShade).toBeLessThan(0.5);
  expect(tallest).toBeGreaterThan(0.2);
  geometry.dispose();
});

it("never writes tufts beyond the shader's fade horizon", () => {
  const park = makeArea("park", { leisure: "park" }, 0, 0, 249, 249);
  const chunk = {
    ...makeChunk("0,0", flatGrid(chunkBounds(0, 0), 2, 2, 5), { landuse: [park] }),
    buildings: [],
    water: [],
  };
  const scene = new Scene();
  const terrain = createMutableTerrainSampler([chunk]);
  const context = createSplatContext(chunk);
  const grass = createLisbonGrass(scene, terrain, () => context);
  const mesh = scene.getObjectByName("lisbon:grass") as InstancedMesh;
  const camera = { x: 100, y: 7, z: 100 };
  grass.update(camera, 0);
  expect(mesh.count).toBeGreaterThan(200);
  expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
  const matrix = new Matrix4();
  const point = new Vector3();
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix);
    expect((point.x - camera.x) ** 2 + (point.z - camera.z) ** 2).toBeLessThanOrEqual(27 ** 2);
  }
  grass.dispose();
});
