import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { VehicleFixtureName } from "./fixtures";
import { NEUTRAL, createDriveRig, initRapier, stepRig, type DriveRig } from "./test-support";

/**
 * G4 driving feel: deterministic handling checks on the synthetic fixtures.
 * Synthetic grip multipliers: dry asphalt 1, wet asphalt and dry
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
  const drive = createDriveRig(physics, { fixture, gripAt: () => grip });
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

describe("determinism", () => {
  it("repeats a wet handbrake turn exactly", () => {
    const run = () => {
      const { drive } = cornerYaw(0.55, true, 45);
      const s = drive.vehicle.state;
      return [s.position.x, s.position.z, s.heading, s.speedMps];
    };
    expect(run()).toEqual(run());
  });
});

describe("collision severity", () => {
  it("distinguishes a parking bump from a hard frontal impact", () => {
    function hit(speed: number) {
      const drive = rig("wall");
      // Give each car enough runway to reach the requested speed, then
      // sample just after contact instead of pushing against the wall for 25 s.
      drive.vehicle.reset({ x: 0, y: 0, z: speed <= 3 ? -54 : speed <= 10 ? -38 : 0 }, 0);
      stepRig(drive, 30);
      for (let frame = 0; frame < 500 && drive.vehicle.state.position.z > -58; frame++)
        stepRig(drive, 1, {
          ...NEUTRAL,
          throttle: Number(drive.vehicle.state.speedMps < speed),
        });
      stepRig(drive, 10);
      expect(drive.vehicle.state.position.z).toBeLessThan(-55);
      expect(drive.vehicle.state.position.z).toBeGreaterThan(-60);
      return drive.vehicle.state.integrity;
    }
    const bump = hit(3);
    const urban = hit(10);
    const fast = hit(18);
    expect(bump).toBeGreaterThan(0.95);
    expect(urban).toBeLessThan(bump - 0.15);
    expect(fast).toBeLessThan(urban - 0.15);
  });

  it("keeps the body intact over the kerb fixture", () => {
    const drive = rig("kerb");
    stepRig(drive, 480, { ...NEUTRAL, throttle: 1 });
    expect(drive.vehicle.state.integrity).toBe(1);
  });
});
