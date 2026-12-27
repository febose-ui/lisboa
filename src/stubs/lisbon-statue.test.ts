import { Box3, PerspectiveCamera, Raycaster, Vector3 } from "three";
import type { LOD, Mesh } from "three";
import { expect, it } from "vitest";
import { DOM_JOSE_STATUE, buildDomJoseStatue } from "./lisbon-statue";

const { x, z } = DOM_JOSE_STATUE.centre;
const trianglesOf = (mesh: Mesh) => mesh.geometry.index!.count / 3;

it("builds the D. José I monument in two draws at its surveyed footprint and height", () => {
  const statue = buildDomJoseStatue(3.3);
  const { levels } = statue.group.children[0] as LOD;
  expect(levels).toHaveLength(2);
  for (const [index, limit] of [65_000, 9_500].entries()) {
    const meshes = levels[index]!.object.children as Mesh[];
    expect(meshes).toHaveLength(2);
    expect(meshes.reduce((sum, mesh) => sum + trianglesOf(mesh), 0)).toBeLessThan(limit);
    for (const mesh of meshes) expect(mesh.castShadow).toBe(true);
    const bounds = new Box3().setFromObject(levels[index]!.object);
    expect(bounds.min.y).toBeCloseTo(3.3, 1);
    expect(bounds.max.y - bounds.min.y).toBeGreaterThan(DOM_JOSE_STATUE.heightM - 1.5);
    expect(bounds.max.y - bounds.min.y).toBeLessThan(DOM_JOSE_STATUE.heightM + 1.5);
    // The mapped footprint spans about 15 m by 14 m around the centroid.
    expect(bounds.max.x - bounds.min.x).toBeLessThan(16);
    expect(bounds.max.z - bounds.min.z).toBeLessThan(14);
    expect((bounds.min.x + bounds.max.x) / 2).toBeCloseTo(x, 0);
  }
  statue.dispose();
});

it("swaps to the light casting across the square", () => {
  const statue = buildDomJoseStatue(0);
  const detail = statue.group.children[0] as LOD;
  const camera = new PerspectiveCamera();
  for (const [distance, near] of [
    [20, true],
    [160, false],
  ] as const) {
    camera.position.set(x, 2, z + distance);
    camera.updateMatrixWorld();
    detail.update(camera);
    expect(detail.levels[0]!.object.visible).toBe(near);
    expect(detail.levels[1]!.object.visible).toBe(!near);
  }
  statue.dispose();
});

it("faces the river, with the elephant to the east, and collides as plain blocks", () => {
  const statue = buildDomJoseStatue(0);
  const [stone, bronze] = (statue.group.children[0] as LOD).levels[0]!.object.children as Mesh[];
  const reach = (mesh: Mesh, from: Vector3, to: Vector3) => {
    const ray = new Raycaster(from, to.clone().sub(from).normalize());
    return ray.intersectObject(mesh)[0]?.point;
  };
  // The horse's head reaches out over the river side of the pedestal.
  const point = new Vector3();
  let nose = -Infinity;
  let tail = Infinity;
  const vertices = bronze!.geometry.getAttribute("position");
  for (let i = 0; i < vertices.count; i++) {
    point.fromBufferAttribute(vertices, i);
    if (point.y < 10.5 || point.y > 11.5) continue;
    nose = Math.max(nose, point.z);
    tail = Math.min(tail, point.z);
  }
  expect(nose).toBeGreaterThan(2);
  expect(nose).toBeGreaterThan(-tail);
  // Both groups stand clear of the shaft; the elephant's flank is the broader.
  const flank = (side: number, height: number) =>
    Math.abs(
      reach(stone!, new Vector3(x + side * 12, height, z - 0.9), new Vector3(x, height, z - 0.9))!
        .x - x,
    );
  expect(flank(1, 4.4)).toBeGreaterThan(3.2);
  expect(flank(1, 4.4)).toBeGreaterThan(flank(-1, 4.4));
  // Physics gets blocks that still stop a walker at the first step and the plinth.
  const { solid } = statue;
  expect(trianglesOf(solid)).toBeLessThan(600);
  for (const [height, edge] of [
    [0.2, 7.5],
    [1.8, 4.6],
    [5, 3.9],
  ] as const) {
    const hit = reach(solid, new Vector3(x + 12, height, z), new Vector3(x, height, z))!;
    expect(hit.x - x).toBeCloseTo(edge, 0);
  }
  statue.dispose();
});
