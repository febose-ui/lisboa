import { describe, expect, it } from "vitest";
import { createPracaLife, pracaCrowdTarget, type PracaHazard } from "./lisbon-praca-life";

// A 120 × 100 m square with a road along its south side and a statue in the middle.
const statue = { x: 0, z: 0 };
const area = {
  bounds: { minX: -60, maxX: 60, minZ: -50, maxZ: 50 },
  walkable: ({ x, z }: { x: number; z: number }) =>
    Math.abs(x) < 58 && z > -48 && z < 38 && Math.hypot(x - statue.x, z - statue.z) > 9,
};
const seats = [
  { x: -30, z: -40, heading: 0 },
  { x: -29, z: -40, heading: 0 },
  { x: 30, z: -40, heading: 0 },
];

describe("Praça do Comércio life", () => {
  it("fills the square at mid-afternoon and empties it at night", () => {
    expect(pracaCrowdTarget(15)).toBeGreaterThanOrEqual(25);
    expect(pracaCrowdTarget(3)).toBeLessThan(8);
    expect(pracaCrowdTarget(9)).toBeLessThan(pracaCrowdTarget(15));
    const life = createPracaLife({ area, height: () => 4, seats, sights: [statue] });
    life.update(0.1, 15);
    expect(life.population).toBeGreaterThanOrEqual(25);
    const roles = new Set([...life.agents()].map((person) => person.role));
    expect(roles.has("stroll")).toBe(true);
    expect(roles.has("group")).toBe(true);
  });

  it("lets strollers pass without walking through anyone", () => {
    const life = createPracaLife({ area, height: () => 4, seats, sights: [statue], seed: 11 });
    let walking = 0;
    let inside = 0;
    for (let t = 0; t < 200; t += 0.05) {
      life.update(0.05, 15);
      const people = [...life.agents()].map(({ role, state }) => ({ role, ...state }));
      for (const a of people) {
        if (a.activity !== "walk") continue;
        walking++;
        for (const b of people) {
          if (a === b || b.role === "group") continue;
          const { position: p } = a;
          const { position: q } = b;
          if (Math.hypot(p.x - q.x, p.z - q.z) < 0.35) inside++;
        }
      }
    }
    expect(walking).toBeGreaterThan(5000);
    expect(inside / walking).toBeLessThan(0.0015);
  });

  it("walks round the player standing in the square", () => {
    const life = createPracaLife({ area, height: () => 4, seats, sights: [statue], seed: 11 });
    const player = { x: 14, y: 4, z: 10 };
    life.setStrangers([player]);
    let near = 0;
    let closest = Infinity;
    for (let t = 0; t < 200; t += 0.05) {
      life.update(0.05, 15);
      for (const { state } of life.agents()) {
        const gap = Math.hypot(state.position.x - player.x, state.position.z - player.z);
        if (gap < 3) near++;
        closest = Math.min(closest, gap);
      }
    }
    expect(closest).toBeGreaterThan(0.45);
    expect(near).toBeGreaterThan(20);
  });

  it("keeps people on the open paving, clear of the road and the statue", () => {
    const life = createPracaLife({ area, height: () => 4, seats, sights: [statue], seed: 7 });
    let samples = 0;
    let off = 0;
    for (let t = 0; t < 600; t += 0.1) {
      life.update(0.1, 15);
      if (Math.round(t * 10) % 50 !== 0) continue;
      for (const { state, role } of life.agents()) {
        samples++;
        // Seated people sit on the benches, which stand on the paving edge.
        if (role === "sit") continue;
        if (!area.walkable(state.position)) off++;
      }
    }
    expect(samples).toBeGreaterThan(1000);
    expect(off / samples).toBeLessThan(0.01);
  });

  it("never leaves anyone inside a moving car and steps out of its path", () => {
    const life = createPracaLife({ area, height: () => 4, seats, sights: [statue], seed: 3 });
    life.update(0.1, 15);
    let worst = Infinity;
    let dodges = 0;
    for (let lap = 0; lap < 4; lap++) {
      // A car crosses the square west → east at 10 m/s through the crowd.
      for (let x = -60; x <= 60; x += 1) {
        const car: PracaHazard = {
          position: { x, y: 4, z: 20 - lap * 12 },
          heading: -Math.PI / 2,
          speed: 10,
          halfLength: 2.1,
          halfWidth: 0.9,
        };
        life.update(0.1, 15, [car]);
        for (const { state } of life.agents()) {
          const along = state.position.x - car.position.x;
          const across = state.position.z - car.position.z;
          if (Math.abs(along) < car.halfLength && Math.abs(across) < car.halfWidth)
            worst = Math.min(worst, Math.abs(across));
          if (state.activity === "run") dodges++;
        }
      }
    }
    expect(worst).toBe(Infinity);
    expect(dodges).toBeGreaterThan(0);
  });
});
