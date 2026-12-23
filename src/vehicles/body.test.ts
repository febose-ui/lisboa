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
  ] as const) {
    it(`leaves every ${style} lamp visible on the rounded skin`, () => {
      const { group, headlights, taillights } = buildSculptedBody(
        vehicleSpec(type),
        style,
        paint(),
      );
      group.updateMatrixWorld(true);
      expect(headlights.length).toBeGreaterThan(0);
      expect(taillights.length).toBeGreaterThan(0);
      for (const [lamps, end] of [
        [headlights, -1],
        [taillights, 1],
      ] as const) {
        const position = lamps[0]!.geometry.getAttribute("position");
        let shown = 0,
          left = 0,
          right = 0;
        for (let i = 0; i < position.count; i += 3) {
          const centre = new THREE.Vector3();
          const corner = new THREE.Vector3();
          for (let k = 0; k < 3; k++)
            centre.addScaledVector(corner.fromBufferAttribute(position, i + k), 1 / 3);
          // Lamps wrap the corners, so look at each from diagonally outside.
          const view = new THREE.Vector3(Math.sign(centre.x) * 0.6, 0.05, end).normalize();
          const hit = new THREE.Raycaster(
            centre.clone().addScaledVector(view, 3),
            view.clone().negate(),
          ).intersectObject(group)[0];
          if (hit && lamps.includes(hit.object as THREE.Mesh)) shown++;
          left = Math.min(left, centre.x);
          right = Math.max(right, centre.x);
        }
        expect(shown / (position.count / 3)).toBeGreaterThan(0.95);
        expect(right - left).toBeGreaterThan(1);
      }
    });
  }

  for (const [type, style] of [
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
    const ground = spec.wheels[0]!.y - spec.suspension.restLength - spec.wheels[0]!.radius;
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
          if (y > roofY - 0.2) top = Math.max(top, width);
          if (y < roofY - 0.45) bottom = Math.max(bottom, width);
        }
        if (mesh.material.name === "trim" && Math.abs(pos.getZ(i)) > z - 0.3 && y < ground + 0.42)
          bumper = Math.max(bumper, width);
      }
    }
    expect(top).toBeGreaterThan(x * 0.65);
    expect(top).toBeLessThan(bottom * 0.91);
    expect(bumper).toBeGreaterThan(x * 0.75);
    // The caps round off in plan, so the lower valance stays within the wings.
    expect(bumper).toBeLessThan(x * 0.96);
  });

  it("rests roof fittings on the skin and closes the underside for shadows", () => {
    for (const [type, style] of [
      ["hatchback", "hatchback"],
      ["taxi", "sedan"],
    ] as const) {
      const { group, roofY } = buildSculptedBody(vehicleSpec(type), style, paint());
      group.updateMatrixWorld(true);
      const down = new THREE.Raycaster(new THREE.Vector3(0, 3, 0.05), new THREE.Vector3(0, -1, 0));
      expect(Math.abs(down.intersectObject(group)[0]!.point.y - roofY)).toBeLessThan(0.04);
      const up = new THREE.Raycaster(new THREE.Vector3(0.3, -2, 0.4), new THREE.Vector3(0, 1, 0));
      expect(up.intersectObject(group)[0]!.point.y).toBeLessThan(-0.35);
    }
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
