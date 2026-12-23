import { describe, expect, it } from "vitest";
import { cycleLength } from "../../animation/gait";
import type { PedestrianState } from "../../contracts";
import { createWalkers, turnTowards } from "./walkers";

function walking(x: number, z: number, speed: number, heading = 0): PedestrianState {
  return {
    id: "ana",
    position: { x, y: 5, z },
    velocity: { x: -Math.sin(heading) * speed, y: 0, z: -Math.cos(heading) * speed },
    heading,
    activity: speed ? "walk" : "idle",
  } as PedestrianState;
}

function follow(walkers: ReturnType<typeof createWalkers>, state: PedestrianState, dt = 1 / 60) {
  walkers.begin();
  const walker = walkers.follow(state, 0, 1, dt);
  walkers.sweep();
  return walker;
}

describe("walkers", () => {
  it("advances one stride per stride length covered and none when standing", () => {
    const walkers = createWalkers();
    const speed = 1.35;
    const start = follow(walkers, walking(0, 0, speed), 0).phase;
    const seconds = cycleLength(speed) / speed;
    let walker = follow(walkers, walking(0, 0, speed), 0);
    for (let i = 0; i < 50; i++) walker = follow(walkers, walking(0, 0, speed), seconds / 100);
    expect(walker.phase).toBeCloseTo(start + 0.5, 5);

    for (let i = 0; i < 60; i++) walker = follow(walkers, walking(0, 0, 0));
    const stopped = walker.phase;
    for (let i = 0; i < 60; i++) walker = follow(walkers, walking(0, 0, 0));
    expect(walker.speed).toBe(0);
    expect(walker.phase).toBeCloseTo(stopped, 6);
  });

  it("stands on the ground and reads the hill ahead", () => {
    const walkers = createWalkers({ groundAt: (_x, z) => -z * 0.2 });
    const uphill = follow(walkers, walking(0, -10, 1));
    expect(uphill.position.y).toBeCloseTo(2);
    expect(uphill.slope).toBeCloseTo(0.2);
    const downhill = createWalkers({ groundAt: (_x, z) => z * 0.2 });
    expect(follow(downhill, walking(0, -10, 1)).slope).toBeCloseTo(-0.2);
    // Without loaded ground the simulated height stands.
    const unloaded = createWalkers({ groundAt: () => undefined });
    expect(follow(unloaded, walking(0, 0, 1)).position.y).toBe(5);
  });

  it("samples the ground every fourth frame for every stagger phase", () => {
    for (let seed = 0; seed < 4; seed += 1) {
      let calls = 0;
      const walkers = createWalkers({
        groundAt: () => {
          calls += 1;
          return 5;
        },
      });
      for (let frame = 1; frame <= 40; frame += 1) {
        walkers.begin();
        walkers.follow(walking(0, 0, 1), seed, 1, 1 / 60);
      }
      expect(calls).toBe(30);
    }
  });

  it("turns the short way round and never in one frame", () => {
    expect(turnTowards(3, -3, 0.5)).toBeCloseTo(Math.PI);
    const walkers = createWalkers();
    follow(walkers, walking(0, 0, 1, 0));
    const { heading } = follow(walkers, walking(0, 0, 1, 2));
    expect(heading).toBeGreaterThan(0);
    expect(heading).toBeLessThan(0.5);
  });

  it("keeps opposing walkers apart on the same path", () => {
    const walkers = createWalkers({ keepRight: 0.55 });
    walkers.begin();
    const up = walkers.follow({ ...walking(0, 0, 1, 0), id: "up" }, 3, 1, 1 / 60);
    const down = walkers.follow({ ...walking(0, 0, 1, Math.PI), id: "down" }, 5, 1, 1 / 60);
    expect(up.position.x - down.position.x).toBeGreaterThan(0.38);
    walkers.sweep();
    walkers.begin();
    walkers.sweep();
    expect(walkers.size).toBe(0);
  });

  it("parts two people who stand on the same spot", () => {
    const walkers = createWalkers({ keepRight: 0.55 });
    const pair = ["a", "b"].map((id) => ({ ...walking(0, 0, 0), id }));
    let gap = 0;
    for (let i = 0; i < 240; i++) {
      walkers.begin();
      const [a, b] = pair.map((state, index) => walkers.follow(state, 4 + index * 17, 1, 1 / 60));
      gap = Math.hypot(a!.position.x - b!.position.x, a!.position.z - b!.position.z);
      walkers.sweep();
    }
    expect(gap).toBeGreaterThan(0.5);
    expect(gap).toBeLessThan(1.2);
  });
});
