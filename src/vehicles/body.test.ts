import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildSculptedBody, type SculptedPaint } from "./body";
import { vehicleSpec } from "./specs";

function paint(): SculptedPaint {
  const names = ["body", "roof", "trim", "glass", "accent", "headlight", "taillight", "chrome"];
  return Object.fromEntries(
    names.map((name) => {
      const material = new THREE.MeshBasicMaterial();
      material.name = name;
      return [name, material];
    }),
  ) as unknown as SculptedPaint;
}

function extent(group: THREE.Group, name: string) {
  const box = new THREE.Box3();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && (object.material as THREE.Material).name === name) {
      object.geometry.computeBoundingBox();
      box.union(object.geometry.boundingBox!);
    }
  });
  return box;
}

describe("sculpted car bodies", () => {
  for (const [type, style] of [
    ["hatchback", "hatchback"],
    ["taxi", "sedan"],
  ] as const) {
    it(`puts the ${type} lamps on the bevelled body skin, not inside it`, () => {
      const { group } = buildSculptedBody(vehicleSpec(type), style, paint());
      const body = extent(group, "body");
      const tail = extent(group, "taillight");
      const head = extent(group, "headlight");
      // Forward is -Z: headlamps must reach the nose and tail lamps the tail.
      expect(tail.max.z).toBeGreaterThanOrEqual(body.max.z - 0.01);
      expect(head.min.z).toBeLessThanOrEqual(body.min.z + 0.01);
      expect(tail.max.x - tail.min.x).toBeGreaterThan(1);
    });
  }

  it("keeps UVs only on the tail lens material when merging lamp geometry", () => {
    const materials = paint();
    materials.taillight.userData.tailLens = true;
    const { group } = buildSculptedBody(vehicleSpec("hatchback"), "hatchback", materials);
    const attributes = new Map<string, string[]>();
    group.traverse((object) => {
      if (object instanceof THREE.Mesh)
        attributes.set(
          (object.material as THREE.Material).name,
          Object.keys(object.geometry.attributes),
        );
    });
    expect(attributes.get("taillight")).toContain("uv");
    expect(attributes.get("body")).not.toContain("uv");
  });
});
