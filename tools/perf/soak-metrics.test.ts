import { expect, it } from "vitest";
import budgets from "./budgets.json";
import { growth, slope, soakFailures } from "./soak-metrics.mjs";

it("measures resource drift at the same stop, including transient overshoots", () => {
  expect(slope([3, 5, 7])).toBe(2);
  expect(slope([3, 5, 3])).toBe(0);
  expect(() => slope([1])).toThrow();
  expect(() => slope([1, NaN])).toThrow();
  expect(growth([], "heap")).toBeNull();
  expect(growth([{ heap: 1 }, {}], "heap")).toBeNull();
  const stats = growth(
    [100, 112, 100].map((heap) => ({ heap })),
    "heap",
  );
  expect(stats!.change).toBe(0);
  expect(stats!.maxReturnDeviation).toBeCloseTo(0.12);
});

it("requires the whole itinerary, measured frames, stable memory and no new programs", () => {
  const row = {
    visible: { frames: 3600, p95Ms: 16.7, p99Ms: 16.8, worstMs: 17, over50Ms: 0 },
    profile: {
      textureMB: 100,
      gpu: { exclusive: true, status: "ready", frames: 100, totalMs: 4, passes: { opaque: 2 } },
    },
    cpu: { count: 3600 },
    draws: 100,
    triangles: 500000,
    rendererPrograms: 90,
    latePrograms: 0,
  };
  const start = { heapMiB: 100, textures: 100, geometries: 100 };
  const report = {
    preset: "low",
    coldStartMs: 5000,
    errors: [],
    minutes: Array.from({ length: 30 }, (_, i) => ({ ...row, minute: i + 1 })),
    teleports: 20,
    completed: ["alfama", "tram", "ferry", "outbound", "return", "day-night"],
    returns: [start, { ...start, textures: 105 }],
  };
  expect(soakFailures(report, budgets)).toEqual([]);
  const failures = soakFailures(
    {
      ...report,
      completed: [],
      teleports: 19,
      minutes: [{ ...row, latePrograms: 1, visible: { ...row.visible, worstMs: 60, over50Ms: 1 } }],
      returns: [start, { ...start, heapMiB: 110, textures: 106 }],
    },
    budgets,
  ).join(" ");
  for (const label of [
    "duration",
    "teleport",
    "tram",
    "late programs",
    "50 ms",
    "Heap growth",
    "textures drift",
  ])
    expect(failures).toContain(label);
});
