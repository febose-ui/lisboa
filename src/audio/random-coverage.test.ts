import { describe, expect, it } from "vitest";
import {
  clamp,
  clamp01,
  createRandom,
  hashSeed,
  midiToFrequency,
  panGains,
  smoothstep,
} from "./random";

describe("audio random coverage", () => {
  it("produces a deterministic stream per seed", () => {
    const first = createRandom("lisboa");
    const second = createRandom("lisboa");
    const values = Array.from({ length: 20 }, () => first.next());
    expect(values).toEqual(Array.from({ length: 20 }, () => second.next()));
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(createRandom("lisboa").next()).not.toBe(createRandom("porto").next());
  });

  it("hashes strings stably and keeps positive numbers distinct", () => {
    expect(hashSeed("lisboa")).toBe(hashSeed("lisboa"));
    expect(hashSeed("lisboa")).not.toBe(hashSeed("Lisboa"));
    expect(hashSeed(0)).toBe(1);
    expect(hashSeed(42)).toBe(42);
    expect(hashSeed(-1)).toBe(4294967295);
    expect(hashSeed("")).toBe(2166136261);
  });

  it("keeps between, int and chance within their contracts", () => {
    const random = createRandom(7);
    for (let index = 0; index < 100; index += 1) {
      const value = random.between(-2, 3);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThanOrEqual(3);
      const integer = random.int(1, 3);
      expect(Number.isInteger(integer)).toBe(true);
      expect(integer).toBeGreaterThanOrEqual(1);
      expect(integer).toBeLessThanOrEqual(3);
    }
    expect(random.chance(0)).toBe(false);
    expect(random.chance(1)).toBe(true);
  });

  it("picks from lists and rejects empty ones", () => {
    const random = createRandom(3);
    const items = ["a", "b", "c"] as const;
    for (let index = 0; index < 20; index += 1) expect(items).toContain(random.pick(items));
    expect(() => random.pick([])).toThrow("Cannot pick from an empty list");
  });

  it("forks deterministically without advancing the parent stream", () => {
    const parent = createRandom(11);
    const forkA = parent.fork("child");
    const forkB = parent.fork("child");
    expect(forkA.next()).toBe(forkB.next());
    expect(parent.fork("one").next()).not.toBe(parent.fork("two").next());
  });

  it("clamps, smoothsteps and maps pan and MIDI", () => {
    expect(clamp(5, 0, 1)).toBe(1);
    expect(clamp(-5, 0, 1)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
    expect(smoothstep(0, 10, -1)).toBe(0);
    expect(smoothstep(0, 10, 5)).toBeCloseTo(0.5, 9);
    expect(smoothstep(0, 10, 11)).toBe(1);
    expect(smoothstep(4, 4, 3)).toBe(0);
    expect(smoothstep(4, 4, 5)).toBe(1);
    const left = panGains(-1);
    expect(left.left).toBeCloseTo(1, 9);
    expect(left.right).toBeCloseTo(0, 9);
    const right = panGains(1);
    expect(right.left).toBeCloseTo(0, 9);
    expect(right.right).toBeCloseTo(1, 9);
    const centre = panGains(0);
    expect(centre.left).toBeCloseTo(Math.SQRT1_2, 9);
    expect(centre.right).toBeCloseTo(Math.SQRT1_2, 9);
    expect(panGains(-5).left).toBeCloseTo(1, 9);
    expect(midiToFrequency(69)).toBeCloseTo(440, 9);
    expect(midiToFrequency(81)).toBeCloseTo(880, 9);
    expect(midiToFrequency(57)).toBeCloseTo(220, 9);
  });
});
