import { PlaneGeometry } from "three";
import { beforeAll, expect, it } from "vitest";
import { createAnalyticTerrain, createPlayerController } from "../player";
import { initRapier } from "../vehicles/test-support";
import { createStreetPhysics } from "./lisbon-motion";

let rapier: typeof import("@dimforge/rapier3d");
beforeAll(async () => {
  rapier = (await initRapier()) as unknown as typeof rapier;
});

it("walks and lands on the deck it started on, without snapping people through an overpass", () => {
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const lower = new PlaneGeometry(12, 72).rotateX(-Math.PI / 2).translate(0, 7, 0);
  const upper = new PlaneGeometry(12, 72).rotateX(-Math.PI / 2).translate(0, 14, 0);
  try {
    const streets = createStreetPhysics(rapier, world);
    streets.addStatic("lower", [{ geometry: lower, kind: "deck" }]);
    streets.addStatic("upper", [{ geometry: upper, kind: "deck" }]);
    world.step();
    const physics = streets.character(createAnalyticTerrain(() => 0));
    expect(physics.sampleGround(0, 0, 0)?.height).toBe(0);
    expect(physics.sampleGround(0, 0, 7.3)?.height).toBeCloseTo(7);
    expect(physics.sampleGround(0, 0, 14.3)?.height).toBeCloseTo(14);
    expect(physics.sampleGround(7, 0, 14.3)?.height).toBe(0);

    const player = createPlayerController({ physics, position: { x: 0, y: 7.3, z: 0 } });
    const inputs = {
      forward: 1,
      right: 0,
      lookX: 0,
      lookY: 0,
      sprint: false,
      jump: false,
      interact: false,
    };
    player.setInputs(inputs);
    for (let frame = 0; frame < 60; frame++) player.step(1 / 60);
    expect(player.state.position.z).toBeLessThan(-1);
    expect(player.state.position.y).toBeCloseTo(7);
    player.setInputs({ ...inputs, jump: true });
    for (let frame = 0; frame < 12; frame++) player.step(1 / 60);
    expect(player.state.position.y).toBeGreaterThan(7.5);
    player.setInputs(inputs);
    for (let frame = 0; frame < 60; frame++) player.step(1 / 60);
    expect(player.state.grounded).toBe(true);
    expect(player.state.position.y).toBeCloseTo(7);

    streets.removeStatic("lower");
    world.step();
    expect(physics.sampleGround(0, 0, 7)?.height).toBe(0);
    expect(physics.sampleGround(0, 0, 14)?.height).toBeCloseTo(14);
  } finally {
    world.free();
    lower.dispose();
    upper.dispose();
  }
});
