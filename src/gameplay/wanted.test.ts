import { describe, expect, it } from "vitest";
import { createWantedSystem, wantedLevelForHeat } from "./wanted";

describe("fictional wanted heat", () => {
  it("maps normalized heat onto five star levels", () => {
    expect(wantedLevelForHeat(0)).toBe(0);
    expect(wantedLevelForHeat(0.01)).toBe(1);
    expect(wantedLevelForHeat(0.2)).toBe(1);
    expect(wantedLevelForHeat(0.21)).toBe(2);
    expect(wantedLevelForHeat(0.4)).toBe(2);
    expect(wantedLevelForHeat(0.41)).toBe(3);
    expect(wantedLevelForHeat(0.61)).toBe(4);
    expect(wantedLevelForHeat(0.81)).toBe(5);
    expect(wantedLevelForHeat(1)).toBe(5);
    expect(wantedLevelForHeat(2)).toBe(5);
    expect(wantedLevelForHeat(Number.NaN)).toBe(0);
  });

  it("starts a pursuit, cools off and then evades to zero", () => {
    const wanted = createWantedSystem();
    expect(wanted.state).toEqual({
      heat: 0,
      secondsSinceCrime: 0,
      incidents: 0,
      level: 0,
      pursuit: false,
      evading: false,
    });

    expect(wanted.report("standard")).toMatchObject({
      heat: 0.22,
      level: 2,
      pursuit: true,
      evading: false,
      incidents: 1,
    });

    wanted.step(5);
    expect(wanted.state.heat).toBeCloseTo(0.22);
    expect(wanted.state.evading).toBe(false);

    wanted.step(1);
    expect(wanted.state.evading).toBe(true);
    expect(wanted.state.heat).toBeCloseTo(0.17);
    expect(wanted.state.level).toBe(1);

    wanted.step(10);
    expect(wanted.state).toMatchObject({ heat: 0, level: 0, pursuit: false, evading: false });
    expect(wanted.state.incidents).toBe(1);
  });

  it("caps heat at one and counts every reported crime", () => {
    const wanted = createWantedSystem();
    wanted.report(0.9);
    expect(wanted.state.heat).toBeCloseTo(0.9);
    wanted.report("major");
    expect(wanted.state).toMatchObject({ heat: 1, level: 5, incidents: 2 });
    wanted.report(2);
    expect(wanted.state).toMatchObject({ heat: 1, level: 5, incidents: 3 });
    wanted.report(0);
    expect(wanted.state.incidents).toBe(3);
    expect(wanted.report(-1).heat).toBe(1);
  });

  it("ignores invalid ticks and restores saved heat exactly", () => {
    const wanted = createWantedSystem();
    wanted.report("serious");
    wanted.step(3);
    const saved = wanted.save();
    expect(wanted.step(Number.NaN)).toEqual(wanted.state);
    expect(wanted.step(-5)).toEqual(wanted.state);

    const restored = createWantedSystem();
    restored.restore(saved);
    expect(restored.state).toEqual(wanted.state);
    expect(restored.save()).toEqual(saved);

    (saved as { heat: number }).heat = 0;
    expect(restored.state.heat).toBeCloseTo(0.45);
    expect(wanted.clear()).toMatchObject({ heat: 0, pursuit: false, incidents: 1 });
  });

  it("can start from a saved state with a custom cool-off", () => {
    const wanted = createWantedSystem({
      cooloffSeconds: 2,
      decayPerSecond: 0.25,
      initial: { heat: 0.5, secondsSinceCrime: 0, incidents: 4 },
    });
    expect(wanted.state).toMatchObject({ heat: 0.5, level: 3, pursuit: true });
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0.5);
    expect(wanted.state.evading).toBe(false);
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0.25);
    expect(wanted.state.evading).toBe(true);
    wanted.step(1);
    expect(wanted.state.heat).toBeCloseTo(0);
    expect(wanted.state.incidents).toBe(4);
  });
});
