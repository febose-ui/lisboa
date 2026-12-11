import { BoxGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import type { PlayerInput } from "../contracts";
import { createAnalyticTerrain, createPlayerController } from "../player";
import { initRapier } from "../vehicles/test-support";
import { createStreetPhysics } from "./lisbon-motion";

let rapier: Awaited<ReturnType<typeof initRapier>>;
beforeAll(async () => {
  rapier = await initRapier();
});

const walk: PlayerInput = {
  forward: 1,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
};

/** Walks north (−Z) into a 6 m wide wall at z −2 and taps jump against it. */
function vault(wallHeight: number, thickness = 0.3) {
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const street = createStreetPhysics(
    rapier as unknown as typeof import("@dimforge/rapier3d"),
    world as unknown as import("@dimforge/rapier3d").World,
  );
  const wall = new BoxGeometry(6, wallHeight, thickness);
  wall.translate(0, wallHeight / 2, -2 - thickness / 2);
  street.addStatic("wall", [{ geometry: wall, kind: "wall" }]);
  world.step();
  const terrain = createAnalyticTerrain(() => 0);
  const player = createPlayerController({
    physics: street.character(terrain),
    terrain,
    position: { x: 0, y: 0, z: 0 },
    heading: 0,
  });
  let climbed = false;
  let peak = 0;
  for (let frame = 0; frame < 240; frame++) {
    player.setInputs({ ...walk, jump: frame >= 60 && frame < 64 });
    player.step(1 / 60);
    climbed ||= player.motion.climbing;
    peak = Math.max(peak, player.state.position.y);
  }
  world.free();
  return { player, climbed, peak };
}

describe("Rapier street physics vaults", () => {
  it("climbs over a waist-high wall and lands clear beyond it", () => {
    const { player, climbed, peak } = vault(1.1);
    expect(climbed).toBe(true);
    expect(peak).toBeGreaterThan(1.1);
    expect(player.state.position.z).toBeLessThan(-2.3 - 0.32);
    expect(player.state.position.y).toBeCloseTo(0, 2);
  });

  it("will not vault a wall taller than 1.7 m", () => {
    const { player, climbed } = vault(2.6);
    expect(climbed).toBe(false);
    expect(player.state.position.z).toBeGreaterThan(-2);
  });
});
