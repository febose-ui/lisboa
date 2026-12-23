import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MeshKit } from "./kit";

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
});
