import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { VehicleFixtureName } from "./fixtures";
import { NEUTRAL, createDriveRig, initRapier, stepRig, type DriveRig } from "./test-support";

/**
 * G4 driving feel: deterministic handling checks on the synthetic fixtures.
 * Grip values follow `surfaceGrip`: dry asphalt 1, wet asphalt and dry
 * calçada 0.8, wet calçada 0.55.
 */

let physics: Awaited<ReturnType<typeof initRapier>>;
let rigs: DriveRig[] = [];

beforeAll(async () => {
  physics = await initRapier();
});

afterEach(() => {
  for (const rig of rigs) rig.dispose();
  rigs = [];
});

function rig(fixture: VehicleFixtureName = "flat", grip = 1) {
  const drive = createDriveRig(physics, { fixture });
  drive.vehicle.setGrip(grip);
  // A human at the wheel: steering is eased only for driven cars.
  drive.vehicle.enter("driver");
  rigs.push(drive);
  stepRig(drive, 60);
  return drive;
}

/** Full throttle until `speed`, then hold it. */
function reach(drive: DriveRig, speed: number) {
  for (let n = 0; n < 900 && drive.vehicle.state.speedMps < speed; n++)
    stepRig(drive, 1, { ...NEUTRAL, throttle: 1 });
}

function brakingDistance(grip: number) {
  const drive = rig("flat", grip);
  reach(drive, 20);
  const start = drive.vehicle.state.position.z;
  for (let n = 0; n < 900 && drive.vehicle.state.speedMps > 0.3; n++)
    stepRig(drive, 1, { ...NEUTRAL, brake: 1 });
  return start - drive.vehicle.state.position.z;
}

function cornerYaw(grip: number, handbrake = false, steps = 90) {
  const drive = rig("flat", grip);
  reach(drive, 14);
  const start = drive.vehicle.state.heading;
  let turned = 0;
  let last = start;
  for (let n = 0; n < steps; n++) {
    stepRig(drive, 1, { ...NEUTRAL, throttle: handbrake ? 0 : 0.3, steering: 1, handbrake });
    const h = drive.vehicle.state.heading;
    turned += Math.atan2(Math.sin(h - last), Math.cos(h - last));
    last = h;
  }
  return { turned: Math.abs(turned), drive };
}

describe("braking distance", () => {
  it("stops from 20 m/s in a realistic distance on dry asphalt", () => {
    const dry = brakingDistance(1);
    // 20 m/s at 7–9 m/s² is 22–29 m.
    expect(dry).toBeGreaterThan(20);
    expect(dry).toBeLessThan(32);
  });

  it("takes longer on wet asphalt and much longer on wet calçada", () => {
    const dry = brakingDistance(1);
    const wet = brakingDistance(0.8);
    const wetStone = brakingDistance(0.55);
    expect(wet).toBeGreaterThan(dry * 1.15);
    expect(wetStone).toBeGreaterThan(dry * 1.5);
    expect(wetStone).toBeGreaterThan(wet);
  });
});

describe("grip and cornering", () => {
  it("understeers on wet calçada: less yaw for the same lock and speed", () => {
    const dry = cornerYaw(1).turned;
    const wetStone = cornerYaw(0.55).turned;
    expect(dry).toBeGreaterThan(1.2);
    expect(wetStone).toBeLessThan(dry - 0.5);
  });

  it("swings the tail round with the handbrake (a handbrake turn)", () => {
    const plain = cornerYaw(1, false, 60).turned;
    const { turned, drive } = cornerYaw(1, true, 60);
    expect(turned).toBeGreaterThan(plain * 1.3);
    expect(turned).toBeGreaterThan(Math.PI / 2);
    // It slides rather than rolls over.
    expect(drive.vehicle.pose.up.y).toBeGreaterThan(0.9);
  });

  it("winds a driver's steering on progressively and narrows the lock at speed", () => {
    const slow = rig();
    stepRig(slow, 1, { ...NEUTRAL, steering: 1 });
    const firstStep = Math.abs(slow.vehicle.pose.wheels[0]!.steering);
    stepRig(slow, 30, { ...NEUTRAL, steering: 1 });
    const fullLock = Math.abs(slow.vehicle.pose.wheels[0]!.steering);
    expect(firstStep).toBeLessThan(fullLock * 0.15);
    expect(fullLock).toBeGreaterThan(0.45);

    const fast = rig();
    reach(fast, 26);
    stepRig(fast, 40, { ...NEUTRAL, throttle: 0.6, steering: 1 });
    expect(Math.abs(fast.vehicle.pose.wheels[0]!.steering)).toBeLessThan(fullLock * 0.5);
  });

  it("dips the nose under hard braking (weight transfer)", () => {
    const drive = rig();
    const rest = drive.vehicle.pose.forward.y;
    reach(drive, 20);
    let dip = 0;
    for (let n = 0; n < 40; n++) {
      stepRig(drive, 1, { ...NEUTRAL, brake: 1 });
      dip = Math.min(dip, drive.vehicle.pose.forward.y - rest);
    }
    expect(dip).toBeLessThan(-0.004);
  });
});

describe("hills", () => {
  it("holds on a 10° slope without rolling back, then pulls away cleanly", () => {
    const drive = rig("slope");
    while (drive.vehicle.state.position.z > -60) stepRig(drive, 1, { ...NEUTRAL, throttle: 1 });
    stepRig(drive, 150, { ...NEUTRAL, brake: 1 });
    const stopped = drive.vehicle.state.position.z;
    stepRig(drive, 120); // feet off every pedal for two seconds
    const held = drive.vehicle.state.position.z;
    expect(Math.abs(held - stopped)).toBeLessThan(0.15);
    let rollback = 0;
    for (let n = 0; n < 60; n++) {
      stepRig(drive, 1, { ...NEUTRAL, throttle: 1 });
      rollback = Math.max(rollback, drive.vehicle.state.position.z - held);
    }
    expect(rollback).toBeLessThan(0.05);
    expect(drive.vehicle.state.speedMps).toBeGreaterThan(2.5);
  });
});

describe("impact damage", () => {
  function crash(speed: number) {
    const drive = rig("wall");
    for (let n = 0; n < 1500 && drive.vehicle.impactCount === 0; n++)
      stepRig(drive, 1, { ...NEUTRAL, throttle: drive.vehicle.state.speedMps < speed ? 1 : 0 });
    stepRig(drive, 30);
    return drive.vehicle;
  }

  it("costs more integrity the harder the hit, and dents the side that hit", () => {
    const bump = crash(3);
    const medium = crash(10);
    const hard = crash(18);
    expect(bump.state.integrity).toBeGreaterThan(0.95);
    expect(medium.state.integrity).toBeLessThan(bump.state.integrity - 0.15);
    expect(hard.state.integrity).toBeLessThan(medium.state.integrity - 0.15);
    const dent = hard.dents[0]!;
    expect(dent.z).toBeLessThan(-1.5); // the front of the car
    expect(dent.nz).toBeGreaterThan(0.9); // pushed back into the body
    expect(hard.lastImpact!.speed).toBeGreaterThan(15);
  });

  it("does not count kerbs as impacts", () => {
    const drive = rig("kerb");
    stepRig(drive, 480, { ...NEUTRAL, throttle: 1 });
    expect(drive.vehicle.impactCount).toBe(0);
    expect(drive.vehicle.state.integrity).toBe(1);
  });

  it("wrecks after repeated crashes; a wreck's engine is dead", () => {
    const drive = rig("wall");
    for (let crash = 0; crash < 6 && !drive.vehicle.wrecked; crash++) {
      drive.vehicle.reset({ x: 0, y: 0, z: 0 }, 0);
      stepRig(drive, 30);
      const before = drive.vehicle.impactCount;
      for (let n = 0; n < 900 && drive.vehicle.impactCount === before; n++)
        stepRig(drive, 1, { ...NEUTRAL, throttle: 1 });
    }
    expect(drive.vehicle.wrecked).toBe(true);
    expect(drive.vehicle.state.integrity).toBe(0);
    drive.vehicle.reset({ x: 0, y: 0, z: 0 }, 0);
    stepRig(drive, 120, { ...NEUTRAL, throttle: 1 });
    expect(Math.abs(drive.vehicle.state.speedMps)).toBeLessThan(0.3);
    drive.vehicle.repair();
    expect(drive.vehicle.dents).toHaveLength(0);
    expect(drive.vehicle.wrecked).toBe(false);
  });
});

describe("AI steering", () => {
  it("is applied at once for cars without a human driver", () => {
    const drive = createDriveRig(physics);
    rigs.push(drive);
    stepRig(drive, 1, { ...NEUTRAL, steering: 1 });
    expect(Math.abs(drive.vehicle.pose.wheels[0]!.steering)).toBeGreaterThan(0.45);
  });
});

describe("determinism", () => {
  it("repeats a wet handbrake turn exactly", () => {
    const run = () => {
      const { drive } = cornerYaw(0.55, true, 45);
      const s = drive.vehicle.state;
      return [s.position.x, s.position.z, s.heading, drive.vehicle.slipMps];
    };
    expect(run()).toEqual(run());
  });
});
