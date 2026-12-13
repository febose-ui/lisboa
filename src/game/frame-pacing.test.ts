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
