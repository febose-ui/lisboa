import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../contracts";
import type { PursuitState, PursuitTarget } from "../traffic/pursuit";
import { createFootPolice, type FootPoliceOptions } from "./foot";

const DT = 1 / 60;
const at = (x: number, z: number): Vec3 => ({ x, y: 0, z });
const still = (x: number, z: number): PursuitTarget => ({
  position: at(x, z),
  velocity: { x: 0, z: 0 },
  onFoot: true,
});

function car(
  id: string,
  x: number,
  z: number,
  options: Partial<{
    heading: number;
    speedMps: number;
    sees: boolean;
  }> = {},
) {
  return {
    id,
    position: at(x, z),
    heading: options.heading ?? 0,
    speedMps: options.speedMps ?? 0,
    sees: options.sees ?? true,
  };
}

const patrol = (units: PursuitState["units"], sighted = false, arrest = 0): PursuitState => ({
  units,
  sighted,
  arrest,
});

function run(
  foot: ReturnType<typeof createFootPolice>,
  seconds: number,
  state: PursuitState,
  target: PursuitTarget | undefined,
  units = 1,
  onStep?: () => void,
) {
  let last = foot.state;
  for (let elapsed = 0; elapsed < seconds; elapsed += DT) {
    last = foot.update(DT, state, units, target);
    onStep?.();
  }
  return last;
}

function make(options: FootPoliceOptions = {}) {
  return createFootPolice(options);
}

describe("officers on foot", () => {
  it("gets out when a patrol car stops beside the target and arrests on foot", () => {
    const foot = make();
    const target = still(12, 0);
    const stopped = patrol([car("patrol-0", 0, 0, { sees: true })], true);
    expect(foot.update(0.1, stopped, 1, target).officers).toHaveLength(0);
    expect(foot.update(0.3, stopped, 1, target).officers).toHaveLength(2);
    const deployed = foot.state.officers;
    expect(deployed.map((officer) => officer.unitId)).toEqual(["patrol-0", "patrol-0"]);
    expect(deployed.some((officer) => officer.position.x > 1)).toBe(true);
    expect(deployed.some((officer) => officer.position.x < 0)).toBe(true);

    const arrested = run(foot, 8, stopped, target);
    expect(arrested.arrest).toBe(1);
    expect(arrested.sighted).toBe(true);
    expect(arrested.officers.some((officer) => officer.activity === "arresting")).toBe(true);
    for (const officer of arrested.officers)
      expect(Math.hypot(officer.position.x - 12, officer.position.z)).toBeLessThan(3);
    foot.dispose();
  });

  it("keeps officers in the car while the patrol car is moving", () => {
    const foot = make();
    const target = still(24, 0);
    const moving = patrol([car("patrol-0", 0, 0, { speedMps: 12 })], true);
    const state = run(foot, 3, moving, target);
    expect(state.officers).toHaveLength(0);
    expect(state.arrest).toBe(0);
  });

  it("does not deploy for a car that never gets near the target", () => {
    const foot = make();
    const target = still(80, 0);
    const far = patrol([car("patrol-0", 0, 0)], true);
    const state = run(foot, 3, far, target);
    expect(state.officers).toHaveLength(0);
  });

  it("waits at the car when a wall stands between the officer and the target", () => {
    const foot = make({ clearLine: () => false });
    const target = still(12, 0);
    const carState = patrol([car("patrol-0", 0, 0, { sees: false })], false);
    const state = run(foot, 5, carState, target);
    expect(state.officers).toHaveLength(2);
    expect(state.sighted).toBe(false);
    expect(state.arrest).toBe(0);
    for (const officer of state.officers) expect(Math.abs(officer.position.x)).toBeLessThan(2);
  });

  it("cannot pin a target who keeps running at speed", () => {
    const foot = make();
    const runner: PursuitTarget = {
      position: at(1.5, 0),
      velocity: { x: 4, z: 0 },
      onFoot: true,
    };
    const stopped = patrol([car("patrol-0", 0, 0, { sees: true })], true);
    const state = run(foot, 1.5, stopped, runner);
    expect(state.officers).toHaveLength(2);
    expect(state.arrest).toBe(0);
    expect(state.officers.some((officer) => officer.activity === "arresting")).toBe(false);
  });

  it("stands officers down when the chase ends", () => {
    const foot = make();
    const target = still(12, 0);
    const stopped = patrol([car("patrol-0", 0, 0)], true);
    run(foot, 0.5, stopped, target);
    expect(foot.state.officers).toHaveLength(2);
    expect(foot.update(0.1, stopped, 0, undefined).officers).toHaveLength(0);
    expect(foot.state.arrest).toBe(0);
    expect(foot.state.sighted).toBe(false);
  });

  it("deploys at most the officer cap across several cars", () => {
    const foot = make();
    const target = still(0, 0);
    const cars = patrol(
      [
        car("patrol-0", -8, 0),
        car("patrol-1", 8, 0),
        car("patrol-2", 0, -8),
        car("patrol-3", 0, 8),
      ],
      true,
    );
    const state = run(foot, 0.5, cars, target, 4);
    expect(state.officers).toHaveLength(6);
  });

  it("follows the ground height as officers run", () => {
    const foot = make({ groundAt: (x) => 10 + x * 0.1 });
    const target = still(12, 0);
    const stopped = patrol([car("patrol-0", 0, 0)], true);
    const state = run(foot, 2, stopped, target);
    expect(state.officers.length).toBe(2);
    for (const officer of state.officers) {
      expect(officer.position.y).toBeCloseTo(10 + officer.position.x * 0.1);
    }
  });
});
