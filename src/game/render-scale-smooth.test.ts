import { describe, expect, it } from "vitest";
import { createGpuScaleController, scenePixels, quantizeRenderScale } from "./render-scale-smooth";

describe("smooth render scale", () => {
  it("quantizes to five-percent steps inside the supported range", () => {
    expect(quantizeRenderScale(0.973)).toBeCloseTo(0.95);
    expect(quantizeRenderScale(0.1)).toBe(0.6);
    expect(quantizeRenderScale(1.2)).toBe(1);
  });

  it("steps only once when pressure crosses the GPU observation window", () => {
    const scale = createGpuScaleController();
    for (let i = 0; i < 10; i++) expect(scale.sample(16.7, 15, 12)).toBe(1);
    expect(scale.sample(16.7, 15, 12)).toBe(0.95);
  });
  it("requires contiguous headroom even after the clock source changes", () => {
    const scale = createGpuScaleController();
    scale.reset(1, 0.7);
    for (let i = 0; i < 13; i++) scale.sample(16.7, 6, 12);
    scale.sample(16.7, null, 12);
    expect(scale.sample(16.7, 6, 12)).toBe(0.7);
    for (let i = 0; i < 13; i++) scale.sample(16.7, 6, 12);
    expect(scale.current).toBe(0.75);
  });
  it("preserves an explicit scale while paused and rejects invalid intervals", () => {
    const scale = createGpuScaleController();
    scale.reset(1, 0.7);
    for (let i = 0; i < 60; i++) expect(scale.sample(40, 20, 12, true)).toBe(0.7);
    expect(scale.sample(NaN, 20, 12)).toBe(0.7);
  });
  it("rounds fractional target dimensions to the nearest physical pixel", () => {
    expect(scenePixels(2048, 0.7 / 0.8)).toBe(1792);
    expect(scenePixels(1152, 0.7 / 0.8)).toBe(1008);
    expect(scenePixels(1, 0.2)).toBe(1);
  });
});

it("avoids oscillating near the GPU budget and recovers from the minimum within two seconds", () => {
  const controller = createGpuScaleController();
  for (let i = 0; i < 120; i++) expect(controller.sample(16.66, i % 2 ? 12 : 13, 12.5)).toBe(1);
  for (let i = 0; i < 120; i++) controller.sample(16.66, 18, 12.5);
  expect(controller.sample(16.66, 18, 12.5)).toBe(0.6);
  for (let i = 0; i < 120; i++) controller.sample(16.66, 7, 12.5);
  expect(controller.sample(16.66, 7, 12.5)).toBe(1);
});
it("holds while paused and falls back to sustained frame pacing when timing is unavailable", () => {
  const controller = createGpuScaleController();
  for (let i = 0; i < 40; i++) expect(controller.sample(34, null, 9, true)).toBe(1);
  // A burst of late frames inside an otherwise smooth second is not load.
  for (let i = 0; i < 6; i++) controller.sample(33, null, 9);
  for (let i = 0; i < 60; i++) expect(controller.sample(16.7, null, 9)).toBe(1);
  // A second where most frames are late steps down once, then settles.
  for (let i = 0; i < 31; i++) controller.sample(33.4, null, 9);
  expect(controller.sample(33.4, null, 9)).toBe(0.95);
  for (let i = 0; i < 40; i++) expect(controller.sample(33.4, null, 9)).toBe(0.95);
  controller.reset();
  expect(controller.sample(60, NaN, 9)).toBe(1);
});

it("restores resolution only after several calm pacing windows", () => {
  const controller = createGpuScaleController();
  for (let i = 0; i < 31; i++) controller.sample(33.4, null, 9);
  expect(controller.sample(33.4, null, 9)).toBe(0.95);
  // Settle (1.5 s) plus two calm windows is not enough.
  for (let i = 0; i < Math.ceil(3500 / 16.7); i++) controller.sample(16.7, null, 9);
  expect(controller.sample(16.7, null, 9)).toBe(0.95);
  for (let i = 0; i < Math.ceil(1100 / 16.7); i++) controller.sample(16.7, null, 9);
  expect(controller.sample(16.7, null, 9)).toBe(1);
});

it("steps in absolute five percent increments, without multiplying the floor by the preset", () => {
  const controller = createGpuScaleController(0.8);
  expect(controller.current).toBe(0.8);
  expect(controller.relativeScale).toBe(1);
  for (let i = 0; i < 11; i++) controller.sample(16.7, 18, 14);
  expect(controller.current).toBe(0.75);
  for (let i = 0; i < 110; i++) controller.sample(16.7, 18, 14);
  expect(controller.current).toBe(0.6);
  expect(controller.relativeScale).toBeCloseTo(0.75);
  controller.reset(0.9, controller.current);
  expect(controller.current).toBe(0.6);
  for (let i = 0; i < 120; i++) controller.sample(16.7, 6, 14);
  expect(controller.current).toBe(0.9);
  expect(controller.relativeScale).toBe(1);
  controller.reset(0.8);
  expect(controller.current).toBe(0.8);
});
