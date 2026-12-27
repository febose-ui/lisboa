import { expect, it } from "vitest";
import budgets from "./budgets.json";
import {
  growth,
  leakFailures,
  matchedReturns,
  returnDrift,
  returnFailures,
  slope,
  soakFailures,
} from "./soak-metrics.mjs";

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

const visit = (geometries: number, detached: number, owner = "cache") => ({
  geometries,
  textures: 40,
  heapMiB: 140,
  resources: { geometries: { [owner]: { held: 1, detached } }, textures: {} },
});

it("tells a shared cache that fills once from an owner that leaks on every return", () => {
  expect(leakFailures([0, 6, 6, 6].map((count) => visit(200, count)))).toEqual([]);
  expect(leakFailures([0, 5, 6, 6].map((count) => visit(200, count)))).toEqual([]);
  expect(leakFailures([0, 1, 2, 3].map((count) => visit(200, count, "roads")))).toEqual([
    "Leaking geometries of roads: 0, 1, 2, 3",
  ]);
});

it("measures drift between returns after the first lap and still needs a census", () => {
  const { soak } = budgets;
  const arrival = visit(109, 2);
  expect(returnFailures(arrival, [visit(203, 20), visit(208, 20)], soak)).toEqual([]);
  expect(returnFailures(arrival, [visit(203, 20), visit(230, 20)], soak).join()).toContain(
    "geometries drift",
  );
  expect(returnFailures(arrival, [visit(203, 20)], soak).join()).toContain("Missing matched");
  const bare = { ...visit(203, 20), resources: undefined };
  expect(returnFailures(arrival, [bare, bare], soak)).toEqual(["Missing resource census"]);
});

it("fails a soak whose detached buffers climb from the first arrival", () => {
  const returns = [visit(200, 1), visit(201, 2)];
  const report = { preset: "low", errors: [], minutes: [], completed: [], returns };
  const failures = soakFailures({ ...report, arrival: visit(109, 0) }, budgets).join();
  expect(failures).toContain("Leaking geometries of cache: 0, 1, 2");
});

it("charges detached and excess geometry even when a passing model leaves", () => {
  const bike = (geometries: number, held: number, detached = 0) => ({
    ...visit(geometries, 0),
    resources: { geometries: { "vehicle-motorbike": { held, detached } }, textures: {} },
  });
  const visits = [bike(251, 19), bike(234, 0), bike(235, 0)];
  expect(matchedReturns(visits).map((row) => row.geometries)).toEqual([232, 234, 235]);
  expect(returnDrift(visits)).toBe(
    "Praça geometry drift: raw 251 → 234 → 235 (6.77%); matched 232 → 234 → 235 (1.29%)",
  );
  expect(returnDrift([])).toContain("not enough matched returns");
  expect(visits[0]!.geometries).toBe(251);
  expect(returnFailures(visit(119, 0), visits, budgets.soak)).toEqual([]);
  for (const extra of [bike(257, 0, 22), bike(270, 38)]) {
    expect(returnFailures(visit(119, 0), [...visits, extra], budgets.soak).join()).toContain(
      "geometries drift",
    );
  }
});
