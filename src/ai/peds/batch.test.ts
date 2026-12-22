import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createPedestrianBatch, createPedestrianGeometry, skirtVehicle } from "./batch";
import { createPlazaFixture } from "./fixtures";
import { createPedestrianSystem } from "./system";

const fixture = createPlazaFixture();

describe("pedestrian batch rendering hook", () => {
  it("builds an original single-draw geometry", () => {
    const geometry = createPedestrianGeometry();
    const position = geometry.getAttribute("position");
    expect(position.count).toBeGreaterThan(0);
    expect(position.count % 3).toBe(0);
    expect(geometry.getAttribute("normal")).toBeDefined();
    geometry.dispose();
  });

  it("uploads one instance per visible agent and hides riders", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 16 });
    const crowd = system.spawnCrowd(10);
    const batch = createPedestrianBatch(system, { capacity: 16 });
    expect(batch.update().instances).toBe(10);
    expect(batch.metrics().drawCalls).toBe(1);
    expect(batch.metrics().triangles).toBe(batch.baseTriangles * 10);
    expect(batch.object3D.count).toBe(10);

    const rider = crowd[0]!;
    system.setRiding(rider.state.id, true);
    expect(batch.update().instances).toBe(9);
    expect(batch.object3D.count).toBe(9);

    batch.setVisible(false);
    expect(batch.update().drawCalls).toBe(0);
    batch.setVisible(true);
    expect(batch.update().instances).toBe(9);
    batch.dispose();
    expect(batch.object3D.parent).toBeNull();
  });

  it("culls beyond the focus distance and respects the capacity", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 20 });
    system.spawnCrowd(12);
    const capped = createPedestrianBatch(system, { capacity: 5 });
    expect(capped.update().instances).toBe(5);
    capped.dispose();
    const culled = createPedestrianBatch(system, { capacity: 20, cullDistance: 12 });
    const firstAgent = [...system.agents()][0]!;
    const focus = firstAgent.state.position;
    const visible = culled.update(focus);
    expect(visible.instances).toBeLessThan(12);
    expect(visible.instances).toBeGreaterThan(0);
    culled.dispose();
  });
});

it("retains skin and clothing colours and updates only moving strides", () => {
  const system = createPedestrianSystem({ navData: fixture.navData });
  system.spawnCrowd(14);
  const batch = createPedestrianBatch(system);
  for (let i = 0; i < 80; i++) system.update(1 / 60);
  batch.update(undefined, 0);
  const geometry = batch.object3D.geometry;
  const gait = geometry.getAttribute("gait");
  const parts = geometry.getAttribute("part");
  const limbs = new Set<number>();
  for (let i = 0; i < parts.count; i++) limbs.add(parts.getX(i));
  expect(limbs).toEqual(new Set([0, 1, -1, 2, -2]));
  expect(geometry.getAttribute("color").count).toBe(parts.count);
  const before = Array.from(gait.array);
  batch.update(undefined, 0.13);
  expect(Array.from(gait.array)).not.toEqual(before);
  for (let i = 0; i < 14; i++) expect(gait.getY(i)).toBe(before[2 * i + 1]);
  batch.dispose();
});

it("keeps crossing and parallel foot traffic clear of a parked hatchback on the same level", () => {
  const car = {
    id: "car",
    type: "hatchback" as const,
    heading: Math.PI / 2,
    position: { x: 1, y: 0, z: 3 },
  };
  for (const x of [-1, 0, 1, 2, 3]) {
    const point = new Vector3(x, 0, 3);
    skirtVehicle(point, Math.PI / 2, car);
    expect(point.z).toBeCloseTo(1.73);
  }
  const crossing = new Vector3(1, 0, 3);
  skirtVehicle(crossing, 0, car);
  expect(crossing.x).toBeCloseTo(3.35);
  for (const point of [new Vector3(1, 4, 3), new Vector3(1, 0, 9)]) {
    const before = point.clone();
    skirtVehicle(point, 0, car);
    expect(point).toEqual(before);
  }
});

it("leaves room for the player next to the car and away from it", () => {
  const car = { id: "car", type: "hatchback" as const, heading: 0, position: { x: 0, y: 0, z: 0 } };
  for (const x of [1.65, 12]) {
    const walker = new Vector3(x, 0, 0);
    const point = new Vector3(x === 12 ? 12 : 0.6, 0, 0);
    skirtVehicle(point, 0, car, walker);
    expect(point.distanceTo(walker)).toBeCloseTo(0.89);
    expect(point.x).toBeGreaterThan(1.27);
  }
});
