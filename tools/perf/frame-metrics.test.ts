import { describe, expect, it } from "vitest";
import {
  onePercentLowFps,
  percentile,
  summarizeFrameSamples,
  timeToStableMs,
  travelFailures,
} from "./frame-metrics.mjs";

describe("frame metrics", () => {
  it("computes percentiles and one-percent-low fps", () => {
    const frames = Array.from({ length: 98 }, () => 16.7).concat([50, 50]);
    expect(percentile(frames, 0.99)).toBe(50);
    expect(onePercentLowFps(frames)).toBe(20);
  });

  it("finds the first stable run after slow frames", () => {
    const samples = [
      { atMs: 0, frameMs: 50 },
      { atMs: 50, frameMs: 16.7 },
      { atMs: 67, frameMs: 30 },
      { atMs: 100, frameMs: 16.7 },
      { atMs: 117, frameMs: 16.6 },
      { atMs: 134, frameMs: 16.7 },
    ];
    expect(timeToStableMs(samples)).toBe(134);
  });

  it("summarizes worst frames and budget breaches", () => {
    const result = summarizeFrameSamples([
      { atMs: 0, frameMs: 16.7 },
      { atMs: 17, frameMs: 26 },
      { atMs: 40, frameMs: 34 },
    ]);
    expect(result.frames).toBe(3);
    expect(result.p50Ms).toBe(26);
    expect(result.fps).toBeCloseTo(3000 / 76.7);
    expect(result.over50Ms).toBe(0);
    expect(summarizeFrameSamples([]).fps).toBe(0);
    expect(summarizeFrameSamples([{ frameMs: 51, atMs: 51 }]).over50Ms).toBe(1);
    expect(result.worstMs).toBe(34);
    expect(result.over25Ms).toBe(2);
    expect(result.over33Ms).toBe(1);
  });
});

it("requires a real reveal and stable submitted frames without a visible hitch", () => {
  const budget = { stableMs: 1500, maxOver50: 0, maxFrameMs: 33 };
  const good = summarizeFrameSamples([1, 2, 3].map((i) => ({ atMs: i * 16.7, frameMs: 16.7 })));
  expect(travelFailures("test", "stable", good, budget)).toEqual([]);
  expect(travelFailures("test", "timeout", good, budget)).toHaveLength(1);
  expect(travelFailures("test", "stable", summarizeFrameSamples([]), budget)).toHaveLength(1);
  expect(
    travelFailures(
      "test",
      "stable",
      { ...good, timeToStableMs: 1501, over50Ms: 1, worstMs: 61 },
      budget,
    ),
  ).toHaveLength(3);
});
