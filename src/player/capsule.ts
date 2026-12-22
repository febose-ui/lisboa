import type { TerrainSampler, Vec3 } from "../contracts";
import { createTerrainPhysics, type CharacterPhysics } from "./physics";

type Rapier = typeof import("@dimforge/rapier3d");
type World = import("@dimforge/rapier3d").World;
type Collider = import("@dimforge/rapier3d").Collider;

const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const HALF_HEIGHT = 0.57;
const RADIUS = 0.32;
const CENTRE = 0.9;
/** Furthest an overlapping person is pushed out in one step, in metres. */
const MAX_PUSH = 0.12;

/**
 * Collision for someone on foot: ground from the terrain, and a capsule swept
 * against walls and cars. Someone who ends up inside a wall or under a car that
 * rolled over them is eased out instead of being held there.
 */
export function createCapsulePhysics(
  rapier: Rapier,
  world: World,
  sampler: TerrainSampler,
  isWall: (collider: Collider) => boolean,
): CharacterPhysics {
  const terrain = createTerrainPhysics(sampler);
  const capsule = new rapier.Capsule(HALF_HEIGHT, RADIUS);
  const blocks = (collider: Collider) => isWall(collider) || !!collider.parent()?.isDynamic();
  const centre = ({ x, y, z }: Vec3) => ({ x, y: y + CENTRE, z });

  function sweep(from: Vec3, delta: Vec3) {
    return world.castShape(
      centre(from),
      UPRIGHT,
      delta,
      capsule,
      0.015,
      1,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      blocks,
    );
  }

  /** How far to shift a person who overlaps something solid. */
  function pushOut(from: Vec3): { x: number; z: number } | undefined {
    let push: { x: number; z: number } | undefined;
    let deepest = 0.01;
    world.intersectionsWithShape(
      centre(from),
      UPRIGHT,
      capsule,
      (collider) => {
        const contact = collider.contactShape(capsule, centre(from), UPRIGHT, 0);
        const flat = contact ? Math.hypot(contact.normal1.x, contact.normal1.z) : 0;
        if (contact && flat > 0.2 && -contact.distance > deepest) {
          deepest = -contact.distance;
          const reach = Math.min(MAX_PUSH, deepest + 0.02) / flat;
          push = { x: contact.normal1.x * reach, z: contact.normal1.z * reach };
        }
        return true;
      },
      undefined,
      undefined,
      undefined,
      undefined,
      blocks,
    );
    return push;
  }

  return {
    sampleGround: terrain.sampleGround,
    move(from, displacement, options) {
      const push = pushOut(from);
      if (push)
        return {
          position: { x: from.x + push.x, y: from.y, z: from.z + push.z },
          blocked: true,
          block: { kind: "obstacle", height: 2 },
        };
      const slope = terrain.move(from, displacement, options);
      const delta = { x: slope.position.x - from.x, y: 0, z: slope.position.z - from.z };
      if (Math.hypot(delta.x, delta.z) < 1e-5) return slope;
      const hit = sweep(from, delta);
      if (!hit) return slope;
      const moveFraction = Math.max(0, hit.time_of_impact - 0.001);
      const contact = {
        x: from.x + delta.x * moveFraction,
        y: from.y,
        z: from.z + delta.z * moveFraction,
      };
      const { x: nx, z: nz } = hit.normal1;
      const normalLengthSquared = nx * nx + nz * nz;
      if (normalLengthSquared < 1e-4)
        return { position: contact, blocked: true, block: { kind: "obstacle", height: 2 } };
      const tangent = (delta.x * nx + delta.z * nz) / normalLengthSquared;
      const slide = {
        x: (delta.x - tangent * nx) * (1 - moveFraction),
        y: 0,
        z: (delta.z - tangent * nz) * (1 - moveFraction),
      };
      const secondHit = sweep(contact, slide);
      const slideFraction = secondHit ? Math.max(0, secondHit.time_of_impact - 0.001) : 1;
      const { position } = terrain.move(
        contact,
        { x: slide.x * slideFraction, y: 0, z: slide.z * slideFraction },
        options,
      );
      return { position, blocked: true, block: { kind: "obstacle", height: 2 } };
    },
  };
}
