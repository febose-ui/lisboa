import { describe, expect, it } from "vitest";
import type { Vec3 } from "../contracts";
import { createAnalyticTerrain, createTerrainPhysics } from "./physics";

const move = { radius: 0.32, height: 1.78, stepHeight: 0.38, grounded: true };

describe("terrain physics", () => {
  it("samples heights and upward normals", () => {
    const terrain = createAnalyticTerrain((x) => x * 0.25);
    const physics = createTerrainPhysics(terrain);
    const ground = physics.sampleGround(4, 0);
    expect(ground?.height).toBeCloseTo(1, 6);
    expect(ground?.normal.y).toBeGreaterThan(0.9);
    expect(ground?.normal.x).toBeLessThan(0);
    expect(ground?.normal.z).toBeCloseTo(0, 6);
  });

  it("returns undefined over missing terrain", () => {
    const terrain = createAnalyticTerrain((x) => (Math.abs(x) > 5 ? Number.NaN : 2));
    const physics = createTerrainPhysics(terrain);
    expect(physics.sampleGround(0, 0)?.height).toBe(2);
    expect(physics.sampleGround(20, 0)).toBeUndefined();
  });

  it("allows steps up to the step height and blocks taller rises", () => {
    const low = createTerrainPhysics(createAnalyticTerrain((x) => (x > 0 ? 0.3 : 0)));
    const allowed = low.move({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, move);
    expect(allowed.blocked).toBe(false);
    expect(allowed.position.x).toBe(1);

    const high = createTerrainPhysics(createAnalyticTerrain((x) => (x > 0 ? 1.2 : 0)));
    const blocked = high.move({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, move);
    expect(blocked.blocked).toBe(true);
    expect(blocked.block?.kind).toBe("terrain");
    expect(blocked.block?.height).toBeCloseTo(1.2, 5);
    expect(blocked.position.x).toBe(0);
  });

  it("does not terrain-block while airborne", () => {
    const physics = createTerrainPhysics(createAnalyticTerrain((x) => (x > 0 ? 2 : 0)));
    const result = physics.move(
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 0, z: 0 },
      { ...move, grounded: false },
    );
    expect(result.blocked).toBe(false);
    expect(result.position.x).toBe(1);
  });

  it("blocks and slides around a static box", () => {
    const box = { min: { x: 0.7, y: 0, z: -1 }, max: { x: 3, y: 2, z: 1 } };
    const physics = createTerrainPhysics(
      createAnalyticTerrain(() => 0),
      { obstacles: [box] },
    );
    const headOn = physics.move({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, move);
    expect(headOn.blocked).toBe(true);
    expect(headOn.block?.kind).toBe("obstacle");
    expect(headOn.position.x).toBe(0);

    const diagonal = physics.move({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0.6 }, move);
    expect(diagonal.blocked).toBe(true);
    expect(diagonal.position.x).toBe(0);
    expect(diagonal.position.z).toBeCloseTo(0.6, 5);
  });

  it("steps over a low box", () => {
    const box = { min: { x: 1, y: 0, z: -1 }, max: { x: 2, y: 0.2, z: 1 } };
    const physics = createTerrainPhysics(
      createAnalyticTerrain(() => 0),
      { obstacles: [box] },
    );
    const result = physics.move({ x: 0, y: 0, z: 0 }, { x: 1.5, y: 0, z: 0 }, move);
    expect(result.blocked).toBe(false);
  });

  it("ignores obstacles above the character", () => {
    const box = { min: { x: 1, y: 2.2, z: -1 }, max: { x: 2, y: 3, z: 1 } };
    const physics = createTerrainPhysics(
      createAnalyticTerrain(() => 0),
      { obstacles: [box] },
    );
    const result = physics.move({ x: 0, y: 0, z: 0 }, { x: 1.5, y: 0, z: 0 }, move);
    expect(result.blocked).toBe(false);
  });
});

describe("analytic terrain sampler", () => {
  it("raycasts down onto a flat plane", () => {
    const terrain = createAnalyticTerrain(() => 0);
    const hit = terrain.raycastGround({ x: 2, y: 3, z: -1 }, { x: 0, y: -1, z: 0 }, 10);
    expect(hit?.distance).toBeCloseTo(3, 1);
    expect(hit?.position.y).toBeCloseTo(0, 5);
    expect(hit?.normal.x).toBeCloseTo(0, 6);
    expect(hit?.normal.y).toBeCloseTo(1, 6);
    expect(hit?.normal.z).toBeCloseTo(0, 6);
  });

  it("misses upward and beyond the maximum distance", () => {
    const terrain = createAnalyticTerrain(() => 0);
    expect(terrain.raycastGround({ x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 0 }, 10)).toBeUndefined();
    expect(terrain.raycastGround({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 2)).toBeUndefined();
  });

  it("handles a sloped ray", () => {
    const terrain = createAnalyticTerrain((x) => x * 0.5);
    const origin: Vec3 = { x: 0, y: 4, z: 0 };
    const direction: Vec3 = { x: 1, y: -1, z: 0 };
    const hit = terrain.raycastGround(origin, direction, 20);
    expect(hit).toBeDefined();
    const point = hit?.position ?? { x: 0, y: 0, z: 0 };
    expect(point.y).toBeCloseTo(point.x * 0.5, 1);
  });
});
