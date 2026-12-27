import { expect, it, vi } from "vitest";
import { createFrameInstallation } from "./frame-installation";
import { predictedFocus } from "./streamer";

it("predicts movement without treating a teleport as a velocity", () => {
  const origin = { x: 0, z: 0 };
  expect(predictedFocus(undefined, origin)).toBe(origin);
  expect(predictedFocus(origin, { x: 0, z: 0.1 })).toEqual({ x: 0, z: 0.1 });
  expect(predictedFocus(origin, { x: 5, z: -5 })).toEqual({ x: 10, z: -10 });
  expect(predictedFocus(origin, { x: 100, z: 0 })).toEqual({ x: 162.5, z: 0 });
  expect(predictedFocus(origin, { x: 500, z: 0 })).toEqual({ x: 500, z: 0 });
});

it("shares spare time but yields once an installation consumes the slice", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("document", { hidden: false });
  const raf = vi.fn((f: () => void) => setTimeout(f, 16));
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  try {
    const slots = createFrameInstallation(() => 2);
    const controller = new AbortController();
    expect(slots.wait(controller.signal)).toBeUndefined();
    slots.enable();
    const install = async (cost: number) => {
      await slots.wait(controller.signal);
      vi.advanceTimersByTime(cost);
    };
    const jobs = [install(1), install(2), install(1)];
    await vi.runAllTimersAsync();
    await Promise.all(jobs);
    expect(raf).toHaveBeenCalledTimes(2);
    controller.abort();
    await slots.wait(controller.signal);
    expect(raf).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
