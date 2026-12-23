import { expect, it } from "vitest";
import views from "./views.json";

it("keeps the fixed-view catalogue unique and reproducible", () => {
  const names = new Set(views.map((view) => view.name));
  expect(names.size).toBe(views.length);
  expect(names.size).toBeGreaterThanOrEqual(64);
  for (const view of views) {
    expect(view.hour).toBeGreaterThanOrEqual(0);
    expect(view.hour).toBeLessThan(24);
    expect(["clear", "fog", "haze", "rain", "storm"]).toContain(view.weather);
    if (view.kind === "scene") {
      expect(view.eye).toHaveLength(3);
      expect(view.look).toHaveLength(3);
      expect(view.eye).not.toEqual(view.look);
    } else expect(view.action).toBeTruthy();
  }
});

it("frames the wet hero car relative to its safe landing", () => {
  const car = views.find((view) => view.name === "car-night-rain");
  expect(car).toMatchObject({ kind: "scene", drive: true, carRelative: true, weather: "rain" });
  expect(Math.hypot(...car!.eye!)).toBeLessThan(6);
  expect(Math.hypot(...car!.look!)).toBeLessThan(1);
});
