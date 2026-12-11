import { describe, expect, it } from "vitest";
import type { EventBus, GameEvents, PlayerInput } from "../contracts";
import { createPlayerController, type PlayerControllerHandle } from "./controller";
import { createAnalyticTerrain, createTerrainPhysics, type AabbObstacle } from "./physics";
import { baixaAlfamaHeight, createBaixaAlfamaFixture } from "./fixtures";

const WALK: PlayerInput = {
  forward: 1,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: false,
  jump: false,
  interact: false,
};

function input(overrides: Partial<PlayerInput> = {}): PlayerInput {
  return { ...WALK, ...overrides };
}

function simulate(
  controller: PlayerControllerHandle,
  controls: PlayerInput,
  seconds: number,
  onFrame?: (index: number) => void,
): void {
  controller.setInputs(controls);
  const dt = 1 / 60;
  const frames = Math.round(seconds / dt);
  for (let frame = 0; frame < frames; frame++) {
    controller.step(dt);
    onFrame?.(frame);
  }
}

function flatPlayer(x = 0, z = 0, heading = 0): PlayerControllerHandle {
  return createPlayerController({
    terrain: createAnalyticTerrain(() => 4),
    position: { x, y: 9, z },
    heading,
  });
}

describe("PlayerController", () => {
  it("spawns grounded on the supplied terrain", () => {
    const player = flatPlayer(3, -2);
    expect(player.state.position).toEqual({ x: 3, y: 4, z: -2 });
    expect(player.state.grounded).toBe(true);
    expect(player.state.mode).toBe("on-foot");
    expect(player.motion.speed).toBe(0);
  });

  it("walks forward along -Z when heading is zero", () => {
    const player = flatPlayer();
    simulate(player, input(), 2);
    expect(player.state.position.z).toBeLessThan(-3.5);
    expect(Math.abs(player.state.position.x)).toBeLessThan(0.01);
    expect(player.state.grounded).toBe(true);
    expect(player.state.position.y).toBeCloseTo(4, 5);
    expect(player.motion.speed).toBeGreaterThan(2.2);
  });

  it("runs faster than walking and reaches the run speed", () => {
    const walker = flatPlayer();
    const runner = flatPlayer();
    simulate(walker, input(), 2);
    simulate(runner, input({ sprint: true }), 2);
    const walkDistance = Math.abs(walker.state.position.z);
    const runDistance = Math.abs(runner.state.position.z);
    expect(runDistance).toBeGreaterThan(walkDistance * 1.8);
    expect(runner.motion.speed).toBeCloseTo(6.2, 1);
  });

  it("turns the character towards camera-relative movement", () => {
    const player = createPlayerController({
      terrain: createAnalyticTerrain(() => 0),
      position: { x: 0, y: 2, z: 0 },
      heading: 0,
      movementYaw: () => -Math.PI / 2,
    });
    simulate(player, input(), 1);
    expect(player.state.position.x).toBeGreaterThan(1.5);
    expect(Math.abs(player.state.position.z)).toBeLessThan(0.1);
    expect(player.state.heading).toBeCloseTo(-Math.PI / 2, 2);
    expect(player.motion.moveYaw).toBeCloseTo(-Math.PI / 2, 6);
  });

  it("jumps, reaches a sensible apex and lands", () => {
    const player = flatPlayer();
    let peak = 4;
    player.setInputs(input({ jump: true }));
    player.step(1 / 60);
    player.step(1 / 60);
    player.setInputs(input({ jump: false }));
    for (let frame = 0; frame < 120; frame++) {
      player.step(1 / 60);
      peak = Math.max(peak, player.state.position.y);
      if (player.state.grounded && frame > 10) break;
    }
    expect(peak).toBeGreaterThan(4.8);
    expect(peak).toBeLessThan(5.3);
    expect(player.state.grounded).toBe(true);
    expect(player.state.position.y).toBeCloseTo(4, 4);
  });

  it("reports a landing event through the motion snapshot", () => {
    const player = flatPlayer();
    player.setInputs(input({ jump: true }));
    player.step(1 / 60);
    player.setInputs(input({ jump: false }));
    let sawLanded = false;
    let highestImpact = 0;
    for (let frame = 0; frame < 120; frame++) {
      player.step(1 / 60);
      if (player.motion.landedThisStep) {
        sawLanded = true;
        highestImpact = Math.max(highestImpact, player.motion.landingSpeed);
      }
    }
    expect(sawLanded).toBe(true);
    expect(highestImpact).toBeGreaterThan(2);
    expect(player.motion.grounded).toBe(true);
  });

  it("does not repeat jumps while the jump button is held", () => {
    const player = flatPlayer();
    simulate(player, input({ jump: true }), 0.3);
    expect(player.state.grounded).toBe(false);
    for (let frame = 0; frame < 120; frame++) player.step(1 / 60);
    expect(player.state.grounded).toBe(true);
    const restingY = player.state.position.y;
    simulate(player, input({ jump: true }), 0.5);
    expect(player.state.grounded).toBe(true);
    expect(player.state.position.y).toBeCloseTo(restingY, 4);
  });

  it("traverses the Alfama slope smoothly without leaving the surface", () => {
    const fixture = createBaixaAlfamaFixture();
    const player = createPlayerController({
      terrain: fixture.terrain,
      position: { x: 18, y: baixaAlfamaHeight(18, 0), z: 0 },
      heading: -Math.PI / 2,
    });
    const startY = player.state.position.y;
    let maxHeightError = 0;
    let airborneFrames = 0;
    simulate(player, input({ sprint: true }), 7, () => {
      const expected = baixaAlfamaHeight(player.state.position.x, player.state.position.z);
      maxHeightError = Math.max(maxHeightError, Math.abs(player.state.position.y - expected));
      if (!player.state.grounded) airborneFrames++;
    });
    expect(player.state.position.x).toBeGreaterThan(50);
    expect(player.state.position.y).toBeGreaterThan(startY + 8);
    expect(maxHeightError).toBeLessThan(0.02);
    expect(airborneFrames).toBeLessThan(10);
    expect(player.motion.slope).toBeLessThan(player.config.maxSlope);
  });

  it("slides back down a slope above the walk limit", () => {
    const terrain = createAnalyticTerrain((x) => 4 + Math.max(0, x) * 1.6);
    const player = createPlayerController({
      terrain,
      position: { x: 2, y: 4 + 2 * 1.6, z: 0 },
      heading: -Math.PI / 2,
    });
    simulate(player, input(), 3);
    expect(player.state.position.x).toBeLessThan(2);
    expect(player.state.position.y).toBeLessThan(4 + 2 * 1.6);
    expect(player.motion.sliding).toBe(false);
  });

  it("steps up a kerb smaller than the step height", () => {
    const terrain = createAnalyticTerrain((x) => (x > 0 ? 0.25 : 0));
    const player = createPlayerController({
      terrain,
      position: { x: -0.8, y: 0, z: 0 },
      heading: -Math.PI / 2,
    });
    simulate(player, input(), 1.5);
    expect(player.state.position.x).toBeGreaterThan(0.3);
    expect(player.state.position.y).toBeCloseTo(0.25, 4);
    expect(player.state.grounded).toBe(true);
  });

  it("mantles a ledge within the climb height", () => {
    const terrain = createAnalyticTerrain((x) => (x >= 0 ? 0.9 : 0));
    const player = createPlayerController({
      terrain,
      position: { x: -0.8, y: 0, z: 0 },
      heading: -Math.PI / 2,
    });
    let sawClimb = false;
    simulate(player, input(), 2.5, () => {
      if (player.motion.climbing) sawClimb = true;
    });
    expect(sawClimb).toBe(true);
    expect(player.state.position.x).toBeGreaterThan(0.2);
    expect(player.state.position.y).toBeCloseTo(0.9, 2);
    expect(player.state.grounded).toBe(true);
  });

  function wallRun(wallHeight: number, jump: boolean, thickness = 0.3) {
    const wall: AabbObstacle = {
      min: { x: 1, y: 0, z: -3 },
      max: { x: 1 + thickness, y: wallHeight, z: 3 },
    };
    const physics = createTerrainPhysics(
      createAnalyticTerrain(() => 0),
      { obstacles: [wall] },
    );
    const player = createPlayerController({
      physics,
      position: { x: 0, y: 0, z: 0 },
      heading: -Math.PI / 2,
    });
    let climbing = false;
    let peak = 0;
    let frame = 0;
    simulate(player, input(), 3, () => {
      frame += 1;
      // Tap jump once the body is against the wall.
      player.setInputs(input({ jump: jump && frame >= 30 && frame < 34 }));
      if (player.motion.climbing) climbing = true;
      peak = Math.max(peak, player.state.position.y);
    });
    return { player, climbing, peak };
  }

  it("vaults a low wall when jumping into it and lands clear on the far side", () => {
    const { player, climbing, peak } = wallRun(1.2, true);
    expect(climbing).toBe(true);
    expect(peak).toBeGreaterThan(1.2);
    expect(player.state.position.x).toBeGreaterThan(1.3 + 0.32);
    expect(player.state.position.y).toBeCloseTo(0, 3);
    expect(player.state.grounded).toBe(true);
  });

  it("does not vault without a jump, or over a wall taller than 1.7 m", () => {
    const walked = wallRun(1.2, false);
    expect(walked.climbing).toBe(false);
    expect(walked.player.state.position.x).toBeLessThan(1);
    const tall = wallRun(2.4, true);
    expect(tall.climbing).toBe(false);
    expect(tall.player.state.position.x).toBeLessThan(1);
  });

  it("blocks a wall taller than the climb height", () => {
    const terrain = createAnalyticTerrain((x) => (x > 0 ? 3 : 0));
    const player = createPlayerController({
      terrain,
      position: { x: -0.8, y: 0, z: 0 },
      heading: -Math.PI / 2,
    });
    simulate(player, input(), 2);
    expect(player.state.position.x).toBeLessThan(0.01);
    expect(player.state.position.y).toBeCloseTo(0, 3);
  });

  it("teleports onto the ground and clears velocity state", () => {
    const player = flatPlayer();
    simulate(player, input({ sprint: true }), 1);
    player.teleport({ x: 10, y: 20, z: 10 }, Math.PI);
    expect(player.state.position).toEqual({ x: 10, y: 4, z: 10 });
    expect(player.state.velocity).toEqual({ x: 0, y: 0, z: 0 });
    expect(player.state.heading).toBeCloseTo(Math.PI, 6);
    expect(player.state.grounded).toBe(true);
  });

  it("clamps a huge frame delta to a tenth of a second", () => {
    const player = flatPlayer();
    player.setInputs(input({ sprint: true }));
    player.step(1);
    expect(Math.abs(player.state.position.z)).toBeLessThan(0.8);
  });

  it("is deterministic for the same inputs and terrain", () => {
    const terrain = createAnalyticTerrain((x, z) => Math.sin(x * 0.3) * 0.2 + Math.cos(z * 0.2));
    const make = () =>
      createPlayerController({
        terrain,
        position: { x: 0, y: 2, z: 0 },
        heading: 0,
        movementYaw: () => 0.4,
      });
    const first = make();
    const second = make();
    for (let frame = 0; frame < 240; frame++) {
      const controls = input({
        forward: frame < 120 ? 1 : -0.4,
        right: frame % 90 < 45 ? 0.6 : -0.2,
        sprint: frame % 120 > 60,
        jump: frame === 80 || frame === 81,
      });
      first.setInputs(controls);
      second.setInputs(controls);
      first.step(1 / 60);
      second.step(1 / 60);
    }
    expect(first.state).toEqual(second.state);
    expect(first.motion.position).toEqual(second.motion.position);
  });

  it("emits player:move when an event bus is supplied", () => {
    const names: string[] = [];
    const bus: EventBus = {
      on: () => () => undefined,
      emit(name, event) {
        void (event as GameEvents[keyof GameEvents]);
        names.push(String(name));
      },
    };
    const player = createPlayerController({
      terrain: createAnalyticTerrain(() => 0),
      position: { x: 0, y: 0, z: 0 },
      events: bus,
    });
    simulate(player, input(), 0.1);
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((name) => name === "player:move")).toBe(true);
  });
});
