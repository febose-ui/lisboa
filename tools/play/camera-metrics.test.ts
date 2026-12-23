import { describe, expect, it } from "vitest";
import {
  cameraJerk,
  change,
  percentile,
  pitchResidual,
  routeMetrics,
  variance,
  type CameraTraceRow,
} from "./camera-metrics.mjs";

/** Trace of x(t) sampled on the given steps, flat pitch unless `pitch` is given. */
function trace(steps: number[], x: (t: number) => number, pitch: (t: number) => number = () => 0) {
  let t = 0;
  return steps.map((dt, i): CameraTraceRow => {
    if (i > 0) t += dt;
    return [i === 0 ? 0 : dt, x(t), 2, 0, pitch(t), 0, 0];
  });
}

describe("camera route metrics", () => {
  it("interpolates percentiles and population variance", () => {
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([0, 10], 0.99)).toBeCloseTo(9.9);
    expect(Number.isNaN(percentile([], 0.5))).toBe(true);
    expect(variance([2, 4, 4, 4, 5, 5, 7, 9])).toBe(4);
  });

  it("measures zero jerk for constant acceleration on an uneven clock", () => {
    const steps = Array.from({ length: 60 }, (_, i) => (i % 3 === 0 ? 1 / 30 : 1 / 60));
    const jerk = cameraJerk(trace(steps, (t) => 3 * t * t));
    expect(jerk.length).toBeGreaterThan(50);
    expect(Math.max(...jerk)).toBeLessThan(1e-6);
  });

  it("recovers a cubic's constant jerk", () => {
    const steps = Array(120).fill(1 / 60);
    const jerk = cameraJerk(trace(steps, (t) => t ** 3)); // x''' = 6
    expect(percentile(jerk, 0.5)).toBeCloseTo(6, 3);
  });

  it("skips teleports and zero steps instead of reporting huge jerk", () => {
    const steps = Array(60).fill(1 / 60);
    const rows = trace(steps, (t) => (t > 0.5 ? 500 + t : t));
    rows[20]![0] = 0;
    const jerk = cameraJerk(rows);
    expect(Math.max(...jerk)).toBeLessThan(1e-6);
  });

  it("separates a steady hill pitch from horizon wobble", () => {
    const steps = Array(240).fill(1 / 60);
    const hill = trace(
      steps,
      (t) => t,
      () => -0.2,
    );
    const wobble = trace(
      steps,
      (t) => t,
      (t) => -0.2 + 0.02 * Math.sin(t * 40),
    );
    expect(variance(pitchResidual(hill))).toBeLessThan(1e-9);
    expect(variance(pitchResidual(wobble))).toBeGreaterThan(0.1);
  });

  it("counts clipped and blocked frames and reports relative change", () => {
    const rows = trace(Array(10).fill(1 / 60), (t) => t);
    rows[3]![5] = 1;
    rows[4]![6] = 1;
    const metrics = routeMetrics(rows);
    expect(metrics.clipFrames).toBe(1);
    expect(metrics.blockedFrames).toBe(1);
    expect(metrics.frames).toBe(10);
    expect(change(10, 6)).toBeCloseTo(-0.4);
  });
});
