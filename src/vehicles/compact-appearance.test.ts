import { describe, expect, it } from "vitest";
import { Mesh, Scene } from "three";
import { compactAppearance, createVehicleVisual, type VehicleVisual } from "./visual";
import { createTrafficLod } from "./traffic-lod";
import { createWipers } from "./wipers";
import { vehicleSpec } from "./specs";

function count(visual: VehicleVisual) {
  let draws = 0;
  visual.group.traverseVisible((node) => {
    if (node instanceof Mesh) draws++;
  });
  return draws;
}

describe("compact traffic variations", () => {
  it("selects a repeatable, finite mix of saloons and hatchbacks", () => {
    const ids = Array.from({ length: 64 }, (_, i) => "traffic-" + i);
    const models = ids.map(compactAppearance);
    expect(new Set(models.map((model) => model.colour)).size).toBe(8);
    expect(ids.map(compactAppearance)).toEqual(models);
    expect(models.some((model) => model.sedan)).toBe(true);
    expect(models.some((model) => !model.sedan)).toBe(true);
  });
  it("keeps the normal starter and carries the classic body through repaint, LOD and restoration", () => {
    const id = Array.from({ length: 20 }, (_, i) => "traffic-" + i).find(
      (id) => compactAppearance(id).sedan,
    )!;
    const hatch = createVehicleVisual("hatchback", { driver: true });
    const sedan = createVehicleVisual("hatchback", { driver: true, appearanceId: id });
    const restored = createVehicleVisual("hatchback", { driver: true, sedan: true });
    const scene = new Scene(),
      lod = createTrafficLod(scene);
    try {
      expect(hatch.sedan).toBe(false);
      expect(hatch.paintColour!()).toBe(vehicleSpec("hatchback").bodyColor);
      expect(sedan.sedan).toBe(true);
      expect(count(sedan)).toBeLessThanOrEqual(count(hatch));
      restored.setPaint!(sedan.paintColour!());
      for (const visual of [hatch, sedan, restored]) lod.add("hatchback", visual);
      const [normal, saloon, other] = scene.children as Mesh[];
      expect(saloon!.geometry).toBe(other!.geometry);
      expect(normal!.geometry).not.toBe(saloon!.geometry);
      expect(normal!.geometry.getAttribute("position").array).not.toEqual(
        saloon!.geometry.getAttribute("position").array,
      );
      sedan.setPaint!(0x996543);
      expect(sedan.sedan).toBe(true);
      expect(sedan.paintColour!()).toBe(0x996543);
      const wipers = createWipers();
      wipers.begin(1, 0.8);
      wipers.fit(sedan.group, vehicleSpec("hatchback"));
      expect(wipers.object.count).toBe(4);
      wipers.fit(hatch.group, vehicleSpec("hatchback"));
      expect(wipers.object.count).toBe(10);
      wipers.object.geometry.dispose();
      wipers.object.material.dispose();
    } finally {
      lod.dispose();
      hatch.dispose();
      sedan.dispose();
      restored.dispose();
    }
  });
});
