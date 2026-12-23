import { expect, it } from "vitest";
import { paceFrames } from "./frame-pacing";
import type { FrameRateCap } from "./graphics-presets";
it.each([60, 90, 120, 144])("paces a %i Hz screen without accumulating rounding error", (hz) => {
  for (const cap of [30, 60, 120] as const) {
    let frames = 0;
    const run = paceFrames(
      () => frames++,
      () => cap,
    );
    for (let i = 0; i < 10 * hz; i++) run(Math.round((i * 10000) / hz) / 10);
    expect(frames).toBe(10 * Math.min(cap, hz));
  }
});

it("does not halve a 60 Hz screen when vsync timestamps jitter", () => {
  let frames = 0;
  const run = paceFrames(
    () => frames++,
    () => 60,
  );
  // Chromium timestamps commonly land a millisecond before or after the ideal
  // frame boundary. The pattern remains centred on 60 Hz.
  const jitter = [0, -0.8, 0.7, -0.6, 0.9, -0.7, 0.6, -0.9];
  for (let i = 0; i < 600; i++) run(i * (1000 / 60) + jitter[i % jitter.length]!);
  expect(frames).toBeGreaterThan(590);
});

it("still skips alternate refreshes when capping a 120 Hz screen to 60", () => {
  let frames = 0;
  const run = paceFrames(
    () => frames++,
    () => 60,
  );
  const jitter = [0, -0.4, 0.3, -0.3, 0.4, -0.2];
  for (let i = 0; i < 1200; i++) run(i * (1000 / 120) + jitter[i % jitter.length]!);
  expect(frames).toBeGreaterThanOrEqual(595);
  expect(frames).toBeLessThanOrEqual(605);
});

it("resets the deadline on a cap change and does not burst after suspension", () => {
  const times: number[] = [];
  let cap: FrameRateCap = 30;
  const run = paceFrames(
    (t) => times.push(t),
    () => cap,
  );
  run(0);
  run(8);
  cap = 60;
  run(16);
  run(10000);
  run(10008);
  run(10016.7);
  expect(times).toEqual([0, 16, 10000, 10016.7]);
});
