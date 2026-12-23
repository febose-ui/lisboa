import { describe, expect, it } from "vitest";
import {
  gpuFailures,
  resourceFailures,
  trustedGpu,
  textureFailures,
  captureMetric,
  defaultCaptureSize,
  evaluateVisualCapture,
  hostLoadNote,
} from "./capture-budgets.mjs";

const budgets = {
  visualCapture: {
    texturePolicyIssues: 0,
    ignoreViews: ["loading-screen"],
    presets: {
      cinematic: {
        viewport: "1920x1080",
        maxDrawCallsPerFrame: 800,
        maxTrianglesPerFrame: 3_000_000,
        minFps: 55,
        p95FrameMs: 16.8,
        p99FrameMs: 20,
        maxFrameMs: 33,
      },
    },
  },
};

describe("visual capture budget evaluation", () => {
  it("accepts both canonical and capture-row complexity field names", () => {
    expect(captureMetric({ drawCallsPerFrame: 12, draws: 99 }, "drawCallsPerFrame", "draws")).toBe(
      12,
    );
    expect(captureMetric({ draws: 99 }, "drawCallsPerFrame", "draws")).toBe(99);
    expect(captureMetric({ triangles: 1000 }, "trianglesPerFrame", "triangles")).toBe(1000);
  });

  it("enforces complexity and frame-time limits for capture rows", () => {
    const result = evaluateVisualCapture(budgets, {
      preset: "cinematic",
      rows: [
        {
          name: "praca-overview",
          draws: 801,
          triangles: 3_000_001,
          fps: 54,
          frameTimeMs: { p95: 17, p99: 21, max: 34 },
          texturePolicyIssues: [],
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.failures.join("\n")).toMatch(/draw calls 801/);
    expect(result.failures.join("\n")).toMatch(/triangles 3000001/);
    expect(result.failures.join("\n")).toMatch(/fps 54/);
    expect(result.failures.join("\n")).toMatch(/p95 17/);
    expect(result.failures.join("\n")).toMatch(/p99 21/);
    expect(result.failures.join("\n")).toMatch(/max frame 34/);
  });

  it("passes a compliant capture and skips ignored transitional views", () => {
    const result = evaluateVisualCapture(budgets, {
      preset: "cinematic",
      rows: [
        { name: "loading-screen", draws: 9999, fps: 1, transitional: true },
        {
          name: "rua-augusta-day",
          draws: 200,
          triangles: 400_000,
          fps: 60,
          frameTimeMs: { p95: 16.7, p99: 16.8, max: 16.8 },
          texturePolicyIssues: [],
        },
      ],
    });
    expect(result).toEqual({ ok: true, failures: [] });
  });

  it("rejects empty reports, missing timings and slow legacy rows", () => {
    for (const rows of [
      [],
      [{ name: "missing", fps: 60 }],
      [{ name: "slow", fps: 60, frameMs: { p95: 30, p99: 40, max: 50 } }],
    ]) {
      expect(evaluateVisualCapture(budgets, { preset: "cinematic", rows }).ok).toBe(false);
    }
  });
  it("rejects texture issues even on transitional views", () => {
    const report = {
      preset: "cinematic",
      rows: [
        { name: "loading-screen", transitional: true, texturePolicyIssues: [{ name: "foam" }] },
      ],
    };
    expect(evaluateVisualCapture(budgets, report).failures).toEqual([
      "loading-screen: 1 texture-policy issues",
    ]);
  });
  it("reads preset capture viewport dimensions", () => {
    expect(defaultCaptureSize(budgets, "cinematic")).toBe("1920x1080");
    expect(defaultCaptureSize(budgets, "missing")).toBe("1920x1080");
    expect(defaultCaptureSize({ visualCapture: { presets: { fast: {} } } }, "fast")).toBe(
      "1920x1080",
    );
  });
});

it("aggregates cascades and grade, checks the total and refuses unavailable GPU results", () => {
  const budget = { maxGpuMs: 10, gpuPassMs: { shadows: 2, gradeAndSharpen: 1 } };
  const gpu = {
    status: "ready",
    frames: 5,
    totalMs: 8,
    passes: { shadow0: 1, shadow1: 1.3, grade: 0.6, sharpen: 0.5 },
  };
  expect(gpuFailures("test", budget, gpu)).toEqual([]);
  expect(
    gpuFailures("test", budget, {
      ...gpu,
      totalMs: 11,
      passes: { ...gpu.passes, shadow2: 0.1, sharpen: 0.6 },
    }),
  ).toHaveLength(3);
  expect(gpuFailures("test", budget, { status: "unavailable" })).toHaveLength(1);
});

it("requires complete samples and only accepts a retained canvas for paused menus", () => {
  const row = {
    name: "map",
    quality: "cinematic",
    frames: 300,
    elapsedMs: 5000,
    fps: 60,
    draws: 0,
    triangles: 0,
    texturePolicyIssues: [],
    frameTimeMs: { p95: 16.7, p99: 16.7, max: 16.7 },
  };
  const report = {
    version: 3,
    preset: "cinematic",
    views: [{ kind: "ui", name: "map", action: "map" }],
    rows: [row],
  };
  expect(evaluateVisualCapture(budgets, report).ok).toBe(true);
  for (const rows of [
    [],
    [row, row],
    [{ ...row, elapsedMs: 4999 }],
    [{ ...row, fps: 65 }],
    [{ ...row, texturePolicyIssues: undefined }],
  ])
    expect(evaluateVisualCapture(budgets, { ...report, rows }).ok).toBe(false);
  expect(
    evaluateVisualCapture(budgets, { ...report, views: [{ kind: "scene", name: "map" }] }).ok,
  ).toBe(false);
});

it("rejects missing and excessive GPU storage on a capped preset", () => {
  const preset = { maxTextureMiB: 512 };
  for (const value of [0, undefined, NaN, Infinity, -1])
    expect(textureFailures("street", preset, value)).toHaveLength(1);
  expect(textureFailures("street", preset, 512)).toEqual([]);
  expect(textureFailures("street", preset, 512.25)[0]).toContain("by 0.25 MiB");
  expect(textureFailures("street", {}, undefined)).toEqual([]);
});

it("uses the fenced sample when elapsed-time queries are inclusive", () => {
  const queries = {
    status: "ready",
    exclusive: true,
    totalMs: 4,
    frames: 3,
    passes: { opaque: 4 },
  };
  const fenced = {
    status: "ready",
    method: "fenced",
    totalMs: 6,
    frames: 60,
    passes: { opaque: 6 },
  };
  expect(trustedGpu({ gpu: queries, gpuFenced: fenced })).toBe(queries);
  expect(trustedGpu({ gpu: { ...queries, exclusive: false }, gpuFenced: fenced })).toBe(fenced);
  expect(trustedGpu({ gpu: { ...queries, exclusive: false } })).toEqual({
    status: "inclusive queries without a fenced sample",
  });
  // Captures from before the trust flag keep their recorded intervals.
  const legacy = { status: "ready", totalMs: 4, frames: 3, passes: { opaque: 4 } };
  expect(trustedGpu({ gpu: legacy })).toBe(legacy);
  expect(trustedGpu(undefined)).toBeUndefined();
});

it("rejects missing and excessive program counts alongside texture overruns", () => {
  const preset = { maxPrograms: 192, maxTextureMiB: 128 };
  const row = { name: "map", profile: { textureMB: 128 }, rendererPrograms: 192 };
  expect(resourceFailures(row, preset)).toEqual([]);
  for (const rendererPrograms of [0, null, NaN, 1.5, undefined, Infinity])
    expect(resourceFailures({ ...row, rendererPrograms }, preset)).toHaveLength(1);
  expect(
    resourceFailures({ ...row, rendererPrograms: 195, profile: { textureMB: 129 } }, preset),
  ).toEqual([
    "map: 129.00 MiB exceeds texture budget by 1.00 MiB",
    "map: 195 programs exceed 192 by 3",
  ]);
});

it("names an oversubscribed host beside timing failures without excusing them", () => {
  expect(hostLoadNote({ loadavg1: 9.5, cpus: 10 })).toBe("");
  expect(hostLoadNote({ loadavg1: 42.5, cpus: 10 })).toBe(" (host load 42.5 on 10 cores)");
  expect(hostLoadNote(undefined)).toBe("");
  expect(hostLoadNote({ loadavg1: NaN, cpus: 10 })).toBe("");
  const row = {
    name: "car-night-rain",
    draws: 200,
    triangles: 600_000,
    fps: 60,
    frameTimeMs: { p95: 33.4, p99: 33.4, max: 33.4 },
    texturePolicyIssues: [],
    hostLoad: { loadavg1: 110, cpus: 10 },
  };
  const result = evaluateVisualCapture(budgets, { preset: "cinematic", rows: [row] });
  expect(result.ok).toBe(false);
  expect(result.failures).toContain(
    "car-night-rain: p95 33.4 ms > 16.8 ms (host load 110 on 10 cores)",
  );
});

it("refuses an uncapped throughput probe as budget evidence", () => {
  const row = {
    name: "praca-overview",
    draws: 300,
    triangles: 1_000_000,
    fps: 120,
    frameTimeMs: { p95: 8, p99: 9, max: 10 },
    texturePolicyIssues: [],
  };
  const result = evaluateVisualCapture(budgets, {
    preset: "cinematic",
    uncapped: true,
    rows: [row],
  });
  expect(result.ok).toBe(false);
  expect(result.failures[0]).toMatch(/not budget evidence/);
});
