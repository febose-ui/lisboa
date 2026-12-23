import { describe, expect, it } from "vitest";
import { createConstantTerrainSampler } from "./terrain";

describe("constant terrain sampler", () => {
  it("moves a raycast hit horizontally along the ray", () => {
    const terrain = createConstantTerrainSampler(2);
    const hit = terrain.raycastGround({ x: 0, y: 10, z: 0 }, { x: 0.6, y: -0.8, z: 0.2 }, 50);
    expect(hit).toBeDefined();
    expect(hit!.distance).toBeCloseTo(10, 9);
    expect(hit!.position.x).toBeCloseTo(6, 9);
    expect(hit!.position.y).toBeCloseTo(2, 9);
    expect(hit!.position.z).toBeCloseTo(2, 9);
  });

  it("rejects horizontal, upward, negative and out-of-range rays", () => {
    const terrain = createConstantTerrainSampler(0);
    expect(terrain.raycastGround({ x: 0, y: 5, z: 0 }, { x: 1, y: 0, z: 0 }, 50)).toBeUndefined();
    expect(terrain.raycastGround({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 }, 50)).toBeUndefined();
    expect(terrain.raycastGround({ x: 0, y: 5, z: 0 }, { x: 0, y: -1, z: 0 }, 2)).toBeUndefined();
    expect(terrain.raycastGround({ x: 0, y: -5, z: 0 }, { x: 0, y: -1, z: 0 }, 50)).toBeUndefined();
  });
});
