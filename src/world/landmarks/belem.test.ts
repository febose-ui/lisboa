import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { TORRE_DE_BELEM, surveyDefinition } from "./anchors";
import { buildTorreDeBelem } from "./belem";
import { disposeLandmark } from "./arch";
import { localBasis } from "./survey";

const GROUND_Y = 1.2;

function localExtents(root: THREE.Object3D, survey: ReturnType<typeof surveyDefinition>) {
  root.updateMatrixWorld(true);
  const { right, forward } = localBasis(survey.yaw);
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const point = new THREE.Vector3();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const position = object.geometry.getAttribute("position");
    if (!position) return;
    for (let index = 0; index < position.count; index++) {
      point.fromBufferAttribute(position, index).applyMatrix4(object.matrixWorld);
      const dx = point.x - survey.centre.x;
      const dz = point.z - survey.centre.z;
      minX = Math.min(minX, dx * right.x + dz * right.z);
      maxX = Math.max(maxX, dx * right.x + dz * right.z);
      minZ = Math.min(minZ, dx * forward.x + dz * forward.z);
      maxZ = Math.max(maxZ, dx * forward.x + dz * forward.z);
      minY = Math.min(minY, point.y);
      maxY = Math.max(maxY, point.y);
    }
  });
  return { minX, maxX, minZ, maxZ, minY, maxY };
}

describe("Torre de Belém", () => {
  const survey = surveyDefinition(TORRE_DE_BELEM, { groundY: GROUND_Y });

  it("stands at the surveyed Belém anchor and height", () => {
    const built = buildTorreDeBelem({ survey });
    expect(built.group.position.x).toBeCloseTo(-6910.575, 3);
    expect(built.group.position.z).toBeCloseTo(1764.184, 3);
    expect(built.group.position.y).toBe(GROUND_Y);
    expect(built.group.rotation.y).toBeCloseTo(survey.yaw, 6);
    disposeLandmark(built);
  });

  it("fits its OSM footprint and reads as a 30 m tower", () => {
    const built = buildTorreDeBelem({ survey });
    const box = localExtents(built.group, survey);
    expect(box.minY).toBeCloseTo(GROUND_Y, 4);
    expect(box.maxY - box.minY).toBeGreaterThan(28.5);
    expect(box.maxY - box.minY).toBeLessThan(31.5);
    expect(box.minX).toBeGreaterThan(-survey.width / 2);
    expect(box.maxX).toBeLessThan(survey.width / 2);
    expect(box.minZ).toBeGreaterThan(-survey.depth / 2 - 0.2);
    expect(box.maxZ).toBeLessThan(survey.depth / 2 + 0.2);
    disposeLandmark(built);
  });

  it("founds the tower in the river and follows the surveyed access bridge", () => {
    const built = buildTorreDeBelem({ survey, foundationDepth: 1.8 });
    const box = localExtents(built.group, survey);
    // The deepest waterline footing passes below the Tagus surface, while the
    // access spans reach well beyond the building footprint towards the shore.
    expect(box.minY).toBeLessThan(GROUND_Y - 1.8);
    expect(box.minZ).toBeLessThan(-survey.depth / 2 - 20);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(-6881.9, 5.2, 1750.6),
      new THREE.Vector3(0, -1, 0),
    );
    const hits = ray.intersectObject(built.group, true);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.point.y).toBeGreaterThan(1.25);
    expect(hits[0]!.point.y).toBeLessThan(1.85);
    disposeLandmark(built);
  });

  it("runs the bastion over the river with the tower at the landward end", () => {
    const built = buildTorreDeBelem({ survey });
    built.group.position.set(0, 0, 0);
    built.group.rotation.y = 0;
    built.group.updateMatrixWorld(true);
    const first = (from: [number, number, number], to: [number, number, number]) =>
      new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...to)).intersectObject(
        built.group,
        true,
      )[0];
    // From the river the bastion wall comes first, near the outline's far end.
    expect(first([60, 6, 0.3], [-1, 0, 0])!.point.x).toBeGreaterThan(18);
    // Above its turrets the same sightline crosses the terrace to the tower.
    const tower = first([60, 16.6, -3], [-1, 0, 0])!.point.x;
    expect(tower).toBeLessThan(-7);
    expect(tower).toBeGreaterThan(-10);
    // The terrace is open to the sky, well below the tower's walk.
    expect(first([13, 40, 0], [0, -1, 0])!.point.y).toBeCloseTo(7.73, 1);
    expect(first([-14, 40, 4], [0, -1, 0])!.point.y).toBeGreaterThan(21);
    disposeLandmark(built);
  });

  it("puts the bastion door where the mapped footbridge arrives", () => {
    const built = buildTorreDeBelem({ survey, foundationDepth: 1.8 });
    const last = new THREE.Vector3(-6899.347, GROUND_Y + 1.4, 1754.98);
    const { right } = localBasis(survey.yaw);
    const inward = new THREE.Vector3(right.x, 0, right.z);
    // Walk in from the landing: the opening is set back behind the wall line.
    const start = last.clone().addScaledVector(inward, -2);
    const hit = new THREE.Raycaster(start, inward).intersectObject(built.group, true)[0]!;
    expect(hit.distance).toBeGreaterThan(2.2);
    expect(hit.distance).toBeLessThan(3.4);
    disposeLandmark(built);
  });

  it("is deterministic and one draw call", () => {
    const first = buildTorreDeBelem({ survey });
    const second = buildTorreDeBelem({ survey });
    expect(second.stats.triangles).toBe(first.stats.triangles);
    expect(first.stats.triangles).toBeGreaterThan(2500);
    expect(first.stats.triangles).toBeLessThan(20_000);
    expect(first.stats.drawCalls).toBe(1);
    expect(first.stats.buildMs).toBeLessThan(1500);
    disposeLandmark(first);
    disposeLandmark(second);
  });
});
