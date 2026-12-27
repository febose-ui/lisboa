import { describe, expect, it } from "vitest";
import type { Vec3 } from "../../contracts";
import { createTrafficFixture } from "./fixtures";
import { createTrafficSystem } from "./system";

const DT = 1 / 60;

function watched(visible: (position: Vec3) => boolean, maxVehicles = 10) {
  const fixture = createTrafficFixture("grid", { hour: 18 });
  const system = createTrafficSystem({
    graph: fixture.graph,
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    visible,
    config: { maxVehicles, spawnRadiusM: 165, spawnClearanceM: 34 },
  });
  const seconds = (count: number, focus = { x: 120, z: 120 }, each = () => {}) => {
    for (let i = 0; i < count * 60; i++) {
      fixture.clock.tick(DT);
      system.update(DT, focus);
      each();
    }
  };
  return { system, seconds };
}

describe("traffic the player is watching", () => {
  it("fills the streets on arrival, then only adds cars out of view", () => {
    const { system, seconds } = watched(({ x }) => x > 120);
    seconds(4);
    expect(system.state.activeCount).toBeGreaterThan(5);
    const known = new Set(system.state.vehicles.map(({ id }) => id));
    let added = 0;
    seconds(60, undefined, () => {
      const first = system.state.vehicles.find(({ id }) => !known.has(id));
      if (first) {
        known.add(first.id);
        added++;
        expect(first.position.x).toBeLessThan(122);
      }
      const inside = system.state.vehicles.at(0);
      if (inside && system.state.activeCount === system.state.targetCount) system.remove(inside.id);
    });
    expect(added).toBeGreaterThan(3);
  });

  it("thins the traffic out of view first and leaves the cars on screen", () => {
    const { system, seconds } = watched(({ x }) => x > 120);
    seconds(4);
    const onScreen = system.state.vehicles.filter(({ position }) => position.x > 130);
    expect(onScreen.length).toBeGreaterThan(0);
    system.setDensityMultiplier(0);
    seconds(1);
    const left = new Set(system.state.vehicles.map(({ id }) => id));
    for (const { id } of onScreen) expect(left).toContain(id);
    expect(system.state.vehicles.every(({ position }) => position.x > 110)).toBe(true);
  });

  it("sends a patrol car from round the corner, not from thin air", () => {
    const { system, seconds } = watched(({ x }) => x > 90, 0);
    seconds(4);
    const id = system.dispatchPolice({ x: 120, z: 120 })!;
    const patrol = system.state.vehicles.find((car) => car.id === id)!;
    expect(patrol.position.x).toBeLessThanOrEqual(90);
    const { system: open, seconds: wait } = watched(() => true, 0);
    wait(4);
    const far = open.dispatchPolice({ x: 120, z: 120 });
    const speck = open.state.vehicles.find((car) => car.id === far)!;
    expect(Math.hypot(speck.position.x - 120, speck.position.z - 120)).toBeGreaterThanOrEqual(140);
  });
});
