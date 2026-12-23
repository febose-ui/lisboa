import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MeshKit, sectionMesh } from "./kit";

/** Every triangle's normal must point away from the solid's centre. */
function outward(geometry: THREE.BufferGeometry, centre: THREE.Vector3) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  let bad = 0;
  for (let i = 0; i < position.count; i += 3) {
    const c = new THREE.Vector3();
    for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(position, i + k));
    c.divideScalar(3).sub(centre);
    const n = new THREE.Vector3().fromBufferAttribute(normal, i);
    if (n.dot(c) <= 0) bad++;
  }
  return bad;
}

describe("MeshKit", () => {
  it("boxes face outward at any yaw", () => {
    for (const yaw of [0, 0.7, -2.1]) {
      const kit = new MeshKit();
      kit.box(5, 2, -3, 1, 2, 3, yaw, "#fff", 0.6);
      expect(outward(kit.build(), new THREE.Vector3(5, 2, -3))).toBe(0);
    }
  });

  it("beams face outward in any direction", () => {
    const kit = new MeshKit();
    kit.beam({ x: 0, y: 0, z: 0 }, { x: 10, y: 4, z: -3 }, 1, 2, "#fff");
    expect(outward(kit.build(), new THREE.Vector3(5, 2, -1.5))).toBe(0);
    const vertical = new MeshKit();
    vertical.beam({ x: 0, y: 0, z: 0 }, { x: 0, y: 10, z: 0 }, 1, 1, "#fff");
    expect(outward(vertical.build(), new THREE.Vector3(0, 5, 0))).toBe(0);
  });

  it("prisms face outward for both windings", () => {
    const square = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 10 },
      { x: 0, z: 10 },
    ];
    for (const ring of [square, [...square].reverse()]) {
      const kit = new MeshKit();
      kit.prism(ring, 0, 5, "#fff");
      expect(outward(kit.build(), new THREE.Vector3(5, 2.5, 5))).toBe(0);
    }
  });

  it("caps a prism around its courtyard hole", () => {
    const outer = [
      { x: 0, z: 0 },
      { x: 20, z: 0 },
      { x: 20, z: 20 },
      { x: 0, z: 20 },
    ];
    const hole = [
      { x: 7, z: 7 },
      { x: 13, z: 7 },
      { x: 13, z: 13 },
      { x: 7, z: 13 },
    ];
    const kit = new MeshKit();
    kit.prism(outer, 0, 5, "#fff", "#fff", [hole]);
    const geometry = kit.build();
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    let capArea = 0;
    let wallArea = 0;
    for (let i = 0; i < position.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(position, i);
      const b = new THREE.Vector3().fromBufferAttribute(position, i + 1);
      const c = new THREE.Vector3().fromBufferAttribute(position, i + 2);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
      if (normal.getY(i) > 0.99) capArea += area;
      else wallArea += area;
    }
    expect(capArea).toBeCloseTo(400 - 36, 1);
    expect(wallArea).toBeCloseTo((4 * 20 + 4 * 6) * 5, 1);
  });

  it("splits a long mesh into cullable sections without losing triangles", () => {
    const kit = new MeshKit();
    for (let z = 0; z < 400; z += 20) kit.box(0, 0, z + 10, 1, 1, 10, 0, "#fff");
    const geometry = kit.build();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.name = "long";
    const parts = sectionMesh(mesh, 4);
    expect(parts).toHaveLength(4);
    const triangles = (part: THREE.Mesh) => part.geometry.getAttribute("position").count / 3;
    expect(parts.reduce((sum, part) => sum + triangles(part), 0)).toBe(triangles(mesh));
    for (const part of parts) {
      part.geometry.computeBoundingSphere();
      expect(part.geometry.boundingSphere!.radius).toBeLessThan(geometry.boundingSphere!.radius);
      expect(part.geometry.getAttribute("color")).toBeDefined();
    }
    expect(parts.map((part) => part.name)).toEqual(["long:0", "long:1", "long:2", "long:3"]);
  });

  it("leaves a short mesh whole", () => {
    const kit = new MeshKit();
    kit.box(0, 0, 0, 1, 1, 1, 0, "#fff");
    const mesh = new THREE.Mesh(kit.build(), new THREE.MeshBasicMaterial());
    const parts = sectionMesh(mesh, 4);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toBe(mesh);
  });
});
