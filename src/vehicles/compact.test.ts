import { expect, it } from "vitest";
import { Mesh, Vector3, Raycaster, MeshStandardMaterial } from "three";
import { flank, sheet, wheelOpening, compactAxles } from "./compact-shell";
import { createVehicleVisual } from "./visual";
import { vehicleSpec } from "./specs";

it("keeps a smooth shoulder above each tyre through the entire opening", () => {
  const spec = vehicleSpec("hatchback");
  expect([...new Set(spec.wheels.map((w) => w.z))]).toEqual(compactAxles);
  for (const wheel of spec.wheels) {
    for (let i = 0; i < 101; i++) {
      const angle = (i * Math.PI) / 100;
      const z = wheel.z + wheel.radius * Math.cos(angle);
      const tyreTop = wheel.radius * (1 + Math.sin(angle));
      expect(wheelOpening(z)).toBeGreaterThan(tyreTop + 0.05);
    }
  }
  expect(flank(0.55, 0)).toBeGreaterThan(flank(0.17, 0));
  expect(flank(0.55, 0)).toBeGreaterThan(flank(0.55, 1.86));
});

it("keeps smooth sheet winding and lens coordinates after reflection", () => {
  for (const reverse of [false, true]) {
    const g = sheet(3, 5, (u, v) => [u, v, 0], reverse);
    expect(g.index?.count).toBe(90);
    expect(g.getAttribute("uv").count).toBe(24);
    expect(g.getAttribute("normal").getZ(1)).toBe(reverse ? -1 : 1);
    g.dispose();
  }
});

it("leaves the cabin hollow, keeps seats when parked and batches the curved body", () => {
  const visual = createVehicleVisual("hatchback", { privateCompact: true });
  visual.group.updateMatrixWorld(true);
  const cabin = visual.group.getObjectByName("vehicle:cabin")!;
  expect(cabin.visible).toBe(false);
  const ray = new Raycaster(new Vector3(0.31, 0.69, 0.01), new Vector3(0, -1, 0));
  const hit = ray
    .intersectObject(visual.group)
    .find((h) => (h.object as Mesh).material instanceof MeshStandardMaterial);
  expect(hit!.point.y).toBeLessThan(0.08);
  visual.setDriverVisible?.(true);
  expect(cabin.visible).toBe(true);
  let triangles = 0,
    meshes = 0;
  visual.group.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    meshes++;
    const g = obj.geometry;
    triangles += (g.index?.count ?? g.getAttribute("position").count) / 3;
    expect(Number.isFinite(g.boundingSphere?.radius ?? 0)).toBe(true);
    if (obj.material.userData.tailLens) expect(g.hasAttribute("uv")).toBe(true);
  });
  console.log("Private hatchback", triangles, "triangles", meshes, "meshes");
  expect(meshes).toBeLessThan(40);
  expect(triangles).toBeLessThan(60000);
  visual.dispose();
});
