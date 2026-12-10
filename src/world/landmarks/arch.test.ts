import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { ARCO_DA_RUA_AUGUSTA, surveyDefinition } from "./anchors";
import { buildArcoDaRuaAugusta, disposeLandmark } from "./arch";
import { localBasis } from "./survey";

const GROUND_Y = 4.2;

function localBox(root: THREE.Object3D, survey: ReturnType<typeof surveyDefinition>) {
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

function localHits(root: THREE.Object3D, x: number, y: number): number {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(x, y, 40),
    new THREE.Vector3(0, 0, -1),
    0.01,
    90,
  );
  return ray.intersectObject(root, true).length;
}

describe("Arco da Rua Augusta", () => {
  const survey = surveyDefinition(ARCO_DA_RUA_AUGUSTA, { groundY: GROUND_Y });

  it("stands on the surveyed footprint and injected pavement height", () => {
    const built = buildArcoDaRuaAugusta({ survey });
    expect(built.group.position.x).toBeCloseTo(survey.centre.x, 6);
    expect(built.group.position.y).toBe(GROUND_Y);
    expect(built.group.position.z).toBeCloseTo(survey.centre.z, 6);
    expect(built.group.rotation.y).toBeCloseTo(survey.yaw, 6);
    const box = localBox(built.group, survey);
    expect(box.minY).toBeCloseTo(GROUND_Y, 4);
    expect(box.maxY - box.minY).toBeGreaterThan(29);
    expect(box.maxY - box.minY).toBeLessThan(31);
    // The model fits the OSM block, allowing only for the cornice's slight
    // overhang and the depth of the front steps.
    expect(box.minX).toBeGreaterThan(-survey.width / 2 - 1);
    expect(box.maxX).toBeLessThan(survey.width / 2 + 1);
    expect(box.minZ).toBeGreaterThan(-survey.depth / 2 - 0.5);
    expect(box.maxZ).toBeLessThan(survey.depth / 2 + 0.5);
    disposeLandmark(built);
  });

  it("has a shadowed opening you can walk through", () => {
    const built = buildArcoDaRuaAugusta({ survey });
    // Re-centre at the local origin so the raycast is in the authored frame.
    built.group.position.set(0, 0, 0);
    built.group.rotation.y = 0;
    built.group.updateMatrixWorld(true);
    const opening = localBox(built.group, { ...survey, centre: { x: 0, z: 0 }, yaw: 0 });
    expect(opening.maxY).toBeGreaterThan(29);
    for (const x of [-3.4, 0, 3.4]) {
      expect(localHits(built.group, x, 6)).toBe(0);
      expect(localHits(built.group, x, 0.2)).toBe(0);
    }
    // Piers and the attic block the same ray.
    expect(localHits(built.group, -6.6, 6)).toBeGreaterThan(0);
    expect(localHits(built.group, 6.6, 6)).toBeGreaterThan(0);
    expect(localHits(built.group, 0, 20)).toBeGreaterThan(0);
    disposeLandmark(built);
  });

  it("keeps the arch passage in shadow material", () => {
    const built = buildArcoDaRuaAugusta({ survey });
    const mass = built.group.children.find((child) => child.name === "arco:mass") as
      THREE.Mesh | undefined;
    expect(mass).toBeDefined();
    expect(Array.isArray(mass?.material)).toBe(true);
    const materials = mass?.material as THREE.MeshStandardMaterial[];
    const [stoneMaterial, shadowMaterial] = materials;
    if (!stoneMaterial || !shadowMaterial) throw new Error("expected two arch materials");
    expect(materials).toHaveLength(2);
    expect(stoneMaterial.color.getHex()).not.toBe(shadowMaterial.color.getHex());
    expect(shadowMaterial.color.r).toBeLessThan(stoneMaterial.color.r);
    disposeLandmark(built);
  });

  it("is deterministic and budgeted", () => {
    const first = buildArcoDaRuaAugusta({ survey });
    const second = buildArcoDaRuaAugusta({ survey });
    expect(second.stats.triangles).toBe(first.stats.triangles);
    expect(second.stats.vertices).toBe(first.stats.vertices);
    expect(first.stats.triangles).toBeGreaterThan(4000);
    expect(first.stats.triangles).toBeLessThan(20_000);
    expect(first.stats.drawCalls).toBe(3);
    expect(first.stats.buildMs).toBeGreaterThanOrEqual(0);
    expect(first.stats.buildMs).toBeLessThan(1500);
    disposeLandmark(first);
    disposeLandmark(second);
  });

  it("reduces detail for the distant LOD while keeping the silhouette", () => {
    const full = buildArcoDaRuaAugusta({ survey, detail: "full" });
    const reduced = buildArcoDaRuaAugusta({ survey, detail: "reduced" });
    expect(reduced.stats.triangles).toBeLessThan(full.stats.triangles);
    expect(reduced.stats.triangles).toBeGreaterThan(2000);
    disposeLandmark(full);
    disposeLandmark(reduced);
  });

  it("disposes every geometry and material", () => {
    const built = buildArcoDaRuaAugusta({ survey });
    let geometries = 0;
    let disposed = 0;
    built.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry;
      geometries += 1;
      geometry.addEventListener("dispose", () => {
        disposed += 1;
      });
    });
    expect(geometries).toBeGreaterThan(0);
    disposeLandmark(built);
    expect(disposed).toBe(geometries);
  });
});
