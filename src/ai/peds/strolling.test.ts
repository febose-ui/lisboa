import { describe, expect, it } from "vitest";
import type { NavData, Vec3 } from "../../contracts";
import { createPedestrianSystem, type PedestrianSystemOptions } from "./system";

/** A straight pavement along X with a node every eight metres. */
function pavement(from: number, to: number, z = 0): NavData {
  const nodes = [];
  const links = [];
  for (let x = from; x <= to; x += 8) {
    nodes.push({ id: `${x}`, position: { x, y: 0, z } });
    if (x > from) links.push({ from: `${x - 8}`, to: `${x}` });
  }
  return { nodes, links };
}
const street: PedestrianSystemOptions = {
  keepRightM: 0.32,
  personalSpaceM: 0.7,
  paceVariation: 0.18,
};
const apart = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

describe("strolling", () => {
  it("walks on along the street instead of stopping at every node", () => {
    const crowd = createPedestrianSystem({ navData: pavement(0, 400), seed: 4 });
    const person = crowd.spawn({
      id: "ana",
      position: { x: 200, y: 0, z: 0 },
      heading: -Math.PI / 2,
    });
    let walking = 0;
    let stops = 0;
    let previous = "idle";
    let furthest = 0;
    const seconds = 240;
    for (let step = 0; step < seconds * 20; step++) {
      crowd.update(0.05);
      const { activity, position } = person.state;
      if (activity === "walk") walking += 0.05;
      if (activity === "idle" && previous === "walk") stops += 1;
      previous = activity;
      furthest = Math.max(furthest, Math.abs(position.x - 200));
    }
    expect(walking / seconds).toBeGreaterThan(0.75);
    expect(stops).toBeLessThan(10);
    expect(furthest).toBeGreaterThan(60);
  });

  it("gives people their own pace and lets them pass without walking through each other", () => {
    const crowd = createPedestrianSystem({ navData: pavement(0, 80), ...street });
    const east = crowd.spawn({ id: "east", position: { x: 8, y: 0, z: 0 }, heading: 0 });
    const west = crowd.spawn({ id: "west", position: { x: 72, y: 0, z: 0 }, heading: 0 });
    east.setDestination({ x: 72, y: 0, z: 0 });
    west.setDestination({ x: 8, y: 0, z: 0 });
    let closest = Infinity;
    let fastest = 0;
    let last = { ...east.state.position };
    for (let step = 0; step < 50 * 60; step++) {
      crowd.update(1 / 60);
      closest = Math.min(closest, apart(east.state.position, west.state.position));
      const now = east.state.position;
      if (step) fastest = Math.max(fastest, apart(now, last) * 60);
      last = now;
    }
    expect(closest).toBeGreaterThan(0.5);
    // A sidestep, never a jump.
    expect(fastest).toBeLessThan(2.2);
    const pace = (velocity: Vec3) => Math.hypot(velocity.x, velocity.z);
    east.setDestination({ x: 8, y: 0, z: 0 });
    west.setDestination({ x: 72, y: 0, z: 0 });
    crowd.update(0.1);
    expect(Math.abs(pace(east.state.velocity) - pace(west.state.velocity))).toBeGreaterThan(0.01);
  });

  it("walks round the player and backs off when they push in", () => {
    const crowd = createPedestrianSystem({ navData: pavement(0, 80), ...street });
    const person = crowd.spawn({ id: "ana", position: { x: 8, y: 0, z: 0 }, heading: 0 });
    person.setDestination({ x: 72, y: 0, z: 0 });
    const player = { x: 40, y: 0, z: 0 };
    let closest = Infinity;
    for (let step = 0; step < 60 * 60; step++) {
      crowd.setStrangers([player]);
      crowd.update(1 / 60);
      closest = Math.min(closest, apart(person.state.position, player));
    }
    expect(person.state.position.x).toBeGreaterThan(60);
    expect(closest).toBeGreaterThan(0.6);
    person.setDestination(null);
    const stood = person.state.position;
    player.x = stood.x - 3;
    player.z = stood.z;
    for (let step = 0; step < 60; step++) {
      player.x += 4 / 60;
      crowd.setStrangers([player]);
      crowd.update(1 / 60);
      expect(apart(person.state.position, player)).toBeGreaterThan(0.45);
    }
  });

  it("does not step aside into a wall", () => {
    const crowd = createPedestrianSystem({
      navData: pavement(0, 80),
      ...street,
      clear: ({ z }) => Math.abs(z) < 0.2,
    });
    const people = crowd.spawnCrowd(12);
    for (const [i, person] of people.entries())
      person.setDestination({ x: i % 2 ? 0 : 80, y: 0, z: 0 });
    // Spawn points are scattered 0.3 m off the path, so let everyone reach it.
    for (let step = 0; step < 600; step++) crowd.update(0.05);
    for (let step = 0; step < 600; step++) {
      crowd.update(0.05);
      for (const { state } of people) expect(Math.abs(state.position.z)).toBeLessThan(0.31);
    }
  });
});

it("stops walking when the way there does not exist", () => {
  const crowd = createPedestrianSystem({
    navData: {
      nodes: [...pavement(0, 8).nodes, { id: "island", position: { x: 500, y: 0, z: 500 } }],
      links: pavement(0, 8).links,
    },
  });
  const person = crowd.spawn({ id: "ana", position: { x: 0, y: 0, z: 0 }, heading: 0 });
  person.setDestination({ x: 8, y: 0, z: 0 });
  person.step(0.2);
  expect(person.state.activity).toBe("walk");
  person.setDestination({ x: 500, y: 0, z: 500 });
  expect(person.state.activity).toBe("idle");
  expect(person.state.velocity).toEqual({ x: 0, y: 0, z: 0 });
});

describe("tile lines", () => {
  function neighbours(maxPedestrians = 40) {
    const west = createPedestrianSystem({ navData: pavement(0, 80), maxPedestrians, seed: 1 });
    const east = createPedestrianSystem({ navData: pavement(80, 160), maxPedestrians, seed: 2 });
    west.setExits(new Map([["80", { to: east, nodeId: "80" }]]));
    east.setExits(new Map([["80", { to: west, nodeId: "80" }]]));
    return { west, east };
  }

  it("carries people over the line in step, both ways", () => {
    const { west, east } = neighbours();
    west.spawnCrowd(8);
    const track = new Map<string, { position: Vec3; side: string }>();
    let crossings = 0;
    let jump = 0;
    for (let step = 0; step < 600 * 20; step++) {
      west.update(0.05);
      east.update(0.05);
      const everyone = [
        ...[...west.agents()].map((agent) => ({ agent, side: "west" })),
        ...[...east.agents()].map((agent) => ({ agent, side: "east" })),
      ];
      expect(everyone).toHaveLength(8);
      for (const { agent, side } of everyone) {
        const { position } = agent.state;
        const last = track.get(agent.state.id);
        if (last) {
          jump = Math.max(jump, apart(position, last.position));
          if (last.side !== side) crossings += 1;
        }
        track.set(agent.state.id, { position, side });
      }
    }
    expect(crossings).toBeGreaterThan(8);
    expect(jump).toBeLessThan(0.2);
  });

  it("turns people back from a full neighbour rather than losing them", () => {
    const { west, east } = neighbours(4);
    west.spawnCrowd(4);
    east.spawnCrowd(4);
    for (let step = 0; step < 300 * 20; step++) {
      west.update(0.05);
      east.update(0.05);
      expect(west.population + east.population).toBe(8);
    }
    const idle = [...west.agents(), ...east.agents()].filter(
      ({ state }) => state.activity === "idle",
    );
    expect(idle.length).toBeLessThan(8);
  });
});

describe("people and trams", () => {
  it("clears the rails before a tram arrives", () => {
    const crowd = createPedestrianSystem({ navData: pavement(0, 80), ...street });
    const person = crowd.spawn({ id: "ana", position: { x: 40, y: 0, z: 0 }, heading: 0 });
    person.setDestination({ x: 48, y: 0, z: 0 });
    // The tram runs along the pavement line towards +X.
    let x = 10;
    let nearest = Infinity;
    for (let step = 0; step < 200; step++) {
      x += 6.5 * 0.05;
      crowd.setObstacles([
        {
          position: { x, y: 0, z: 0 },
          heading: -Math.PI / 2,
          halfLength: 4.3,
          halfWidth: 1.12,
          ahead: 19,
        },
      ]);
      const before = person.state.position;
      crowd.update(0.05);
      const { position } = person.state;
      expect(apart(before, position)).toBeLessThan(0.25);
      const along = Math.abs(position.x - x) - 4.3;
      const across = Math.abs(position.z) - 1.12;
      nearest = Math.min(nearest, Math.max(along, across));
    }
    expect(nearest).toBeGreaterThan(0.4);
  });

  it("shows a rider walking up to the door before they vanish into the tram", () => {
    const crowd = createPedestrianSystem({ navData: pavement(0, 80) });
    const rider = crowd.spawn({ id: "ana", position: { x: 40, y: 0, z: 0 }, heading: 0 });
    const tram = { x: 40, y: 0, z: 7 };
    crowd.setRiding("ana", true, tram);
    expect(rider.state.activity).toBe("ride");
    const seen = () => [...crowd.figures()][0]!.state;
    const start = seen().position;
    let last = start;
    let steps = 0;
    while (seen().activity !== "ride" && steps++ < 200) {
      const { position } = seen();
      expect(apart(position, last)).toBeLessThan(0.12);
      last = position;
      crowd.update(0.05);
    }
    expect(apart(last, tram)).toBeLessThan(1.7);
    expect(steps).toBeGreaterThan(40);
  });
});
