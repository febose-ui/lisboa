import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  clamp,
  clamp01,
  dot,
  forwardFromRotation,
  headingFromRotation,
  quaternionFromYaw,
  rightFromRotation,
  rotateVector,
  upFromRotation,
} from "./math";
import {
  VEHICLE_TYPES,
  brakedWheelTotal,
  chassisDensity,
  drivenWheelTotal,
  resolveVehicleSpec,
  vehicleSpec,
  vehicleSpecs,
} from "./specs";

describe("vehicle quaternion helpers", () => {
  it("maps zero yaw to contract forward -Z", () => {
    const rotation = quaternionFromYaw(0);
    const forward = forwardFromRotation(rotation);
    expect(forward.x).toBeCloseTo(0, 12);
    expect(forward.y).toBeCloseTo(0, 12);
    expect(forward.z).toBeCloseTo(-1, 12);
    expect(headingFromRotation(rotation)).toBeCloseTo(0, 12);
  });

  it("turns left for positive heading and right for negative heading", () => {
    const left = forwardFromRotation(quaternionFromYaw(Math.PI / 2));
    expect(left.x).toBeCloseTo(-1, 12);
    expect(left.z).toBeCloseTo(0, 12);
    expect(headingFromRotation(quaternionFromYaw(Math.PI / 2))).toBeCloseTo(Math.PI / 2, 12);

    const right = forwardFromRotation(quaternionFromYaw(-Math.PI / 2));
    expect(right.x).toBeCloseTo(1, 12);
    expect(right.z).toBeCloseTo(0, 12);
    expect(headingFromRotation(quaternionFromYaw(-Math.PI / 2))).toBeCloseTo(-Math.PI / 2, 12);
  });

  it("round-trips yaw values in both directions", () => {
    for (const angle of [-3, -1.2, -0.1, 0, 0.4, 2.2, 3.1]) {
      const rotation = quaternionFromYaw(angle);
      expect(headingFromRotation(rotation)).toBeCloseTo(angle, 9);
    }
  });

  it("recovers the yaw while the car points straight up or down", () => {
    const half = Math.SQRT1_2;
    for (const angle of [-2.4, -0.3, 0, 0.73, 2.2])
      for (const pitch of [half, -half]) {
        const { y, w } = quaternionFromYaw(angle);
        // Yaw times a quarter turn about X.
        const rotation = { x: w * pitch, y: y * half, z: -y * pitch, w: w * half };
        const forward = forwardFromRotation(rotation);
        expect(Math.hypot(forward.x, forward.z)).toBeLessThan(1e-6);
        expect(headingFromRotation(rotation)).toBeCloseTo(angle, 9);
      }
  });

  it("keeps up and right orthogonal to forward", () => {
    const rotation = quaternionFromYaw(0.73);
    const forward = forwardFromRotation(rotation);
    const up = upFromRotation(rotation);
    const right = rightFromRotation(rotation);
    expect(dot(forward, up)).toBeCloseTo(0, 12);
    expect(dot(forward, right)).toBeCloseTo(0, 12);
    expect(dot(up, right)).toBeCloseTo(0, 12);
    expect(up.y).toBeCloseTo(1, 12);
    expect(right.x).toBeCloseTo(Math.cos(0.73), 12);
  });

  it("rotates an arbitrary vector", () => {
    const rotation = quaternionFromYaw(Math.PI / 2);
    const rotated = rotateVector(rotation, { x: 2, y: 3, z: -4 });
    expect(rotated.x).toBeCloseTo(-4, 12);
    expect(rotated.y).toBeCloseTo(3, 12);
    expect(rotated.z).toBeCloseTo(-2, 12);
  });

  it("clamps inputs", () => {
    expect(clamp(3, -1, 1)).toBe(1);
    expect(clamp(-3, -1, 1)).toBe(-1);
    expect(clamp(Number.NaN, -1, 1)).toBeNaN();
    expect(clamp01(2)).toBe(1);
    expect(clamp01(-0.2)).toBe(0);
    expect(clamp01(0.4)).toBe(0.4);
  });
});

describe("original vehicle specifications", () => {
  it("defines all seven contract types", () => {
    expect(VEHICLE_TYPES).toEqual([
      "hatchback",
      "taxi",
      "van",
      "motorbike",
      "tuktuk",
      "bus",
      "police",
    ]);
    for (const type of VEHICLE_TYPES) {
      const spec = vehicleSpec(type);
      expect(spec.type).toBe(type);
      expect(spec.label.length).toBeGreaterThan(0);
      expect(spec.mass).toBeGreaterThan(0);
      expect(spec.halfExtents.x).toBeGreaterThan(0);
      expect(spec.halfExtents.y).toBeGreaterThan(0);
      expect(spec.halfExtents.z).toBeGreaterThan(0);
      expect(spec.rideHeight).toBeGreaterThan(0);
      expect(spec.wheels.length).toBeGreaterThanOrEqual(2);
      expect(spec.maxSpeed).toBeGreaterThan(0);
      expect(drivenWheelTotal(spec)).toBeGreaterThan(0);
      expect(brakedWheelTotal(spec)).toBeGreaterThan(0);
    }
  });

  it("gives the hatchback a plausible mass and density", () => {
    const spec = vehicleSpec("hatchback");
    expect(spec.mass).toBeGreaterThan(900);
    expect(spec.mass).toBeLessThan(1500);
    const volume = spec.halfExtents.x * 2 * spec.halfExtents.y * 2 * spec.halfExtents.z * 2;
    expect(chassisDensity(spec) * volume).toBeCloseTo(spec.mass, 9);
    expect(volume).toBeGreaterThan(3);
    expect(volume).toBeLessThan(6);
  });

  it("drives the hatchback from its front axle and steers only the front", () => {
    const spec = vehicleSpec("hatchback");
    expect(spec.wheels.filter((wheel) => wheel.steer)).toHaveLength(2);
    expect(spec.wheels.filter((wheel) => wheel.drive > 0)).toHaveLength(2);
    for (const wheel of spec.wheels) {
      if (wheel.steer) {
        expect(wheel.z).toBeLessThan(0);
        expect(wheel.drive).toBeGreaterThan(0);
      } else {
        expect(wheel.z).toBeGreaterThan(0);
        expect(wheel.drive).toBe(0);
      }
    }
  });

  it("keeps the wheel track inside the body", () => {
    for (const type of VEHICLE_TYPES) {
      const spec = vehicleSpec(type);
      for (const wheel of spec.wheels) {
        expect(Math.abs(wheel.x)).toBeLessThanOrEqual(spec.halfExtents.x);
        expect(Math.abs(wheel.z)).toBeLessThanOrEqual(spec.halfExtents.z * 0.85);
        expect(wheel.y).toBeLessThan(0);
      }
    }
  });

  it("deep-merges overrides without losing suspension defaults", () => {
    const base = vehicleSpec("hatchback");
    const tuned = resolveVehicleSpec("hatchback", {
      mass: 1000,
      suspension: { stiffness: 40 },
      maxSpeed: 20,
    });
    expect(tuned.type).toBe("hatchback");
    expect(tuned.mass).toBe(1000);
    expect(tuned.maxSpeed).toBe(20);
    expect(tuned.suspension.stiffness).toBe(40);
    expect(tuned.suspension.frictionSlip).toBe(base.suspension.frictionSlip);
    expect(tuned.suspension.maxForce).toBe(base.suspension.maxForce);
    expect(tuned.wheels).toBe(base.wheels);
  });

  it("exposes the same objects through the record and the accessor", () => {
    for (const type of VEHICLE_TYPES) {
      expect(vehicleSpecs[type]).toBe(vehicleSpec(type));
    }
  });
});

const here = dirname(fileURLToPath(import.meta.url));
const libraryFiles = readdirSync(here)
  .filter((name) => name.endsWith(".ts"))
  .filter((name) => !name.endsWith(".test.ts") && name !== "test-support.ts");

describe("physics runtime injection boundary", () => {
  it("never imports a Rapier package from library code", () => {
    for (const name of libraryFiles) {
      const source = readFileSync(join(here, name), "utf8");
      expect(source, `${name} must not import Rapier`).not.toMatch(/from\s+"@dimforge\//);
      expect(source, `${name} must not call RAPIER.init`).not.toMatch(/RAPIER\s*\.\s*init/);
    }
  });

  it("only imports the contracts, local modules, mesh art and three", () => {
    for (const name of libraryFiles) {
      const source = readFileSync(join(here, name), "utf8");
      const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]!);
      for (const specifier of imports) {
        const allowed =
          specifier === "three" ||
          specifier === "../contracts" ||
          // Static mesh data and its decoder, which itself only needs three.
          specifier.startsWith("../art/") ||
          specifier.startsWith("./");
        expect(allowed, `${name} imports ${specifier}`).toBe(true);
      }
    }
  });

  it("exports the injected engine types the integrator needs", () => {
    const index = readFileSync(join(here, "index.ts"), "utf8");
    for (const name of [
      "VehiclePhysicsRuntime",
      "VehicleWorldLike",
      "createVehicleSystem",
      "createVehicleVisual",
      "syncVehicleVisual",
      "createVehicleFixtureWorld",
    ]) {
      expect(index).toContain(name);
    }
  });

  it("does not require a Rapier package to resolve the module types", () => {
    const physics = readFileSync(join(here, "physics.ts"), "utf8");
    expect(physics).not.toMatch(/^import/m);
    expect(physics).toContain("export interface VehiclePhysicsRuntime");
  });
});
