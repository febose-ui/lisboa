import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { createDriveRig, initRapier, type DriveRig } from "../vehicles/test-support";
import { createVehicleVisual, syncVehicleVisual, type VehicleVisual } from "../vehicles/visual";
import { WEAPONS } from "../weapons/state";
import type { GameRuntime } from "./runtime";
import { createVehicleGunfire, needsRepair } from "./vehicle-gunfire";

let physics: Awaited<ReturnType<typeof initRapier>>;
let rig: DriveRig;
let owned: VehicleVisual;
let traffic: VehicleVisual;

beforeAll(async () => {
  physics = await initRapier();
});
afterEach(() => {
  owned.dispose();
  traffic.dispose();
  rig.dispose();
});

function setup() {
  const spawn = { type: "hatchback" as const, heading: 0, position: { x: 0, y: 0, z: 0 } };
  rig = createDriveRig(physics, { spawn: { ...spawn, id: "mine" } });
  const other = rig.system.spawn({ ...spawn, id: "other", position: { ...spawn.position, z: -8 } });
  owned = createVehicleVisual("hatchback", { privateCompact: true });
  traffic = createVehicleVisual("hatchback", { appearanceId: "a" });
  syncVehicleVisual(owned, rig.vehicle.pose);
  syncVehicleVisual(traffic, other.pose);
  const cue = vi.fn();
  const alarm = vi.fn();
  const cars = createVehicleGunfire({
    play: { motor: rig.vehicle },
    motorPool: rig.system,
    owned: new Map([["mine", { visual: owned, handle: rig.vehicle }]]),
    traffic: { visual: () => traffic, alarm },
    audio: { cue },
    flash: vi.fn(),
    tr: (en: string) => en,
  } as unknown as GameRuntime);
  return { other, cars, cue, alarm };
}

it("respects the obstruction distance and hits the nearest traffic car before the owned one", () => {
  const { other, cars, cue, alarm } = setup();
  const from = { x: 0, y: 0.58, z: -13 };
  const ahead = { x: 0, y: 0, z: 1 };
  expect(cars.find(from, ahead, 2)).toBeUndefined();
  expect(cars.distance(from, ahead, 2)).toBeUndefined();
  const target = cars.find(from, ahead, 20)!;
  expect(target.vehicle).toBe(other);
  expect(target.strike.part).toBe("engine");
  expect(cars.hit(target, WEAPONS.nortada)).toBe("sparks");
  expect(cue).toHaveBeenCalledWith("bullet-metal", 1, target.strike.point);
  expect(alarm).toHaveBeenCalledWith("other");
  for (let shot = 1; shot < 12; shot++) cars.hit(cars.find(from, ahead, 20)!, WEAPONS.nortada);
  expect(cars.stats).toMatchObject({ engines: 12, disabled: 1 });
  expect(other.state.integrity).toBe(0);
  expect(other.enter("player")).toBe(false);
  expect(rig.vehicle.state.integrity).toBe(1);
  expect(needsRepair(rig.vehicle, owned)).toBe(false);
});

it("offers a repair immediately after a broken window even with almost full integrity", () => {
  const { cars, cue } = setup();
  const target = cars.find({ x: -4, y: 1.06, z: -0.2 }, { x: 1, y: 0, z: 0 }, 6)!;
  expect(cars.hit(target, WEAPONS.brisa)).toBe("shatter");
  expect(cue).toHaveBeenCalledWith("glass-break", 1, target.strike.point);
  expect(rig.vehicle.state.integrity).toBeGreaterThan(0.99);
  expect(needsRepair(rig.vehicle, owned)).toBe(true);
  rig.vehicle.repair();
  owned.updateDamage(rig.vehicle, 1 / 60);
  expect(needsRepair(rig.vehicle, owned)).toBe(false);
});
