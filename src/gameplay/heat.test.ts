import { describe, expect, it } from "vitest";
import { createDistrictHeat, heatTuning } from "./heat";

const byX = (point: { x: number }) => (point.x < 0 ? "baixa" : "alfama");

describe("district heat (R7 C10)", () => {
  it("presses harder in the Baixa and loses you faster in Alfama's alleys", () => {
    const baixa = heatTuning("baixa");
    const alfama = heatTuning("alfama");
    expect(baixa.crime).toBeGreaterThan(alfama.crime);
    expect(alfama.decay).toBeGreaterThan(baixa.decay);
    expect(alfama.cooloff).toBeLessThan(baixa.cooloff);
    expect(heatTuning("santos").crime).toBe(1);
  });

  it("remembers trouble in a district and lets it fade", () => {
    const heat = createDistrictHeat(byX);
    const first = heat.crime({ x: -10, z: 0 }, 0.2);
    const second = heat.crime({ x: -10, z: 0 }, 0.2);
    expect(second).toBeGreaterThan(first);
    expect(heat.notoriety("baixa")).toBeGreaterThan(0.5);
    expect(heat.notoriety("alfama")).toBe(0);
    expect(heat.tuning({ x: -1, z: 0 }).cooloff).toBeGreaterThan(heatTuning("baixa").cooloff);
    heat.step(700);
    expect(heat.notoriety("baixa")).toBe(0);
  });

  it("saves and restores notoriety", () => {
    const heat = createDistrictHeat(byX);
    heat.crime({ x: 5, z: 0 }, 0.3);
    const saved = heat.save();
    const restored = createDistrictHeat(byX, saved);
    expect(restored.notoriety("alfama")).toBeCloseTo(heat.notoriety("alfama"), 3);
    restored.restore({});
    expect(restored.notoriety("alfama")).toBe(0);
  });
});

describe("district heat in the save (R7 C10)", () => {
  it("keeps notoriety in an external store such as the save's stats", () => {
    const stats = new Map<string, number>();
    const store = {
      keys: () => [...stats.keys()].map((key) => key.slice(5)),
      get: (id: string) => stats.get(`heat:${id}`),
      set: (id: string, value: number | undefined) =>
        value === undefined ? stats.delete(`heat:${id}`) : stats.set(`heat:${id}`, value),
    };
    const heat = createDistrictHeat(byX, store);
    heat.crime({ x: -3, z: 0 }, 0.26);
    expect(stats.get("heat:baixa")).toBeCloseTo(0.416, 3);
    const reloaded = createDistrictHeat(byX, store);
    expect(reloaded.notoriety("baixa")).toBeCloseTo(0.416, 3);
    reloaded.step(10_000);
    expect(stats.size).toBe(0);
  });
});
