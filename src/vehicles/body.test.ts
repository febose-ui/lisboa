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

  it("narrows the hatchback greenhouse and keeps the bumper ends inside the wings", () => {
    const spec = vehicleSpec("hatchback");
    const { group, roofY } = buildSculptedBody(spec, "hatchback", paint());
    const { x, z } = spec.halfExtents;
    const ground = roofY - 1.47;
    let top = 0,
      bottom = 0,
      bumper = 0;
    for (const mesh of group.children) {
      if (!(mesh instanceof THREE.Mesh)) continue;
      const pos = mesh.geometry.getAttribute("position");
      for (let i = 0; i < pos.count; i++) {
        const width = Math.abs(pos.getX(i)),
          y = pos.getY(i);
        if (mesh.material.name === "glass") {
          if (y > roofY - 0.1) top = Math.max(top, width);
          if (y < roofY - 0.45) bottom = Math.max(bottom, width);
        }
        if (mesh.material.name === "trim" && Math.abs(pos.getZ(i)) > z - 0.16 && y < ground + 0.42)
          bumper = Math.max(bumper, width);
      }
    }
    expect(top).toBeGreaterThan(x * 0.65);
    expect(top).toBeLessThan(bottom * 0.91);
    expect(bumper).toBeGreaterThan(x * 0.75);
    expect(bumper).toBeLessThan(x * 0.9);
  });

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
