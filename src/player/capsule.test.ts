import RAPIER from "@dimforge/rapier3d-compat";
import { beforeAll, describe, expect, it } from "vitest";
import { createCapsulePhysics } from "./capsule";
import { createAnalyticTerrain } from "./physics";

const physicsRapier = RAPIER as unknown as Parameters<typeof createCapsulePhysics>[0];
const options = { radius: 0.32, height: 1.78, stepHeight: 0.38, grounded: true };

beforeAll(async () => {
  await RAPIER.init();
});

function makeWallWorld(wallZ = -2, wallHalfWidth = 6) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const wall = world.createCollider(
    RAPIER.ColliderDesc.cuboid(wallHalfWidth, 2, 0.4).setTranslation(0, 2, wallZ),
  );
  world.step();
  const walls = new Set([wall.handle]);
  return { world, isWall: (collider: { handle: number }) => walls.has(collider.handle) };
}

describe("createCapsulePhysics", () => {
  it("samples terrain height and moves freely when clear of obstacles", () => {
    const { world, isWall } = makeWallWorld(-20);
    const sampler = createAnalyticTerrain((x, z) => x * 0.1 + z * 0.05 + 2);
    const physics = createCapsulePhysics(physicsRapier, world as never, sampler, isWall);
    expect(physics.sampleGround(10, 0)?.height).toBeCloseTo(3, 5);
    const result = physics.move({ x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 }, options);
    expect(result.blocked).toBe(false);
    expect(result.position.x).toBeCloseTo(1, 3);
    expect(physics.sampleGround(result.position.x, result.position.z)?.height).toBeCloseTo(2.1, 3);
    world.free();
  });

  it("stops at a wall and slides sideways along it", () => {
    const { world, isWall } = makeWallWorld(-1.5);
    const sampler = createAnalyticTerrain(() => 0);
    const physics = createCapsulePhysics(physicsRapier, world as never, sampler, isWall);
    const result = physics.move({ x: 0, y: 0, z: 0 }, { x: 0.8, y: 0, z: -2 }, options);
    expect(result.blocked).toBe(true);
    expect(result.block?.kind).toBe("obstacle");
    // Wall front face is at z = -1.1; capsule radius 0.32 keeps the centre south of -0.78.
    expect(result.position.z).toBeGreaterThan(-0.8);
    expect(result.position.x).toBeGreaterThan(0.5);
    world.free();
  });

  it("pushes a person gently outward when overlapping a wall", () => {
    const { world, isWall } = makeWallWorld(-1.5);
    const sampler = createAnalyticTerrain(() => 0);
    const physics = createCapsulePhysics(physicsRapier, world as never, sampler, isWall);
    // z = -0.95 overlaps the wall front face (-1.1) with capsule radius 0.32.
    const result = physics.move({ x: 0, y: 0, z: -0.95 }, { x: 0, y: 0, z: -0.5 }, options);
    expect(result.blocked).toBe(true);
    expect(result.position.z).toBeGreaterThan(-0.95);
    expect(result.position.z - -0.95).toBeLessThanOrEqual(0.121);
    world.free();
  });

  it("treats dynamic rigid bodies as solid obstacles", () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, -1.5));
    world.createCollider(RAPIER.ColliderDesc.cuboid(1, 0.8, 0.5), body);
    world.step();
    const sampler = createAnalyticTerrain(() => 0);
    const physics = createCapsulePhysics(physicsRapier, world as never, sampler, () => false);
    const result = physics.move({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -2 }, options);
    expect(result.blocked).toBe(true);
    expect(result.position.z).toBeGreaterThan(-0.7);
    world.free();
  });
});
