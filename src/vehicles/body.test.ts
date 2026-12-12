import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildSculptedBody, type SculptedPaint } from "./body";
import { vehicleSpec } from "./specs";

function paint(): SculptedPaint {
  const names = [
    "body",
    "roof",
    "trim",
    "glass",
    "accent",
    "headlight",
    "taillight",
    "chrome",
    "occupant",
    "skin",
  ];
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
    ["hatchback", "classic"],
    ["taxi", "sedan"],
    ["van", "van"],
    ["bus", "bus"],
  ] as const) {
    it(`puts the ${style} lamps on the bevelled body skin, not inside it`, () => {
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

  it("brings commercial glazing out beyond the bevelled shell", () => {
    for (const type of ["bus", "van"] as const) {
      const spec = vehicleSpec(type);
      const { group } = buildSculptedBody(spec, type, paint());
      const glass = extent(group, "glass");
      expect(glass.max.z).toBeGreaterThan(extent(group, "body").max.z);
      const front = type === "bus" ? -spec.halfExtents.z - 0.09 : -spec.halfExtents.z + 0.18;
      expect(glass.min.z).toBeLessThan(front);
    }
  });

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

  it("builds a separately toggleable occupied cabin for enclosed cars", () => {
    const { cabin } = buildSculptedBody(vehicleSpec("hatchback"), "hatchback", paint());
    expect(cabin).toBeDefined();
    expect(cabin?.name).toBe("vehicle:cabin");
    const meshes: THREE.Mesh[] = [];
    cabin?.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    expect(meshes.length).toBeGreaterThan(1);
    expect(meshes.every((mesh) => mesh.parent === cabin)).toBe(true);
  });

  it("tapers the passenger-car nose and tail instead of extruding a slab", () => {
    const spec = vehicleSpec("hatchback");
    const { group } = buildSculptedBody(spec, "hatchback", paint());
    const widths = { nose: 0, waist: 0, tail: 0 };
    group.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || (object.material as THREE.Material).name !== "body")
        return;
      const position = object.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        const x = Math.abs(position.getX(i));
        const y = position.getY(i);
        const z = position.getZ(i);
        if (y < -0.22) continue;
        if (z < -spec.halfExtents.z + 0.18) widths.nose = Math.max(widths.nose, x);
        if (z > 0.25 && z < 0.65) widths.waist = Math.max(widths.waist, x);
        if (z > spec.halfExtents.z - 0.18) widths.tail = Math.max(widths.tail, x);
      }
    });
    expect(widths.waist).toBeGreaterThan(0.7);
    expect(widths.nose).toBeLessThan(widths.waist * 0.94);
    expect(widths.tail).toBeLessThan(widths.waist * 0.97);
  });
});
