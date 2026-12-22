import RAPIER from "@dimforge/rapier3d-compat";
import { Group, PlaneGeometry } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import type { TerrainSampler } from "../contracts";
import { createSolidPosts } from "../world/props/solids";
import { createStreetPhysics } from "./lisbon-motion";

const flat: TerrainSampler = { getHeightAt: () => 0, raycastGround: () => undefined };
const step = { radius: 0.32, height: 1.8, stepHeight: 0.35, grounded: true };
const trunk = { x: 0, y: 0, z: -3, radius: 0.24, height: 4 };

function setup() {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const street = createStreetPhysics(
    RAPIER as unknown as typeof import("@dimforge/rapier3d"),
    world as unknown as import("@dimforge/rapier3d").World,
  );
  const solids = createSolidPosts([trunk]);
  const holder = new Group();
  holder.userData.solids = solids;
  const ground = new PlaneGeometry(80, 80).rotateX(-Math.PI / 2);
  street.add("0,0", ground, 6, undefined, undefined, undefined, holder);
  world.step();
  return { world, street, solids };
}

describe("solid trunks and lamps", () => {
  beforeAll(() => RAPIER.init());

  it("stops a car-sized body at 75 km/h", () => {
    const { world } = setup();
    const car = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(0, 0.9, 8)
        .setLinvel(0, 0, -21)
        .setCcdEnabled(true),
    );
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.85, 0.5, 2), car);
    for (let i = 0; i < 90; i++) world.step();
    expect(car.translation().z).toBeGreaterThan(-3);
    world.free();
  });

  it("slides a walker round a trunk instead of holding them", () => {
    const { world, street } = setup();
    const person = street.character(flat);
    let at = { x: 0.1, y: 0, z: 0 };
    let closest = Infinity;
    for (let i = 0; i < 400; i++) {
      at = { ...person.move(at, { x: 0, y: 0, z: -0.05 }, step).position };
      closest = Math.min(closest, Math.hypot(at.x - trunk.x, at.z - trunk.z));
    }
    expect(closest).toBeGreaterThan(0.5);
    expect(at.z).toBeLessThan(-5);
    world.free();
  });

  it("lets go of someone who starts inside a trunk", () => {
    const { world, street } = setup();
    const person = street.character(flat);
    let at = { x: 0.05, y: 0, z: -3 };
    for (let i = 0; i < 120; i++)
      at = { ...person.move(at, { x: 0.05, y: 0, z: 0 }, step).position };
    expect(at.x).toBeGreaterThan(2);
    world.free();
  });

  it("adds late furniture, and removes every post with its tile", () => {
    const { world, street, solids } = setup();
    expect(street.postCount).toBe(1);
    solids.add([{ ...trunk, x: 5 }]);
    expect(street.postCount).toBe(2);
    street.remove("0,0");
    expect(street.postCount).toBe(0);
    solids.add([{ ...trunk, x: 9 }]);
    expect(street.postCount).toBe(0);
    expect(world.colliders.len()).toBe(0);
    world.free();
  });

  it("does not pull the camera in for a trunk", () => {
    const { world, street } = setup();
    expect(street.obstacleProbe({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 10)).toBeUndefined();
    world.free();
  });
});

describe("streets above the terrain", () => {
  beforeAll(() => RAPIER.init());

  /** A 10 m wide deck across z = -10 … -30, at a given height. */
  function deckAt(height: number) {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const street = createStreetPhysics(
      RAPIER as unknown as typeof import("@dimforge/rapier3d"),
      world as unknown as import("@dimforge/rapier3d").World,
    );
    const ground = new PlaneGeometry(80, 80).rotateX(-Math.PI / 2);
    const deck = new PlaneGeometry(10, 20).rotateX(-Math.PI / 2).translate(0, height, -20);
    street.add("0,0", ground, 6, undefined, undefined, deck);
    world.step();
    return { world, street, person: street.character(flat) };
  }

  it("is stood on where it is graded just above the ground", () => {
    const { world, street, person } = deckAt(0.5);
    expect(person.sampleGround(0, -20, 0)?.height).toBeCloseTo(0.5, 3);
    expect(person.sampleGround(0, -5, 0)?.height).toBeCloseTo(0, 3);
    expect(street.streetLevel(flat).getHeightAt(0, -20)).toBeCloseTo(0.5, 3);
    // Too tall to walk over, so the player climbs it like any ledge.
    const edge = person.move({ x: 0, y: 0, z: -9.95 }, { x: 0, y: 0, z: -0.1 }, step);
    expect(edge.block?.kind).toBe("terrain");
    expect(edge.block?.height).toBeCloseTo(0.5, 3);
    world.free();
  });

  it("is a floor from on top and a ceiling from below when it is a bridge", () => {
    const { world, street, person } = deckAt(6);
    expect(person.sampleGround(0, -20, 6)?.height).toBeCloseTo(6, 3);
    expect(person.sampleGround(0, -20, 6)?.normal.y).toBeCloseTo(1, 3);
    expect(person.sampleGround(0, -20, 0)?.height).toBeCloseTo(0, 3);
    expect(street.streetLevel(flat).getHeightAt(0, -20)).toBeCloseTo(0, 3);
    world.free();
  });
});
