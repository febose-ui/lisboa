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
