import * as THREE from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { EventBus } from "../contracts";
import { createVehicleSystem, type VehicleSystemHandle } from "./system";
import { createVehicleFixtureWorld } from "./fixtures";
import {
  NEUTRAL,
  TEST_STEP,
  captureEvents,
  createDriveRig,
  createSilentBus,
  createTestBus,
  initRapier,
  stepRig,
  type CapturedEvents,
  type DriveRig,
} from "./test-support";
import {
  chaseCameraTargets,
  createVehicleVisual,
  syncVehicleVisual,
  type VehicleVisual,
} from "./visual";

let physics: Awaited<ReturnType<typeof initRapier>>;
let systems: VehicleSystemHandle[] = [];
let worlds: ReturnType<typeof createVehicleFixtureWorld>[] = [];
let visuals: VehicleVisual[] = [];
let rigs: DriveRig[] = [];

beforeAll(async () => {
  physics = await initRapier();
});

afterEach(() => {
  for (const system of systems) system.dispose();
  for (const fixture of worlds) fixture.dispose();
  for (const visual of visuals) visual.dispose();
  for (const rig of rigs) rig.dispose();
  systems = [];
  worlds = [];
  visuals = [];
  rigs = [];
});

function build(options: { bus?: EventBus; interval?: number } = {}) {
  const bus = options.bus ?? createTestBus();
  const fixture = createVehicleFixtureWorld(physics, "flat");
  const system = createVehicleSystem({
    world: fixture.world,
    physics,
    events: bus,
    stateEventIntervalSeconds: options.interval ?? 0,
  });
  systems.push(system);
  worlds.push(fixture);
  return { bus, fixture, system };
}

function spawnCar(
  system: VehicleSystemHandle,
  id = "car-1",
  type: "hatchback" | "taxi" | "van" | "motorbike" | "bus" | "police" = "hatchback",
) {
  return system.spawn({ id, type, position: { x: 0, y: 0, z: 0 }, heading: 0 });
}

function visualOf(type: Parameters<typeof createVehicleVisual>[0]): VehicleVisual {
  const visual = createVehicleVisual(type);
  visuals.push(visual);
  return visual;
}

function metrics(visual: VehicleVisual) {
  let meshes = 0;
  let triangles = 0;
  visual.group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes++;
    const geometry = object.geometry;
    const count = geometry.index ? geometry.index.count : geometry.attributes.position!.count;
    triangles += count / 3;
  });
  return { meshes, triangles };
}

function rig(options: Parameters<typeof createDriveRig>[1] = {}): DriveRig {
  const created = createDriveRig(physics, options);
  rigs.push(created);
  return created;
}

function contacts(vehicle: DriveRig["vehicle"]): number {
  return vehicle.pose.wheels.filter((wheel) => wheel.contact).length;
}

describe("VehicleSystem lifecycle and reporting", () => {
  it("spawns a contract-shaped vehicle and reports its type and spawn pose", () => {
    const { system } = build();
    const car = spawnCar(system, "alpha", "taxi");
    expect(system.size).toBe(1);
    expect(system.get("alpha")).toBe(car);
    const state = car.state;
    expect(state.id).toBe("alpha");
    expect(state.type).toBe("taxi");
    expect(state.position.x).toBeCloseTo(0, 6);
    expect(state.position.y).toBeCloseTo(0, 3);
    expect(state.position.z).toBeCloseTo(0, 6);
    expect(state.heading).toBeCloseTo(0, 6);
    expect(state.driverId).toBeNull();
    expect(state.integrity).toBe(1);
    expect(state.speedMps).toBe(0);
    expect(car.spec.wheels).toHaveLength(4);
    expect(car.pose.wheels).toHaveLength(4);
  });

  it("refuses duplicate ids and reports entity:add/entity:remove", () => {
    const bus = createTestBus();
    const events = captureEvents(bus);
    const { system } = build({ bus });
    spawnCar(system, "one");
    expect(() => spawnCar(system, "one")).toThrow(/already exists/);
    expect(events.names.filter((name) => name === "entity:add")).toHaveLength(1);
    expect(system.despawn("one")).toBe(true);
    expect(system.get("one")).toBeUndefined();
    expect(events.names).toContain("entity:remove");
    expect(system.despawn("one")).toBe(false);
  });

  it("keeps the last state readable after despawn", () => {
    const { system } = build();
    const car = spawnCar(system, "gone");
    for (let step = 0; step < 30; step++) {
      car.step(TEST_STEP);
      worlds.at(-1)!.step(TEST_STEP);
    }
    const last = car.state;
    expect(system.despawn("gone")).toBe(true);
    expect(car.disposed).toBe(true);
    expect(car.state.position.x).toBe(last.position.x);
    expect(car.state.position.z).toBe(last.position.z);
    expect(car.pose.wheels).toHaveLength(4);
    expect(() => car.repair()).not.toThrow();
    expect(car.state.integrity).toBe(last.integrity);
  });

  it("enters and exits with an actor, placing the exit point beside the car", () => {
    const bus = createTestBus();
    const events = captureEvents(bus);
    const { system } = build({ bus });
    const car = spawnCar(system);
    expect(car.enter("player")).toBe(true);
    expect(car.state.driverId).toBe("player");
    expect(car.enter("other")).toBe(false);
    expect(events.names).toContain("vehicle:enter");

    const exit = car.exit("player");
    expect(exit).toBeDefined();
    expect(car.state.driverId).toBeNull();
    expect(events.names).toContain("vehicle:exit");
    expect(car.exit("player")).toBeUndefined();
    // Local +X is the car's right; the hatchback exits about 1.84 m out.
    expect(exit!.x).toBeGreaterThan(1.5);
    expect(exit!.x).toBeLessThan(2.2);
    expect(exit!.z).toBeCloseTo(0, 1);
    expect(exit!.y).toBeCloseTo(0, 1);
  });

  it("restores neutral inputs on exit", () => {
    const { system, fixture } = build();
    const car = spawnCar(system);
    car.enter("player");
    car.setInputs({ ...NEUTRAL, throttle: 1 });
    for (let step = 0; step < 60; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    const speedAtExit = car.state.speedMps;
    expect(speedAtExit).toBeGreaterThan(1);
    car.exit("player");
    expect(car.horn).toBe(false);
    for (let step = 0; step < 90; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    // Inputs are neutral, so the car coasts; it must not keep accelerating.
    expect(car.state.speedMps).toBeLessThanOrEqual(speedAtExit + 0.1);
  });

  it("reports braking for the pedal, the handbrake and reverse against the motion", () => {
    const { system, fixture } = build();
    const car = spawnCar(system);
    const drive = (inputs: Partial<typeof NEUTRAL>, steps: number) => {
      car.setInputs({ ...NEUTRAL, ...inputs });
      for (let step = 0; step < steps; step++) {
        car.step(TEST_STEP);
        fixture.step(TEST_STEP);
      }
      return car.braking;
    };
    expect(drive({ throttle: 1 }, 90)).toBe(false);
    expect(car.state.speedMps).toBeGreaterThan(1);
    expect(drive({ throttle: -1 }, 1)).toBe(true);
    expect(drive({}, 1)).toBe(false);
    expect(drive({ brake: 1 }, 1)).toBe(true);
    expect(drive({ handbrake: true }, 1)).toBe(true);
    // Once stopped, the same key reverses the car with the brakes released.
    expect(drive({ throttle: -1 }, 240)).toBe(false);
    expect(car.state.speedMps).toBeLessThan(-0.4);
  });

  it("keeps the motorbike upright and leans it into the turn", () => {
    const { system, fixture } = build();
    const bike = spawnCar(system, "bike", "motorbike");
    const side = () => {
      const { x, y, z, w } = bike.pose.rotation;
      return 2 * (x * y + w * z);
    };
    const drive = (inputs: Partial<typeof NEUTRAL>, steps: number) => {
      bike.setInputs({ ...NEUTRAL, ...inputs });
      for (let step = 0; step < steps; step++) {
        bike.step(TEST_STEP);
        fixture.step(TEST_STEP);
      }
    };
    drive({ brake: 1 }, 300);
    expect(Math.abs(side())).toBeLessThan(0.05);
    drive({ throttle: 0.6 }, 150);
    expect(bike.state.speedMps).toBeGreaterThan(3);
    const heading = bike.state.heading;
    drive({ throttle: 0.2, steering: -0.5 }, 45);
    // Steering left raises the heading and drops the bike's left side.
    expect(bike.state.heading).toBeGreaterThan(heading);
    expect(side()).toBeGreaterThan(0.03);
    expect(Math.abs(side())).toBeLessThan(0.6);
    drive({ brake: 1 }, 300);
    expect(Math.abs(side())).toBeLessThan(0.05);
  });

  it("reports horn as an edge and keeps the latest level", () => {
    const horns: string[] = [];
    const bus = createTestBus();
    const fixture = createVehicleFixtureWorld(physics, "flat");
    worlds.push(fixture);
    const system = createVehicleSystem({
      world: fixture.world,
      physics,
      events: bus,
      stateEventIntervalSeconds: 0,
      onHorn: (vehicle) => horns.push(vehicle.id),
    });
    systems.push(system);
    const car = spawnCar(system);
    car.setInputs({ ...NEUTRAL, horn: true });
    car.setInputs({ ...NEUTRAL, horn: true });
    car.setInputs({ ...NEUTRAL, horn: false });
    car.setInputs({ ...NEUTRAL, horn: true });
    expect(horns).toEqual(["car-1", "car-1"]);
    expect(car.horn).toBe(true);
  });

  it("reports integrity, damage and repair through the state event", () => {
    const bus = createTestBus();
    const events: CapturedEvents = captureEvents(bus);
    const { system } = build({ bus });
    const car = spawnCar(system);
    expect(car.damage(0.4)).toBeCloseTo(0.6, 6);
    expect(car.state.integrity).toBeCloseTo(0.6, 6);
    expect(car.damage(10)).toBe(0);
    expect(car.state.integrity).toBe(0);
    car.repair();
    expect(car.state.integrity).toBe(1);
    expect(events.states.at(-1)?.integrity).toBe(1);
  });

  it("steps every vehicle once and leaves an undriven neighbour parked", () => {
    const { system, fixture } = build();
    const driven = system.spawn({
      id: "driven",
      type: "hatchback",
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
    });
    const parked = system.spawn({
      id: "parked",
      type: "hatchback",
      position: { x: 6, y: 0, z: 0 },
      heading: 0,
    });
    driven.setInputs({ ...NEUTRAL, throttle: 1 });
    for (let step = 0; step < 120; step++) {
      system.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    expect(driven.state.position.z).toBeLessThan(-3);
    expect(Math.abs(parked.state.position.z)).toBeLessThan(0.2);
    expect(Math.abs(parked.state.position.x - 6)).toBeLessThan(0.2);
  });

  it("throttles state events but not enter/exit events", () => {
    const bus = createTestBus();
    const events = captureEvents(bus);
    const { system, fixture } = build({ bus, interval: 0.1 });
    const car = spawnCar(system);
    const baseline = events.states.length;
    for (let step = 0; step < 7; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    expect(events.states.length - baseline).toBe(1);
    car.enter("player");
    expect(events.states.at(-1)?.driverId).toBe("player");
    for (let step = 0; step < 7; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    // One throttled tick, the immediate enter report, then one more tick.
    expect(events.states.length - baseline).toBe(3);
  });

  it("exposes a pose that matches state and gives every wheel a suspension length", () => {
    const { system, fixture } = build();
    const car = spawnCar(system);
    for (let step = 0; step < 90; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    const pose = car.pose;
    expect(pose.position.y).toBeGreaterThan(0.5);
    expect(pose.groundPosition.y).toBeCloseTo(car.state.position.y, 6);
    expect(pose.forward.z).toBeLessThan(-0.99);
    expect(pose.up.y).toBeGreaterThan(0.99);
    expect(pose.wheels.every((wheel) => wheel.contact)).toBe(true);
    expect(pose.wheels.every((wheel) => wheel.contactPoint !== null)).toBe(true);
    expect(pose.wheels.every((wheel) => wheel.suspensionLength > 0)).toBe(true);
  });

  it("resets to a new ground point and clears velocity", () => {
    const { system, fixture } = build();
    const car = spawnCar(system);
    car.setInputs({ ...NEUTRAL, throttle: 1 });
    for (let step = 0; step < 90; step++) {
      car.step(TEST_STEP);
      fixture.step(TEST_STEP);
    }
    car.reset({ x: 20, y: 0, z: -30 }, Math.PI / 2);
    expect(car.state.position.x).toBeCloseTo(20, 3);
    expect(car.state.position.z).toBeCloseTo(-30, 3);
    expect(car.state.heading).toBeCloseTo(Math.PI / 2, 3);
    expect(car.state.speedMps).toBeCloseTo(0, 3);
  });

  it("disposes idempotently and refuses further spawns", () => {
    const bus = createTestBus();
    const events = captureEvents(bus);
    const { system } = build({ bus });
    spawnCar(system, "a");
    spawnCar(system, "b");
    system.dispose();
    system.dispose();
    expect(system.size).toBe(0);
    expect(events.names.filter((name) => name === "entity:remove")).toHaveLength(2);
    expect(() => spawnCar(system, "c")).toThrow(/disposed/);
  });

  it("supports every vehicle type with sensible mass and wheel counts", () => {
    const { system } = build();
    const types = ["hatchback", "taxi", "van", "motorbike", "bus", "police"] as const;
    for (const [index, type] of types.entries()) {
      const car = system.spawn({
        id: `type-${type}`,
        type,
        position: { x: index * 8, y: 0, z: 0 },
        heading: 0,
      });
      expect(car.spec.mass).toBeGreaterThan(0);
      expect(car.spec.wheels.length).toBeGreaterThanOrEqual(2);
      expect(car.pose.wheels).toHaveLength(car.spec.wheels.length);
    }
    expect(system.size).toBe(types.length);
  });
});

describe("original vehicle visuals", () => {
  it("builds an original low-poly hatchback", () => {
    const visual = visualOf("hatchback");
    const { meshes, triangles } = metrics(visual);
    expect(visual.wheels).toHaveLength(4);
    expect(visual.group.name).toBe("vehicle-hatchback");
    expect(meshes).toBeGreaterThan(15);
    expect(meshes).toBeLessThan(40);
    expect(triangles).toBeGreaterThan(400);
    expect(triangles).toBeLessThan(5000);
  });

  it("builds every contract type with the right wheel count", () => {
    for (const type of ["hatchback", "taxi", "van", "motorbike", "bus", "police"] as const) {
      const visual = visualOf(type);
      expect(visual.group.name).toBe(`vehicle-${type}`);
      expect(visual.wheels.length).toBeGreaterThanOrEqual(2);
      expect(metrics(visual).triangles).toBeGreaterThan(100);
    }
  });

  it("applies a physics pose to the chassis and wheel pivots", () => {
    const rig = createDriveRig(physics);
    rigs.push(rig);
    stepRig(rig, 90);
    const visual = visualOf("hatchback");
    syncVehicleVisual(visual, rig.vehicle.pose);
    expect(visual.group.position.x).toBeCloseTo(rig.vehicle.pose.position.x, 6);
    expect(visual.group.position.y).toBeCloseTo(rig.vehicle.pose.position.y, 6);
    expect(visual.group.quaternion.w).toBeCloseTo(rig.vehicle.pose.rotation.w, 6);
    for (let index = 0; index < visual.wheels.length; index++) {
      const wheel = visual.wheels[index]!;
      const pose = rig.vehicle.pose.wheels[index]!;
      expect(wheel.pivot.position.x).toBeCloseTo(pose.spec.x, 6);
      expect(wheel.pivot.position.z).toBeCloseTo(pose.spec.z, 6);
      expect(wheel.pivot.position.y).toBeCloseTo(pose.spec.y - pose.suspensionLength, 6);
      expect(Number.isFinite(wheel.spin.rotation.x)).toBe(true);
    }
  });

  it("places a chase camera behind the car and looks ahead", () => {
    const rig = createDriveRig(physics);
    rigs.push(rig);
    stepRig(rig, 60);
    const pose = rig.vehicle.pose;
    const camera = chaseCameraTargets(pose);
    const behind = {
      x: camera.position.x - pose.groundPosition.x,
      y: camera.position.y - pose.groundPosition.y,
      z: camera.position.z - pose.groundPosition.z,
    };
    const forward = pose.forward;
    expect(behind.x * forward.x + behind.z * forward.z).toBeLessThan(0);
    expect(behind.y).toBeGreaterThan(2);
    expect(camera.target.y).toBeGreaterThan(pose.groundPosition.y);
    expect(camera.target.z).toBeLessThan(pose.groundPosition.z + 0.01);
  });

  it("disposes geometries and materials without throwing", () => {
    const visual = createVehicleVisual("hatchback");
    visual.dispose();
    visual.dispose();
    expect(visual.group.children.length).toBeGreaterThan(0);
  });

  it("shares one physics world with the system", () => {
    const fixture = createVehicleFixtureWorld(physics, "flat");
    const system = createVehicleSystem({
      world: fixture.world,
      physics,
      events: createSilentBus(),
    });
    const car = system.spawn({
      id: "vis",
      type: "hatchback",
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
    });
    car.setInputs({ ...NEUTRAL, throttle: 1 });
    for (let step = 0; step < 30; step++) {
      car.step(1 / 60);
      fixture.step(1 / 60);
    }
    const visual = visualOf("hatchback");
    syncVehicleVisual(visual, car.pose);
    expect(visual.group.position.z).toBeLessThan(0);
    system.dispose();
    fixture.dispose();
  });
});

describe("hatchback drive fixture", () => {
  it("records a pure vertical drop as an impact without a horizontal dent", () => {
    const { system } = build();
    const car = spawnCar(system, "drop");
    const probe = car as unknown as {
      previousVelocity: { x: number; y: number; z: number };
      hasPreviousVelocity: boolean;
      detectImpact(
        velocity: { x: number; y: number; z: number },
        rotation: typeof car.pose.rotation,
        dt: number,
      ): void;
    };
    probe.previousVelocity = { x: 0, y: -12, z: 0 };
    probe.hasPreviousVelocity = true;
    probe.detectImpact({ x: 0, y: 0, z: 0 }, car.pose.rotation, TEST_STEP);
    expect(car.impactCount).toBe(1);
    expect(car.dents).toHaveLength(0);
  });

  it("settles on its suspension without sinking or drifting", () => {
    const car = rig().vehicle;
    stepRig(rigs[0]!, 90);
    const state = car.state;
    expect(state.position.y).toBeCloseTo(0, 1);
    expect(Math.abs(state.position.x)).toBeLessThan(0.05);
    expect(Math.abs(state.position.z)).toBeLessThan(0.05);
    expect(Math.abs(state.speedMps)).toBeLessThan(0.05);
    expect(car.pose.up.y).toBeGreaterThan(0.99);
    expect(contacts(car)).toBe(4);
  });

  it("accelerates forward along -Z with four wheels on the ground", () => {
    const drive = rig();
    stepRig(drive, 60);
    stepRig(drive, 180, { ...NEUTRAL, throttle: 1 });
    const state = drive.vehicle.state;
    expect(state.speedMps).toBeGreaterThan(8);
    expect(state.position.z).toBeLessThan(-12);
    expect(state.position.x).toBeCloseTo(0, 1);
    expect(state.velocity.z).toBeLessThan(0);
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.98);
    expect(contacts(drive.vehicle)).toBe(4);
    expect(Number.isFinite(state.speedMps)).toBe(true);
  });

  it("brakes to a stop and stays stopped", () => {
    const drive = rig();
    stepRig(drive, 60);
    stepRig(drive, 180, { ...NEUTRAL, throttle: 1 });
    const movingSpeed = drive.vehicle.state.speedMps;
    expect(movingSpeed).toBeGreaterThan(8);
    stepRig(drive, 180, { ...NEUTRAL, brake: 1 });
    expect(Math.abs(drive.vehicle.state.speedMps)).toBeLessThan(0.6);
    const stoppedAt = drive.vehicle.state.position.z;
    stepRig(drive, 60);
    expect(Math.abs(drive.vehicle.state.position.z - stoppedAt)).toBeLessThan(0.5);
  });

  it("slows with the rear-only handbrake", () => {
    const drive = rig();
    stepRig(drive, 60);
    stepRig(drive, 180, { ...NEUTRAL, throttle: 1 });
    const movingSpeed = drive.vehicle.state.speedMps;
    expect(movingSpeed).toBeGreaterThan(8);
    stepRig(drive, 120, { ...NEUTRAL, handbrake: true });
    expect(drive.vehicle.state.speedMps).toBeLessThan(movingSpeed - 2);
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.8);
  });

  it("reverses only once forward motion has stopped", () => {
    const drive = rig();
    stepRig(drive, 60);
    const startZ = drive.vehicle.state.position.z;
    stepRig(drive, 150, { ...NEUTRAL, throttle: -1 });
    const state = drive.vehicle.state;
    expect(state.speedMps).toBeLessThan(-1.5);
    expect(state.position.z).toBeGreaterThan(startZ + 1);
    expect(state.velocity.z).toBeGreaterThan(0);
  });

  it("steers right for positive steering and left for negative steering", () => {
    const right = rig();
    stepRig(right, 60);
    stepRig(right, 60, { ...NEUTRAL, throttle: 1 });
    stepRig(right, 120, { ...NEUTRAL, throttle: 0.55, steering: 1 });
    expect(right.vehicle.state.heading).toBeLessThan(-0.2);
    expect(right.vehicle.state.position.x).toBeGreaterThan(0.5);

    const left = rig();
    stepRig(left, 60);
    stepRig(left, 60, { ...NEUTRAL, throttle: 1 });
    stepRig(left, 120, { ...NEUTRAL, throttle: 0.55, steering: -1 });
    expect(left.vehicle.state.heading).toBeGreaterThan(0.2);
    expect(left.vehicle.state.position.x).toBeLessThan(-0.5);
  });

  it("climbs the 10° slope without losing contact", () => {
    const drive = rig({ fixture: "slope" });
    stepRig(drive, 60);
    let minimumContacts = 4;
    for (let step = 0; step < 360; step += 10) {
      stepRig(drive, 10, { ...NEUTRAL, throttle: 1 });
      minimumContacts = Math.min(minimumContacts, contacts(drive.vehicle));
    }
    const state = drive.vehicle.state;
    expect(state.position.z).toBeLessThan(-40);
    expect(state.position.y).toBeGreaterThan(2);
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.95);
    expect(minimumContacts).toBeGreaterThanOrEqual(2);
  });

  it("climbs the 0.12 m and 0.18 m kerbs without flipping", () => {
    const drive = rig({ fixture: "kerb" });
    stepRig(drive, 60);
    let peakChassis = 0;
    let minimumUp = 1;
    let groundedSteps = 0;
    for (let step = 0; step < 480; step += 10) {
      stepRig(drive, 10, { ...NEUTRAL, throttle: 1 });
      peakChassis = Math.max(peakChassis, drive.vehicle.pose.position.y);
      minimumUp = Math.min(minimumUp, drive.vehicle.pose.up.y);
      if (contacts(drive.vehicle) >= 2) groundedSteps++;
    }
    const state = drive.vehicle.state;
    expect(state.position.z).toBeLessThan(-30);
    // A 0.12-0.18 m kerb compresses the suspension far more than it lifts the
    // chassis; what matters is a measurable rise and no loss of stability.
    expect(peakChassis).toBeGreaterThan(0.57);
    expect(minimumUp).toBeGreaterThan(0.9);
    expect(groundedSteps / 48).toBeGreaterThan(0.85);
    expect(Number.isFinite(state.position.y)).toBe(true);
  });

  it("holds a 5° cambered lane without rolling over", () => {
    const drive = rig({ fixture: "camber" });
    stepRig(drive, 120);
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.95);
    expect(Math.abs(drive.vehicle.state.position.x)).toBeLessThan(2.5);
    stepRig(drive, 180, { ...NEUTRAL, throttle: 0.8 });
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.9);
    expect(drive.vehicle.state.position.z).toBeLessThan(-8);
  });

  it("is deterministic for an identical input sequence", () => {
    const run = () => {
      const drive = rig();
      stepRig(drive, 60);
      stepRig(drive, 120, { ...NEUTRAL, throttle: 1 });
      stepRig(drive, 90, { ...NEUTRAL, throttle: 0.7, steering: 0.6 });
      const result = {
        x: drive.vehicle.state.position.x,
        y: drive.vehicle.state.position.y,
        z: drive.vehicle.state.position.z,
        heading: drive.vehicle.state.heading,
        speed: drive.vehicle.state.speedMps,
      };
      drive.dispose();
      rigs = rigs.filter((item) => item !== drive);
      return result;
    };
    const first = run();
    const second = run();
    expect(Math.abs(first.x - second.x)).toBeLessThan(1e-9);
    expect(Math.abs(first.y - second.y)).toBeLessThan(1e-9);
    expect(Math.abs(first.z - second.z)).toBeLessThan(1e-9);
    expect(Math.abs(first.heading - second.heading)).toBeLessThan(1e-9);
    expect(Math.abs(first.speed - second.speed)).toBeLessThan(1e-9);
  });

  it("uses the fixed step for controller and world integration", () => {
    const drive = rig();
    stepRig(drive, 60);
    stepRig(drive, 30, { ...NEUTRAL, throttle: 1 });
    expect(TEST_STEP).toBeCloseTo(1 / 60, 12);
    expect(drive.fixture.world.timestep).toBeCloseTo(TEST_STEP, 6);
  });
});

describe("fixture costs", () => {
  it("reports deterministic hatchback render and simulation costs", () => {
    const visual = createVehicleVisual("hatchback");
    let meshes = 0;
    let triangles = 0;
    visual.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      meshes++;
      const geometry = object.geometry;
      triangles +=
        (geometry.index ? geometry.index.count : geometry.attributes.position!.count) / 3;
    });
    visual.dispose();
    expect(meshes).toBeGreaterThan(15);
    expect(triangles).toBeGreaterThan(400);
    expect(triangles).toBeLessThan(5000);

    const drive = rig();
    stepRig(drive, 60);
    const start = performance.now();
    stepRig(drive, 600, { ...NEUTRAL, throttle: 0.8 });
    const elapsed = performance.now() - start;
    const perStep = elapsed / 600;
    const state = drive.vehicle.state;
    expect(Number.isFinite(state.position.x)).toBe(true);
    expect(Number.isFinite(state.position.y)).toBe(true);
    expect(Number.isFinite(state.position.z)).toBe(true);
    expect(perStep).toBeLessThan(5);
    console.log(
      `[W09 cost] hatchback visual: ${meshes} meshes, ${triangles} triangles; ` +
        `controller+world: ${perStep.toFixed(3)} ms/step over 600 steps (${elapsed.toFixed(1)} ms total)`,
    );
  });
});

it("exposes both hatchback tail lamps outside the paint and rear fascia", () => {
  const car = createVehicleVisual("hatchback");
  try {
    car.group.updateMatrixWorld(true);
    for (const side of [-1, 1]) {
      const ray = new THREE.Raycaster(
        new THREE.Vector3(side * 0.54, 0.085, 4),
        new THREE.Vector3(0, 0, -1),
      );
      const hit = ray.intersectObject(car.group, true)[0]?.object as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.MeshStandardMaterial
      >;
      expect(hit?.material.emissive.getHex()).toBe(0xff0600);
    }
  } finally {
    car.dispose();
  }
});

it("holds an unloaded parked vehicle in place and resumes it on return", () => {
  const drive = rig();
  stepRig(drive, 90);
  const position = drive.vehicle.state.position;
  drive.vehicle.setGroundLoaded(false);
  stepRig(drive, 120, { ...NEUTRAL, throttle: 1 });
  expect(drive.vehicle.state.position).toEqual(position);
  expect(drive.vehicle.enter("player")).toBe(false);
  drive.vehicle.setGroundLoaded(true);
  expect(drive.vehicle.enter("player")).toBe(true);
  drive.vehicle.setGroundLoaded(false);
  stepRig(drive, 90, { ...NEUTRAL, throttle: 1 });
  expect(drive.vehicle.state.speedMps).toBeGreaterThan(1);
});
