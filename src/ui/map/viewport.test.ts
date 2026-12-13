import { expect, it } from "vitest";
import {
  createMapScale,
  fitScale,
  clampCenter,
  niceScaleDistance,
  worldPoint,
  coast,
} from "./viewport";
import { navigationRadius } from "../minimap/navigation";
it("fits the full map with margin, and limits dragging outside the bounds", () => {
  const bounds = { minX: -100, minZ: -50, maxX: 100, maxZ: 50 };
  expect(fitScale(bounds, 236, 190)).toBeCloseTo(1);
  expect(clampCenter(bounds, { x: 999, z: -999 })).toEqual({ x: 210, z: -125 });
  expect(worldPoint({ x: 1, z: 2 }, 2, 80, 40, 100, 100)).toEqual({ x: 16, z: -3 });
  expect(niceScaleDistance(0.5)).toBe(250);
});
it("integrates coast displacement consistently between refresh rates", () => {
  const velocity = { x: 100, z: -30 };
  const a = coast(velocity, 1 / 120),
    b = coast(a.velocity, 1 / 120),
    both = coast(velocity, 1 / 60);
  expect(a.offset.x + b.offset.x).toBeCloseTo(both.offset.x, 8);
  expect(b.velocity.z).toBeCloseTo(both.velocity.z, 8);
  expect(coast(velocity, 2).velocity.x).toBeLessThan(0.001);
});
it("holds walking zoom and widens the radius progressively in either direction", () => {
  expect(navigationRadius(150, 1.9)).toBe(150);
  expect(navigationRadius(150, -13.5)).toBe(225);
  expect(navigationRadius(150, 13.5)).toBe(225);
  expect(navigationRadius(150, 99)).toBe(300);
});

it("retains relative zoom when a short landscape map rotates to portrait", () => {
  const bounds = { minX: -1200, maxX: 500, minZ: -700, maxZ: 200 };
  const scale = createMapScale(bounds);
  expect(scale.ready).toBe(false);
  scale.resize(844, 150);
  scale.value *= 3;
  scale.resize(390, 640);
  expect(scale.value).toBeCloseTo(fitScale(bounds, 390, 640) * 3);
  scale.resize(390, 640, true);
  expect(scale.value).toBeCloseTo(fitScale(bounds, 390, 640));
});
