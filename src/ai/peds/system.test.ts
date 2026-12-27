import { describe, expect, it } from "vitest";
import { PEDESTRIAN_CLEARANCE_M, clearOfObstacles, createPedestrianSystem } from "./system";
import { createPlazaFixture } from "./fixtures";

const fixture = createPlazaFixture();

function distance(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe("PedestrianSystem", () => {
  it("follows the live street between navigation nodes and while waiting for a deck", () => {
    let lift = 0;
    const height = (x: number, z: number) => lift + Math.sin(x) + Math.cos(z);
    const system = createPedestrianSystem({ navData: fixture.navData, groundHeight: height });
    const person = system.spawn(fixture.spawnPoints[0]!);
    person.setDestination(fixture.spawnPoints.at(-1)!.position);
    for (const offset of [0, 0.56, 1.42, 0]) {
      lift = offset;
      system.update(0.12);
      const { x, y, z } = person.state.position;
      expect(y).toBeCloseTo(height(x, z));
    }
  });

  it("walks a local path and stops at the destination", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 8 });
    const start = fixture.spawnPoints[0]!;
    const goal = fixture.spawnPoints[fixture.spawnPoints.length - 1]!;
    const pedestrian = system.spawn({ ...start, position: { ...start.position } });
    pedestrian.setDestination(goal.position);
    expect(pedestrian.state.activity).toBe("walk");
    pedestrian.step(1 / 60);
    expect(pedestrian.state.velocity).not.toEqual({ x: 0, y: 0, z: 0 });
    const initial = distance(pedestrian.state.position, goal.position);
    let arrived = false;
    for (let step = 0; step < 4000; step += 1) {
      system.update(1 / 30);
      if (pedestrian.state.activity === "idle") {
        arrived = true;
        break;
      }
    }
    expect(arrived).toBe(true);
    expect(distance(pedestrian.state.position, goal.position)).toBeLessThan(0.01);
    expect(distance(pedestrian.state.position, goal.position)).toBeLessThan(initial);
    expect(system.metrics().pathsRequested).toBeGreaterThan(0);
  });

  it("pushes a point out of a car footprint along its shortest way out (R7 C6)", () => {
    const car = { position: { x: 0, y: 0, z: 0 }, heading: 0, halfLength: 2.2, halfWidth: 0.9 };
    // Heading 0 faces −Z, so the car's length lies along z and its width along x.
    const side = clearOfObstacles({ x: 0.5, y: 0, z: 0.3 }, [car])!;
    expect(side.x).toBeCloseTo(0.9 + PEDESTRIAN_CLEARANCE_M, 2);
    expect(side.z).toBeCloseTo(0.3);
    const nose = clearOfObstacles({ x: 0.1, y: 0, z: -2.3 }, [car])!;
    expect(nose.z).toBeCloseTo(-(2.2 + PEDESTRIAN_CLEARANCE_M), 2);
    expect(clearOfObstacles({ x: 3, y: 0, z: 0 }, [car])).toBeUndefined();
    // A car on a deck above does not block the street below.
    expect(clearOfObstacles({ x: 0, y: -6, z: 0 }, [car])).toBeUndefined();
  });

  it("never walks through a car parked across the path (R7 C6)", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 8 });
    const start = fixture.spawnPoints[0]!;
    const goal = fixture.spawnPoints[fixture.spawnPoints.length - 1]!;
    const walker = system.spawn({ ...start, id: "blocked", position: { ...start.position } });
    walker.setDestination(goal.position);
    // Park across the first leg, a few metres ahead of the walker.
    walker.step(0.5);
    const p = walker.state.position;
    const v = walker.state.velocity;
    const speed = Math.hypot(v.x, v.z) || 1;
    const centre = { x: p.x + (v.x / speed) * 4, y: p.y, z: p.z + (v.z / speed) * 4 };
    const heading = Math.atan2(-v.z / speed, v.x / speed);
    const car = { position: centre, heading, halfLength: 2.3, halfWidth: 1 };
    system.setObstacles([car]);
    let deepest = Infinity;
    for (let i = 0; i < 30 * 40; i++) {
      system.update(1 / 30);
      const q = walker.state.position;
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);
      const dx = q.x - centre.x;
      const dz = q.z - centre.z;
      const along = Math.abs(dx * fx + dz * fz) - car.halfLength;
      const across = Math.abs(dx * -fz + dz * fx) - car.halfWidth;
      deepest = Math.min(deepest, Math.max(along, across));
    }
    // Never closer to the bodywork than the clearance (minus float slack).
    expect(deepest).toBeGreaterThan(PEDESTRIAN_CLEARANCE_M - 0.01);
  });

  it("uses the contract heading convention: zero faces -Z", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 2 });
    const pedestrian = system.spawn({
      id: "heading",
      position: { x: 30, y: 0, z: 60 },
      heading: 0,
    });
    pedestrian.setDestination({ x: 30, y: 0, z: 20 });
    pedestrian.step(0.1);
    expect(Math.abs(pedestrian.state.heading)).toBeLessThan(0.6);
    pedestrian.setDestination({ x: 70, y: 0, z: 60 });
    pedestrian.step(0.1);
    expect(pedestrian.state.heading).toBeLessThan(0);
  });

  it("stops moving when a destination cannot be reached", () => {
    const system = createPedestrianSystem({
      navData: {
        nodes: [
          { id: "a", position: { x: 0, y: 0, z: 0 } },
          { id: "b", position: { x: 10, y: 0, z: 0 } },
          { id: "island", position: { x: 500, y: 0, z: 500 } },
        ],
        links: [{ from: "a", to: "b" }],
      },
      maxPedestrians: 2,
    });
    const person = system.spawn({ id: "lost", position: { x: 0, y: 0, z: 0 }, heading: 0 });
    person.setDestination({ x: 10, y: 0, z: 0 });
    person.step(0.2);
    expect(Math.hypot(person.state.velocity.x, person.state.velocity.z)).toBeGreaterThan(0);
    person.setDestination({ x: 500, y: 0, z: 500 });
    expect(person.state.activity).toBe("idle");
    expect(person.state.velocity).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("reacts away from a startle point and records hazard reactions", () => {
    const system = createPedestrianSystem({
      navData: fixture.navData,
      maxPedestrians: 4,
      reactionRadiusM: 20,
      seed: 3,
    });
    const spawn = fixture.spawnPoints[0]!;
    const pedestrian = system.spawn({ ...spawn, position: { ...spawn.position } });
    const before = { ...pedestrian.state.position };
    const changed = system.reactTo({ x: before.x + 1, y: 0, z: before.z });
    expect(changed).toBe(1);
    expect(pedestrian.state.activity).toBe("react");
    for (let step = 0; step < 30; step += 1) system.update(1 / 30);
    expect(distance(pedestrian.state.position, before)).toBeGreaterThan(1);
    expect(system.metrics().reactions).toBeGreaterThan(0);

    const hazardSystem = createPedestrianSystem({
      navData: fixture.navData,
      maxPedestrians: 1,
      reactionRadiusM: 30,
    });
    const other = fixture.spawnPoints[2]!;
    const hazardPedestrian = hazardSystem.spawn({ ...other, position: { ...other.position } });
    hazardSystem.setHazards([hazardPedestrian.state.position]);
    hazardSystem.update(0.05);
    expect(hazardPedestrian.state.activity).toBe("react");
  });

  it("freezes a pedestrian handed to a transit vehicle", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 2 });
    const spawn = fixture.spawnPoints[0]!;
    const pedestrian = system.spawn({ ...spawn, position: { ...spawn.position } });
    const position = { ...pedestrian.state.position };
    expect(system.setRiding(pedestrian.state.id, true)).toBe(true);
    expect(pedestrian.state.activity).toBe("ride");
    pedestrian.setDestination({ x: position.x + 20, y: 0, z: position.z });
    system.update(1);
    expect(pedestrian.state.position).toEqual(position);
    expect(system.setRiding(pedestrian.state.id, false, { x: 10, y: 0, z: 12 })).toBe(true);
    expect(pedestrian.state.activity).toBe("idle");
    expect(pedestrian.state.position).toEqual({ x: 10, y: 0, z: 12 });
  });

  it("places a deterministic waiting queue for a transit stop", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 8, seed: 5 });
    const queue = system.spawnQueue({ x: 40, y: 0, z: 40 }, 5, {
      radius: 3,
      idPrefix: "stop-a",
      wander: false,
    });
    expect(queue).toHaveLength(5);
    expect(queue.map((pedestrian) => pedestrian.state.id)).toEqual([
      "stop-a-00",
      "stop-a-01",
      "stop-a-02",
      "stop-a-03",
      "stop-a-04",
    ]);
    for (const pedestrian of queue) {
      expect(
        Math.hypot(pedestrian.state.position.x - 40, pedestrian.state.position.z - 40),
      ).toBeLessThanOrEqual(3);
    }
    for (let step = 0; step < 900; step += 1) system.update(1 / 30);
    expect(queue.every((pedestrian) => pedestrian.state.activity === "idle")).toBe(true);
  });

  it("enforces the bounded population cap", () => {
    const system = createPedestrianSystem({ navData: fixture.navData, maxPedestrians: 3 });
    expect(system.spawnCrowd(3)).toHaveLength(3);
    expect(() => system.spawnCrowd(1)).toThrow(/cap/);
    expect(() => system.spawn({ id: "extra", position: { x: 0, y: 0, z: 0 }, heading: 0 })).toThrow(
      /cap/,
    );
    expect(() =>
      system.spawn({ id: "ped-000", position: { x: 0, y: 0, z: 0 }, heading: 0 }),
    ).toThrow(/already exists|cap/);
    expect(system.population).toBe(3);
    expect(system.despawn("ped-000")).toBe(true);
    expect(system.population).toBe(2);
  });

  it("is deterministic for the same seed and command stream", () => {
    const run = () => {
      const system = createPedestrianSystem({
        navData: fixture.navData,
        maxPedestrians: 24,
        seed: 0xbeef,
        wanderIdleSeconds: 1.5,
      });
      const crowd = system.spawnCrowd(20);
      crowd[0]?.setDestination(fixture.spawnPoints[fixture.spawnPoints.length - 1]!.position);
      for (let step = 0; step < 180; step += 1) system.update(1 / 30);
      return crowd.map((pedestrian) => pedestrian.state);
    };
    const left = run();
    const right = run();
    expect(left).toEqual(right);
  });
});
