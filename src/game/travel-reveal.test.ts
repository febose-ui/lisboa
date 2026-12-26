import { expect, it, vi } from "vitest";
import type { GameRuntime } from "./runtime";
import { holdTravelFrame, revealTracker } from "./travel-reveal";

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
