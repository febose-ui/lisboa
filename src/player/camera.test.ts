import { describe, expect, it } from "vitest";
import type { PlayerState } from "../contracts";
import {
  ThirdPersonCamera,
  composeCameraProbes,
  createAabbCameraProbe,
  createTerrainCameraProbe,
} from "./camera";
import { createAnalyticTerrain } from "./physics";

function state(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    position: { x: 0, y: 0, z: 0 },
    heading: 0,
    velocity: { x: 0, y: 0, z: 0 },
    grounded: true,
    mode: "on-foot",
    ...overrides,
  };
}

function settle(camera: ThirdPersonCamera, player: PlayerState, seconds = 2): void {
  const frames = Math.round(seconds * 60);
  for (let frame = 0; frame < frames; frame++) camera.update(1 / 60, player);
}

describe("ThirdPersonCamera", () => {
  it("sits behind and above the player by default", () => {
    const camera = new ThirdPersonCamera();
    settle(camera, state());
    expect(camera.camera.position.z).toBeGreaterThan(3);
    expect(camera.camera.position.y).toBeGreaterThan(2);
    expect(camera.yaw).toBe(0);
    expect(camera.distance).toBeCloseTo(4.6, 1);
  });

  it("orbits with look input and clamps pitch", () => {
    const camera = new ThirdPersonCamera();
    settle(camera, state());
    camera.look(0.6, 10);
    expect(camera.yaw).toBeCloseTo(-0.6, 6);
    expect(camera.pitch).toBeLessThanOrEqual(1.15);
    settle(camera, state(), 0.5);
    expect(camera.camera.position.x).toBeLessThan(0);

    camera.look(-2, -10);
    expect(camera.pitch).toBeGreaterThanOrEqual(-0.42);
  });

  it("ignores a non-finite probe hit and non-finite player state", () => {
    const camera = new ThirdPersonCamera({ obstacleProbe: () => Number.NaN });
    settle(camera, state());
    expect(Number.isFinite(camera.distance)).toBe(true);
    expect(Number.isFinite(camera.camera.position.x)).toBe(true);
    camera.update(1 / 60, state({ position: { x: Number.NaN, y: 0, z: 0 } }));
    expect(Number.isFinite(camera.camera.position.x)).toBe(true);
  });

  it("shortens the boom when an obstacle blocks the view", () => {
    const camera = new ThirdPersonCamera({
      obstacleProbe: (_origin, _direction, maxDistance) => (maxDistance > 2 ? 1.2 : undefined),
    });
    settle(camera, state(), 2);
    expect(camera.distance).toBeLessThan(1.4);
    expect(camera.distance).toBeGreaterThanOrEqual(0.85);
  });

  it("keeps the camera in front of a wall on the first obstructed frame", () => {
    let hit: number | undefined;
    const camera = new ThirdPersonCamera({ obstacleProbe: () => hit });
    camera.snap(state());
    hit = 1.5;
    camera.update(1 / 60, state());
    expect(camera.camera.position.z).toBeLessThan(1.5);
    hit = undefined;
    camera.update(1 / 60, state());
    expect(camera.distance).toBeLessThan(2);
    camera.snap(state());
    expect(camera.distance).toBeCloseTo(4.6);
  });

  it("keeps the camera above the terrain", () => {
    const terrain = createAnalyticTerrain(() => 5);
    const camera = new ThirdPersonCamera({ sampler: terrain, pitch: -0.4 });
    settle(camera, state({ position: { x: 0, y: 5, z: 0 } }), 1);
    expect(camera.camera.position.y).toBeGreaterThanOrEqual(5.35);
  });

  it("recentres a small offset behind a moving player", () => {
    const camera = new ThirdPersonCamera({ yaw: 0.9 });
    const moving = state({ velocity: { x: 0, y: 0, z: -3 } });
    settle(camera, moving, 5);
    expect(Math.abs(camera.yaw)).toBeLessThan(0.25);
  });

  it("does not swing behind a strafing or reversing character", () => {
    const camera = new ThirdPersonCamera({ yaw: Math.PI / 2 });
    const strafing = state({ velocity: { x: 3, y: 0, z: 0 } });
    settle(camera, strafing, 3);
    expect(camera.yaw).toBeCloseTo(Math.PI / 2, 6);

    const reversed = new ThirdPersonCamera({ yaw: Math.PI });
    settle(reversed, state({ velocity: { x: 0, y: 0, z: 3 } }), 3);
    expect(reversed.yaw).toBeCloseTo(Math.PI, 6);
  });

  it("does not recentre while standing still", () => {
    const camera = new ThirdPersonCamera({ yaw: Math.PI });
    settle(camera, state(), 3);
    expect(camera.yaw).toBeCloseTo(Math.PI, 6);
  });

  it("probes boxes between the pivot and the camera", () => {
    const probe = createAabbCameraProbe([
      {
        min: { x: -1, y: 0, z: 1 },
        max: { x: 1, y: 3, z: 2 },
      },
    ]);
    const hit = probe({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 0.2, z: 0.98 }, 5);
    expect(hit).toBeDefined();
    expect(hit ?? 99).toBeLessThan(1.5);
    expect(probe({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 5)).toBeUndefined();
  });

  it("uses the nearest of several probes", () => {
    const probe = composeCameraProbes(
      () => 5,
      () => 2,
      () => undefined,
    );
    expect(probe?.({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, 8)).toBe(2);
    expect(composeCameraProbes(undefined, undefined)).toBeUndefined();
  });

  it("terrain probe reports the ground distance along a downward ray", () => {
    const probe = createTerrainCameraProbe(createAnalyticTerrain(() => 0));
    expect(probe({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 }, 10)).toBeCloseTo(3, 1);
  });

  it("snaps immediately after a teleport", () => {
    const camera = new ThirdPersonCamera();
    settle(camera, state());
    camera.snap(state({ position: { x: 20, y: 3, z: -5 } }));
    expect(camera.camera.position.x).toBeGreaterThan(19);
    expect(Math.abs(camera.camera.position.z - -5)).toBeGreaterThan(2);
  });

  it("can snap while paused without resuming simulation", () => {
    const camera = new ThirdPersonCamera();
    settle(camera, state());
    camera.setPaused(true);
    camera.snap(state({ position: { x: 12, y: 2, z: 4 } }));
    expect(camera.camera.position.x).toBeGreaterThan(11);
    expect(camera.isPaused).toBe(true);
  });

  it("freezes while paused", () => {
    const camera = new ThirdPersonCamera();
    settle(camera, state());
    const before = camera.camera.position.clone();
    camera.setPaused(true);
    camera.look(1, 1);
    settle(camera, state({ position: { x: 5, y: 0, z: 5 } }), 0.5);
    expect(camera.yaw).toBe(0);
    expect(camera.camera.position.distanceTo(before)).toBeLessThan(1e-6);
  });

  it("settles behind a car from any angle when the recentre limit is lifted", () => {
    const moving = state({ velocity: { x: 0, y: 0, z: -12 } });
    const walking = new ThirdPersonCamera({ yaw: 2.5 });
    const driving = new ThirdPersonCamera({ yaw: 2.5, recenterLimit: Infinity });
    settle(walking, moving, 6);
    settle(driving, moving, 6);
    expect(walking.yaw).toBeCloseTo(2.5, 6);
    expect(driving.yaw).toBeCloseTo(0, 2);
  });
});
