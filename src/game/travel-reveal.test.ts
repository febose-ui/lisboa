import { expect, it, vi } from "vitest";
import type { GameRuntime } from "./runtime";
import { holdTravelFrame, revealTracker, steadyTracker } from "./travel-reveal";

it("holds the old scene during travel and assembles one site per tick before drawing", () => {
  const play = { travelling: true, revealing: false, lastStreamFocus: { x: -11, y: 3, z: 34 } };
  const landmarks = { pendingFrames: 2, update: vi.fn(() => landmarks.pendingFrames--) };
  const runtime = { play, landmarks } as unknown as GameRuntime;
  expect(holdTravelFrame(runtime)).toBe(true);
  expect(landmarks.update).not.toHaveBeenCalled();
  play.lastStreamFocus = { x: -974, y: 35, z: -210 };
  play.revealing = true;
  expect(holdTravelFrame(runtime)).toBe(true);
  expect(landmarks.update).toHaveBeenCalledExactlyOnceWith(play.lastStreamFocus, 0);
  expect(holdTravelFrame(runtime)).toBe(true);
  expect(holdTravelFrame(runtime)).toBe(false);
  expect(landmarks.update).toHaveBeenCalledTimes(2);
  play.revealing = play.travelling = false;
  landmarks.pendingFrames = 1;
  expect(holdTravelFrame(runtime)).toBe(false);
  expect(landmarks.update).toHaveBeenCalledTimes(2);
});

it("requires a quiet queue and three complete intervals after a slow frame", () => {
  const sample = revealTracker(16.8);
  expect(sample("1", 0, true)).toBe(false);
  expect(sample("2", 16, true)).toBe(false);
  expect(sample("3", 32, false)).toBe(false);
  expect(sample("4", 48, true)).toBe(false);
  expect(sample("5", 64, true)).toBe(false);
  expect(sample("6", 98, true)).toBe(false);
  expect(sample("7", 114, true)).toBe(false);
  expect(sample("8", 130, true)).toBe(false);
  expect(sample("9", 146, true)).toBe(true);
});

it("does not mistake idle callbacks for submissions at a 30 Hz cap", () => {
  const sample = revealTracker(34);
  expect(sample(undefined, 0, true)).toBe(false);
  for (let i = 0; i < 7; i++)
    expect(sample(String(Math.floor(i / 2)), i * 16.7, true)).toBe(i === 6);
});

it("recognises 60 Hz from a browser that rounds its frame clock to whole milliseconds", () => {
  const sample = revealTracker(16.8);
  const seen = [0, 17, 33, 50, 67].map((now, i) => sample(String(i), now, true));
  expect(seen).toEqual([false, false, false, true, true]);
  const slow = revealTracker(16.8);
  for (let i = 0; i < 40; i++) expect(slow(String(i), i * 17, true)).toBe(false);
  const precise = revealTracker(16.8);
  for (let i = 0; i < 40; i++) expect(precise(String(i), i * 17.2, true)).toBe(false);
});

it("lifts the cover early on a steady slower machine, but not between stalls or while loading", () => {
  const run = (deltas: readonly number[], ready: (i: number) => boolean = () => true) => {
    const steady = steadyTracker();
    let now = 0;
    for (const [i, delta] of [0, ...deltas].entries()) {
      now += delta;
      if (steady(String(i), now, ready(i))) return now;
    }
    return undefined;
  };
  const steady45 = Array<number>(140).fill(22.2);
  expect(run(steady45)).toBeLessThan(640);
  // Vertical sync alternating between one and two refreshes is still a steady pace.
  expect(run(steady45.map((_, i) => (i % 2 ? 33.4 : 16.7)))).toBeLessThan(660);
  expect(run(steady45.map((delta, i) => (i % 5 ? delta : 160)))).toBeUndefined();
  expect(run(steady45, () => false)).toBeUndefined();
  expect(run(steady45, (i) => i > 60)).toBeGreaterThan(61 * 22.2 + 590);
});
