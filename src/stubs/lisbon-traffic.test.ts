import { PerspectiveCamera, Scene } from "three";
import { afterEach, expect, it, vi } from "vitest";
import type { ChunkStreamer, RoadEdge, WorldChunk } from "../contracts";
import { createVehicleSystem } from "../vehicles";
import { initRapier } from "../vehicles/test-support";
import { createEventBus, createGameClock } from "./core";
import { bodiesTouch, createLisbonTraffic, createSightline } from "./lisbon-traffic";

afterEach(() => vi.unstubAllGlobals());

it("sees a car in front of the camera unless a wall or the screen edge hides it", () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 2, 0);
  let wall = Infinity;
  const sees = createSightline(camera, (_origin, direction, distance) => {
    expect(Math.hypot(direction.x, direction.y, direction.z)).toBeCloseTo(1);
    return wall < distance ? wall : undefined;
  });
  expect(sees({ x: 0, y: 0, z: -80 })).toBe(true);
  expect(sees({ x: 0, y: 0, z: 80 })).toBe(false);
  expect(sees({ x: 90, y: 0, z: -40 })).toBe(false);
  wall = 30;
  expect(sees({ x: 0, y: 0, z: -80 })).toBe(false);
  expect(sees({ x: 0, y: 0, z: -20 })).toBe(true);
});

it("measures car bodies against each other whichever way they face", () => {
  const car = (x: number, z: number, heading: number, y = 0) => ({
    state: {
      id: "car",
      type: "hatchback" as const,
      position: { x, y, z },
      velocity: { x: 0, y: 0, z: 0 },
      heading,
      speedMps: 0,
      integrity: 1,
      driverId: null,
    },
    spec: { halfExtents: { x: 0.85, y: 0.6, z: 2.1 } },
  });
  const mine = car(0, 0, 0);
  expect(bodiesTouch(mine, car(0, -4.3, 0))).toBe(true);
  expect(bodiesTouch(mine, car(2.3, 0, 0))).toBe(false);
  expect(bodiesTouch(mine, car(2.9, 0, Math.PI / 2))).toBe(true);
  expect(bodiesTouch(mine, car(0, -4.3, Math.PI / 2))).toBe(false);
  expect(bodiesTouch(mine, car(2.2, -3.2, -Math.PI / 4))).toBe(true);
  expect(bodiesTouch(mine, car(2.2, -3.2, Math.PI / 4))).toBe(false);
  expect(bodiesTouch(mine, car(0, -4.3, 0, 6))).toBe(false);
});

it("blames the player for driving into a traffic car, once, and not for being hit", async () => {
  vi.stubGlobal("window", { addEventListener() {}, performance });
  const physics = await initRapier();
  const world = new physics.World({ x: 0, y: -9.81, z: 0 });
  world.createCollider(physics.ColliderDesc.cuboid(400, 1, 400).setTranslation(0, -1, 0));
  world.step();
  const street: RoadEdge = {
    id: "way/1#0",
    from: "a",
    to: "b",
    points: [
      { x: 60, y: 0, z: 240 },
      { x: 60, y: 0, z: 10 },
    ],
    lanes: 1,
    class: "residential",
    speedKph: 30,
    oneway: "forward",
    layer: 0,
    bridge: false,
    tunnel: false,
  };
  const chunk = {
    id: "0,0",
    bounds: { minX: 0, maxX: 250, minZ: 0, maxZ: 250 },
    roads: [street],
  } as unknown as WorldChunk;
  const streamer = {
    loaded: new Map([[chunk.id, chunk]]),
    onLoad: () => () => {},
    onUnload: () => () => {},
  } as unknown as ChunkStreamer;
  const terrain = { getHeightAt: () => 0, raycastGround: () => undefined };
  const vehicles = createVehicleSystem({ world, physics });
  const clock = createGameClock(createEventBus());
  const traffic = createLisbonTraffic(new Scene(), streamer, terrain, vehicles, clock);
  const mine = vehicles.spawn({
    id: "mine",
    type: "hatchback",
    position: { x: 10, y: 0, z: 10 },
    heading: 0,
  });
  const step = () => {
    mine.step(1 / 60);
    traffic.step(1 / 60, { x: 60, y: 0, z: 100 }, mine);
    world.step();
    clock.tick(1 / 60);
  };
  try {
    mine.enter("player");
    for (let i = 0; i < 600 && !traffic.snapshots.length; i++) step();
    const [target] = traffic.snapshots;
    const { position, heading } = target!;
    const behind = {
      x: position.x + Math.sin(heading) * 7,
      y: position.y,
      z: position.z + Math.cos(heading) * 7,
    };
    mine.reset(behind, heading, 19);
    const rams = [];
    for (let i = 0; i < 60; i++) {
      step();
      const ram = traffic.takeRam();
      if (ram) rams.push(ram.kind);
    }
    expect(rams).toEqual([target!.type === "police" ? "policeRam" : "ram"]);

    for (let i = 0; i < 180; i++) step();
    traffic.takeRam();
    const other = traffic.snapshots[0]!;
    const ahead = {
      x: other.position.x - Math.sin(other.heading) * 6,
      y: 0,
      z: other.position.z - Math.cos(other.heading) * 6,
    };
    mine.reset(ahead, other.heading);
    vehicles.get(other.id)!.reset(other.position, other.heading, 16);
    for (let i = 0; i < 60; i++) step();
    expect(mine.state.integrity).toBeLessThan(1);
    expect(traffic.takeRam()).toBeUndefined();
  } finally {
    vehicles.dispose();
    world.free();
  }
});
