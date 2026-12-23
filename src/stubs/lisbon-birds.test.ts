import { describe, expect, it } from "vitest";
import { createFlock } from "./lisbon-birds";

const ground = () => 4;
const pigeons = () =>
  createFlock({
    count: 24,
    seed: 7,
    height: ground,
    spot: (random) => ({ x: (random() - 0.5) * 20, z: (random() - 0.5) * 20 }),
  });

describe("Praça pigeons", () => {
  it("peck about on the ground while nothing comes near", () => {
    const flock = pigeons();
    for (let i = 0; i < 300; i++) flock.update(1 / 30);
    expect(flock.birds.length).toBe(24);
    expect(flock.airborne).toBe(0);
    // Hops lift a bird a few centimetres at most.
    for (const bird of flock.birds) expect(Math.abs(bird.y - 4)).toBeLessThan(0.2);
  });

  it("scatter from someone running through and settle again afterwards", () => {
    const flock = pigeons();
    flock.update(1 / 30);
    const target = flock.birds[0]!;
    const threat = { position: { x: target.x, y: 4, z: target.z }, radius: 6 };
    flock.update(1 / 30, [threat]);
    expect(flock.scatters).toBeGreaterThan(0);
    // Neighbours go up with the startled bird.
    expect(flock.airborne).toBeGreaterThan(2);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      flock.update(1 / 30);
      peak = Math.max(peak, ...flock.birds.map((bird) => bird.y));
    }
    expect(peak).toBeGreaterThan(5);
    for (let i = 0; i < 30 * 40; i++) flock.update(1 / 30);
    expect(flock.airborne).toBe(0);
  });

  it("gulls keep circling over the river", () => {
    const gulls = createFlock({
      count: 6,
      seed: 3,
      soar: 16,
      height: ground,
      spot: (random) => ({ x: random() * 100, z: 200 + random() * 100 }),
    });
    for (let i = 0; i < 300; i++) gulls.update(1 / 30);
    expect(gulls.airborne).toBe(6);
    for (const gull of gulls.birds) expect(gull.y).toBeGreaterThan(10);
  });

  it("recalls gulls left behind to fresh spots near the player (R7 C9)", () => {
    let focus = { x: 0, z: 0 };
    const gulls = createFlock({
      count: 8,
      seed: 9,
      soar: 13,
      height: ground,
      spot: (random) => ({ x: focus.x + random() * 80, z: focus.z + 150 + random() * 80 }),
    });
    gulls.update(1 / 30);
    expect(gulls.recall(focus, 400)).toBe(0);
    focus = { x: 3000, z: 0 };
    expect(gulls.recall(focus, 400)).toBe(8);
    for (const gull of gulls.birds) expect(Math.hypot(gull.x - 3000, gull.z)).toBeLessThan(400);
  });
});
