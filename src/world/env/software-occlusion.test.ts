import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { isOcclusionCandidate, limitInstancesByDistance } from "./software-occlusion";

function mesh(triangles: number, material: THREE.Material = new THREE.MeshBasicMaterial()) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(triangles * 9), 3));
  return new THREE.Mesh(geometry, material);
}

describe("software occlusion candidates", () => {
  it("enrolls large static meshes and instanced batches", () => {
    const arcade = mesh(8000);
    arcade.name = "arcade:carved";
    expect(isOcclusionCandidate(arcade)).toBe(true);

    const batch = new THREE.InstancedMesh(mesh(200).geometry, new THREE.MeshBasicMaterial(), 10);
    batch.name = "Lisbon pedestrians";
    expect(isOcclusionCandidate(batch)).toBe(true);
  });

  it("skips small, transparent, unlit and dynamic meshes", () => {
    expect(isOcclusionCandidate(mesh(10))).toBe(false);
    expect(
      isOcclusionCandidate(mesh(8000, new THREE.MeshBasicMaterial({ transparent: true }))),
    ).toBe(false);
    const software = new THREE.MeshBasicMaterial();
    software.userData.softwareLit = true;
    expect(isOcclusionCandidate(mesh(8000, software))).toBe(false);
    const multi = mesh(8000);
    multi.material = [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ] as unknown as THREE.Material;
    expect(isOcclusionCandidate(multi)).toBe(false);

    const vehicle = new THREE.Group();
    vehicle.name = "vehicle-hatchback";
    const car = mesh(8000);
    vehicle.add(car);
    expect(isOcclusionCandidate(car)).toBe(false);

    const props = new THREE.Group();
    props.name = "props";
    const prop = mesh(8000);
    props.add(prop);
    expect(isOcclusionCandidate(prop)).toBe(false);

    const sky = mesh(8000);
    sky.name = "lisboa-sky";
    expect(isOcclusionCandidate(sky)).toBe(false);
  });

  it("keeps the nearest instances and compacts matrices, colours and gait", () => {
    const geometry = mesh(1).geometry;
    const gait = new THREE.InstancedBufferAttribute(new Float32Array(5 * 2), 2);
    geometry.setAttribute("gait", gait);
    const batch = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), 5);
    batch.count = 5;
    batch.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(5 * 3), 3);
    const matrix = new THREE.Matrix4();
    const xs = [50, 10, 30, 2, 20];
    for (let index = 0; index < xs.length; index++) {
      matrix.makeTranslation(xs[index]!, 0, 0);
      batch.setMatrixAt(index, matrix);
      batch.setColorAt(index, new THREE.Color(index / 10, 0, 0));
      gait.setXY(index, index, index);
    }
    expect(limitInstancesByDistance(batch, { x: 0, z: 0 }, 2)).toBe(2);
    expect(batch.count).toBe(2);
    const kept = [0, 1].map((index) => {
      const m = new THREE.Matrix4();
      batch.getMatrixAt(index, m);
      return m.elements[12];
    });
    expect(kept).toEqual([10, 2]);
    expect((batch.instanceColor!.array as Float32Array)[0]).toBeCloseTo(0.1);
    expect((batch.instanceColor!.array as Float32Array)[3]).toBeCloseTo(0.3);
    expect((gait.array as Float32Array)[0]).toBe(1);
    expect((gait.array as Float32Array)[2]).toBe(3);
  });
});
