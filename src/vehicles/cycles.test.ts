import { describe, expect, it } from "vitest";
import { Box3, Mesh, Vector3, type Object3D } from "three";
import { createVehicleVisual } from "./visual";
import { vehicleSpec } from "./specs";

const rider = { jacket: 0x3e5872, helmet: 0xe7e3da };

function triangles(root: Object3D) {
  let count = 0;
  root.traverse((node) => {
    if (node instanceof Mesh)
      count += (node.geometry.index?.count ?? node.geometry.getAttribute("position").count) / 3;
  });
  return count;
}

describe("scooters and tuk-tuks", () => {
  for (const type of ["motorbike", "tuktuk"] as const) {
    const spec = vehicleSpec(type);
    const ground = spec.wheels[0]!.y - spec.suspension.restLength - spec.wheels[0]!.radius;

    it(`stands the ${type} on its tyres inside its collision size`, () => {
      const visual = createVehicleVisual(type);
      visual.group.updateMatrixWorld(true);
      const box = new Box3().setFromObject(visual.group);
      expect(box.min.y).toBeGreaterThan(ground - 0.01);
      expect(box.min.y).toBeLessThan(ground + 0.02);
      expect(box.max.z).toBeLessThan(spec.halfExtents.z + 0.12);
      expect(box.min.z).toBeGreaterThan(-spec.halfExtents.z - 0.12);
      visual.dispose();
    });

    it(`turns the ${type} fork with the front wheel only`, () => {
      const visual = createVehicleVisual(type);
      const forks = visual.wheels.map((wheel) => wheel.pivot.getObjectByName("vehicle:fork"));
      const steered = spec.wheels.findIndex((wheel) => wheel.steer);
      expect(forks.map(Boolean)).toEqual(spec.wheels.map((_, i) => i === steered));
      // The mudguard is centred over the tyre whichever way the wheel points.
      const { pivot, radius } = visual.wheels[steered]!;
      for (const angle of [0, 0.5]) {
        pivot.rotation.y = angle;
        visual.group.updateMatrixWorld(true);
        const box = new Box3().setFromObject(forks[steered]!);
        const hub = pivot.getWorldPosition(new Vector3());
        expect(Math.abs((box.min.x + box.max.x) / 2 - hub.x)).toBeLessThan(0.12);
        expect(box.max.y).toBeGreaterThan(hub.y + radius);
      }
      visual.dispose();
    });
  }

  it("fills a touring tuk-tuk but leaves the player's empty", () => {
    const empty = createVehicleVisual("tuktuk");
    const touring = createVehicleVisual("tuktuk", { rider });
    const bare = triangles(empty.group);
    // Driver and two passengers, against the driver alone.
    const party = triangles(touring.group) - bare;
    empty.setDriverVisible!(true);
    const alone = triangles(empty.group) - bare;
    expect(alone).toBeGreaterThan(500);
    expect(party).toBeGreaterThan(alone * 2);
    expect(triangles(touring.group)).toBeLessThan(10000);
    empty.dispose();
    touring.dispose();
  });
});
