import { BoxGeometry, Group, Mesh, Scene } from "three";
import { describe, expect, it } from "vitest";
import type { ChunkStreamer, TerrainSampler, Vec3 } from "../contracts";
import { createTrafficFixture } from "../ai/traffic/fixtures";
import {
  createVehicleVisual,
  vehicleSpec,
  type VehicleHandle,
  type VehicleSystemHandle,
} from "../vehicles";
import { carObstacles, createBeacons, createLisbonTraffic, distanceToCar } from "./lisbon-traffic";

const car = {
  position: { x: 10, y: 0, z: 0 },
  heading: Math.PI / 2,
  halfExtents: { x: 1, z: 6 },
};

describe("reaching for a car", () => {
  it("measures to the side, not to the middle", () => {
    // Heading π/2 lays the length of the car along x.
    expect(distanceToCar({ x: 14, y: 0, z: 3 }, car)).toBeCloseTo(2);
    expect(distanceToCar({ x: 19, y: 0, z: 0 }, car)).toBeCloseTo(3);
    expect(distanceToCar({ x: 11, y: 0, z: 0.5 }, car)).toBe(0);
  });

  it("does not reach a car on the bridge overhead", () => {
    expect(distanceToCar({ x: 10, y: -6, z: 2 }, car)).toBe(Infinity);
  });
});

describe("what other drivers must stop for", () => {
  const vehicle = (x: number, z: number) =>
    ({
      state: { position: car.position, heading: car.heading },
      spec: { halfExtents: { x, y: 0.5, z } },
    }) as unknown as VehicleHandle;

  it("covers a bus from end to end", () => {
    const discs = carObstacles(vehicle(1.25, 6));
    for (let x = 4; x <= 16; x += 0.5)
      expect(discs.some((disc) => Math.hypot(disc.position.x - x, 0) <= disc.radiusM)).toBe(true);
  });

  it("needs a single spot for a motorbike", () => {
    expect(carObstacles(vehicle(0.32, 1))).toHaveLength(1);
  });
});

describe("parked cars left by the player", () => {
  function fakeVehicle(id: string, position: Vec3, driverId: string | null): VehicleHandle {
    const state = {
      id,
      type: "hatchback" as const,
      position: { ...position },
      heading: 0,
      speedMps: 0,
      integrity: 1,
      velocity: { x: 0, y: 0, z: 0 },
      driverId,
    };
    return {
      id,
      type: "hatchback",
      spec: vehicleSpec("hatchback"),
      get state() {
        return state;
      },
      setGroundLoaded() {},
      setInputs() {},
      step() {},
    } as unknown as VehicleHandle;
  }

  it("keeps a character-claimed parked car when forgetting left cars", () => {
    const scene = new Scene();
    const handles = new Map<string, VehicleHandle>();
    const vehicles = {
      get size() {
        return handles.size;
      },
      values: () => [...handles.values()],
      spawn() {
        throw new Error("not used");
      },
      get: (id: string) => handles.get(id),
      despawn: (id: string) => handles.delete(id),
      step() {},
      dispose() {},
    } as unknown as VehicleSystemHandle;
    const streamer = {
      loaded: new Map(),
      update: async () => {},
      onLoad: () => () => {},
      onUnload: () => () => {},
      dispose() {},
      getHeightAt: () => 0,
    } as unknown as ChunkStreamer;
    const terrain = { getHeightAt: () => 0 } as unknown as TerrainSampler;
    const { clock } = createTrafficFixture("grid", { hour: 12 });
    const traffic = createLisbonTraffic(scene, streamer, terrain, vehicles, clock);
    const claimed = fakeVehicle("claimed", { x: 0, y: 0, z: 0 }, "rui");
    const unclaimed = fakeVehicle("unclaimed", { x: 0, y: 0, z: 0 }, null);
    handles.set("claimed", claimed);
    handles.set("unclaimed", unclaimed);
    const claimedVisual = createVehicleVisual("hatchback");
    const unclaimedVisual = createVehicleVisual("hatchback");
    traffic.leave(claimed, claimedVisual);
    traffic.leave(unclaimed, unclaimedVisual);
    traffic.step(0.1, { x: 1000, y: 0, z: 1000 });
    expect(handles.get("claimed")).toBe(claimed);
    expect(handles.get("unclaimed")).toBeUndefined();
    claimedVisual.dispose();
  });
});

describe("police beacons", () => {
  it("sit on the roof wherever the car stands", () => {
    const police = new Group();
    police.position.set(5, 30, 5);
    police.add(new Mesh(new BoxGeometry(1.8, 1.4, 4)));
    const [left, right] = createBeacons(police).children;
    expect(left!.position.y).toBeCloseTo(0.65);
    expect(left!.position.x).toBe(-right!.position.x);
  });
});
