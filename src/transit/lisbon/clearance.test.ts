import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createStreetPhysics } from "../../stubs/lisbon-motion";
import { createVehicleFixtureWorld, createVehicleSystem } from "../../vehicles";
import { createSilentBus, initRapier, NEUTRAL } from "../../vehicles/test-support";
import { vehicleSpec } from "../../vehicles/specs";
import { createLisbonTransit, TRAM_28E, type StreetBody } from "./index";
import { createLineService, polylinePath } from "./line-service";
import { TRAM_HALF_LENGTH, TRAM_HALF_WIDTH } from "./models";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));

interface Box {
  x: number;
  z: number;
  heading: number;
  halfLength: number;
  halfWidth: number;
}

/** Smallest separation of two oriented boxes over their four face normals; negative when they overlap. */
function gap(a: Box, b: Box) {
  let widest = -Infinity;
  for (const heading of [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]) {
    const x = -Math.sin(heading);
    const z = -Math.cos(heading);
    const reach = (box: Box) =>
      Math.abs(Math.cos(box.heading - heading)) * box.halfLength +
      Math.abs(Math.sin(box.heading - heading)) * box.halfWidth;
    widest = Math.max(widest, Math.abs((b.x - a.x) * x + (b.z - a.z) * z) - reach(a) - reach(b));
  }
  return widest;
}

const straight = polylinePath([
  { x: 0, z: 0 },
  { x: 0, z: -400 },
]);
const tramBox = (car: { x: number; z: number; heading: number }): Box => ({
  x: car.x,
  z: car.z,
  heading: car.heading,
  halfLength: TRAM_HALF_LENGTH,
  halfWidth: TRAM_HALF_WIDTH,
});
const body = (type: "bus" | "hatchback", x: number, z: number, heading: number): Box => {
  const { halfExtents } = vehicleSpec(type);
  return { x, z, heading, halfLength: halfExtents.z, halfWidth: halfExtents.x };
};

function shuttle() {
  return createLineService({
    path: straight,
    stations: [],
    cars: [{ id: "tram", distance: 20, direction: 1 }],
    cruiseMps: 6.5,
    accelMps2: 0.9,
    decelMps2: 1.5,
    halfLength: TRAM_HALF_LENGTH,
    halfWidth: TRAM_HALF_WIDTH,
    trackHalfWidth: 1.6,
    stopGap: TRAM_HALF_LENGTH + 2.4,
  });
}

describe("what a tram stops for", () => {
  it.each([
    ["a bus standing on the rails", body("bus", 0, -160, 0)],
    ["a bus across the rails", body("bus", 2.5, -160, Math.PI / 2)],
    ["a car whose flank reaches over the rails", body("hatchback", 1.85, -160, 0)],
    ["a car parked askew beside the rails", body("hatchback", 2.3, -160, 0.5)],
  ])("stops short of %s", (_, parked) => {
    const service = shuttle();
    const car = service.cars[0]!;
    let nearest = Infinity;
    for (let step = 0; step < 1200; step++) {
      service.step(0.1, [parked]);
      nearest = Math.min(nearest, gap(tramBox(car), parked));
    }
    expect(nearest).toBeGreaterThan(0.1);
    expect(car.blocked).toBe(true);
    expect(car.bells).toBeGreaterThan(0);
  });

  it("passes a car parked clear of the rails without slowing", () => {
    const service = shuttle();
    const car = service.cars[0]!;
    const parked = body("hatchback", 2.6, -160, 0);
    expect(gap(tramBox({ x: 0, z: -160, heading: 0 }), parked)).toBeGreaterThan(0.2);
    for (let step = 0; step < 300; step++) service.step(0.1, [parked]);
    expect(car.distance).toBeGreaterThan(180);
    expect(car.bells).toBe(0);
  });
});

describe("a car left on the rails", () => {
  let physics: Awaited<ReturnType<typeof initRapier>>;
  beforeAll(async () => {
    physics = await initRapier();
  });

  it.each([
    ["hatchback", 0.1, 0],
    ["hatchback", 0, Math.PI / 2],
    ["hatchback", 1.4, 0.4],
    ["bus", 0, 0],
  ] as const)("is waited for, then pushed clear of a tram: %s", (type, side, turn) => {
    const fixture = createVehicleFixtureWorld(physics, "flat");
    const system = createVehicleSystem({
      world: fixture.world,
      physics,
      events: createSilentBus(),
      stateEventIntervalSeconds: 0,
    });
    const { spawn } = fixture.layout;
    const parked = system.spawn({
      id: "left-here",
      type,
      position: { x: spawn.x + side, y: spawn.y, z: spawn.z },
      heading: turn,
    });
    const streets = createStreetPhysics(
      physics as unknown as Parameters<typeof createStreetPhysics>[0],
      fixture.world as unknown as Parameters<typeof createStreetPhysics>[1],
    );
    const tram = streets.addKinematicBox(TRAM_HALF_WIDTH, 1.6, TRAM_HALF_LENGTH);
    const service = createLineService({
      path: polylinePath([
        { x: spawn.x, z: spawn.z + 26 },
        { x: spawn.x, z: spawn.z - 60 },
      ]),
      stations: [],
      cars: [{ id: "tram", distance: 0, direction: 1 }],
      cruiseMps: 6.5,
      accelMps2: 0.9,
      decelMps2: 1.5,
      halfLength: TRAM_HALF_LENGTH,
      halfWidth: TRAM_HALF_WIDTH,
      trackHalfWidth: 1.6,
      stopGap: TRAM_HALF_LENGTH + 2.4,
    });
    const car = service.cars[0]!;
    try {
      let deepest = Infinity;
      let waited = 0;
      const step = 1 / 60;
      for (let tick = 0; tick < 60 * 60; tick++) {
        const { position, heading } = parked.state;
        const { halfExtents } = parked.spec;
        const box: Box = {
          x: position.x,
          z: position.z,
          heading,
          halfLength: halfExtents.z,
          halfWidth: halfExtents.x,
        };
        service.step(step, [], [box]);
        tram.set({ x: car.x, y: spawn.y, z: car.z }, car.heading);
        parked.setInputs({ ...NEUTRAL, brake: 1 });
        parked.step(step);
        fixture.step(step);
        if (tick > 60) deepest = Math.min(deepest, gap(tramBox(car), box));
        if (car.heldBySoft > 0) waited += step;
      }
      expect(waited).toBeGreaterThan(2.9);
      expect(deepest).toBeGreaterThan(-0.06);
      expect(car.distance).toBeGreaterThan(45);
    } finally {
      system.dispose();
      fixture.dispose();
    }
  });
});

describe("the street around a running service", () => {
  const terrain = { getHeightAt: () => 0, raycastGround: () => undefined };

  /** Boards a 28E, puts something on the rails ahead and rides on for `seconds`. */
  function rideInto(
    bodies: (at: { x: number; z: number; tx: number; tz: number }) => {
      firm?: StreetBody[];
      soft?: StreetBody[];
    },
    seconds: number,
  ) {
    const transit = createLisbonTransit(new THREE.Scene(), terrain);
    const car = transit.lines[0]!.vehicles[0]!.car;
    expect(transit.boardable(car)?.board()).toBeDefined();
    const at = polylinePath(TRAM_28E.points).at(90);
    const { firm = [], soft = [] } = bodies(at);
    const focus = { x: at.x, y: 0, z: at.z };
    for (let step = 0; step < seconds * 20; step++) transit.update(0.05, focus, firm, 0, soft);
    const moved = car.distance;
    transit.dispose();
    return moved;
  }
  const { halfExtents } = vehicleSpec("hatchback");
  const parked = (at: { x: number; z: number; tx: number; tz: number }): StreetBody => ({
    position: { x: at.x, y: 0, z: at.z },
    heading: Math.atan2(-at.tx, -at.tz),
    halfLength: halfExtents.z,
    halfWidth: halfExtents.x,
  });

  it("holds for a car the player is driving", () => {
    const moved = rideInto((at) => ({ firm: [parked(at)] }), 120);
    expect(moved).toBeLessThan(90 - halfExtents.z - TRAM_HALF_LENGTH);
  });

  it("is never stranded by a car the player left on the rails", () => {
    expect(rideInto((at) => ({ soft: [parked(at)] }), 120)).toBeGreaterThan(110);
  });

  it("waits for people crossing before it moves on", () => {
    const person = (at: { x: number; z: number }) => ({
      soft: [{ position: { x: at.x, y: 0, z: at.z } }],
    });
    expect(rideInto(person, 24)).toBeLessThan(90 - TRAM_HALF_LENGTH - 1);
  });

  it("keeps every tram and funicular apart after the service clock is advanced", () => {
    const transit = createLisbonTransit(new THREE.Scene(), terrain);
    const cars = () =>
      transit.lines.flatMap((line) =>
        line.vehicles.map(({ car }) => ({
          id: car.id,
          x: car.x,
          z: car.z,
          heading: car.heading,
          halfLength: line.halfLength,
          halfWidth: line.halfWidth,
        })),
      );
    let nearest = Infinity;
    const calls = transit.lines.flatMap(({ key, service }) =>
      service.stations.map(({ id }) => [key, id] as const),
    );
    for (const [line, stop] of calls) {
      expect(transit.advanceToStop(line, stop), `${line} ${stop}`).toBeDefined();
      const all = cars();
      for (const [i, a] of all.entries())
        for (const b of all.slice(i + 1)) nearest = Math.min(nearest, gap(a, b));
    }
    expect(nearest).toBeGreaterThan(0);
    transit.dispose();
  });
});
