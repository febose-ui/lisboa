import { expect, it } from "vitest";
import { Mesh, Vector3, Raycaster, MeshStandardMaterial } from "three";
import { artGeometry } from "../art/mesh";
import hatchback from "../art/hatchback.json";
import { createVehicleVisual } from "./visual";
import { vehicleSpec } from "./specs";

it("keeps the cut arches clear of each tyre and closed behind it", () => {
  const visual = createVehicleVisual("hatchback", { privateCompact: true });
  visual.group.updateMatrixWorld(true);
  const spec = vehicleSpec("hatchback");
  const shell = visual.group.children[0]!;
  for (const wheel of spec.wheels) {
    const side = Math.sign(wheel.x);
    const hub = wheel.y - spec.suspension.restLength;
    const probe = (radius: number, angle: number) =>
      new Raycaster(
        new Vector3(side * 2, hub + radius * Math.sin(angle), wheel.z + radius * Math.cos(angle)),
        new Vector3(-side, 0, 0),
      ).intersectObject(shell)[0]!.point.x * side;
    for (let i = 1; i < 12; i++) {
      const angle = (i * Math.PI) / 12;
      // Inside the opening the first hit is the liner, behind the tyre.
      expect(probe(wheel.radius + 0.03, angle)).toBeLessThan(Math.abs(wheel.x) - 0.13);
      expect(probe(wheel.radius + 0.12, angle)).toBeGreaterThan(0.6);
    }
  }
  visual.dispose();
});

it("decodes consistent, outward-facing art for every part", () => {
  for (const key of Object.keys(hatchback.parts)) {
    const g = artGeometry(hatchback, key);
    const index = g.index!;
    const count = g.getAttribute("position").count;
    expect(index.count % 3).toBe(0);
    for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(count);
    g.dispose();
  }
  const body = artGeometry(hatchback, "body");
  const position = body.getAttribute("position");
  const normal = body.getAttribute("normal");
  let outward = 0,
    flank = 0;
  for (let i = 0; i < position.count; i++) {
    // The door skins only: handles and mirrors are closed solids with far sides.
    if (Math.abs(position.getX(i)) < 0.79 || Math.abs(position.getZ(i)) > 1) continue;
    if (position.getY(i) > 0.76) continue;
    flank++;
    if (normal.getX(i) * position.getX(i) > 0) outward++;
  }
  expect(outward / flank).toBeGreaterThan(0.95);
  body.dispose();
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
