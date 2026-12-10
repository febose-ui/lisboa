import { describe, expect, it } from "vitest";
import { EngineModel } from "./engine-model";

const step = 1 / 60;

describe("EngineModel", () => {
  it("idles near 820 rpm and climbs monotonically through first gear", () => {
    const model = new EngineModel();
    const idle = model.update({ speedMps: 0, throttle: 0 }, step);
    expect(idle.gear).toBe(1);
    expect(idle.rpm).toBeGreaterThanOrEqual(800);
    expect(idle.rpm).toBeLessThan(900);

    let previous = idle.rpm;
    for (let speed = 0.5; speed <= 10; speed += 0.5) {
      const telemetry = model.update({ speedMps: speed, throttle: 0.6 }, step);
      expect(telemetry.gear).toBe(1);
      expect(telemetry.rpm).toBeGreaterThanOrEqual(previous - 0.5);
      previous = telemetry.rpm;
    }
    expect(previous).toBeGreaterThan(5000);
  });

  it("upshifts with hysteresis and drops revs instead of pinning them", () => {
    const model = new EngineModel();
    let beforeShift = model.update({ speedMps: 0, throttle: 1 }, step);
    for (let speed = 0.5; speed < 12; speed += 0.5) {
      beforeShift = model.update({ speedMps: speed, throttle: 1 }, step);
    }
    expect(beforeShift.gear).toBe(1);

    const shifted = model.update({ speedMps: 12.4, throttle: 1 }, step);
    expect(shifted.gear).toBe(2);
    expect(shifted.shifting).toBe(true);
    expect(shifted.rpm).toBeLessThan(beforeShift.rpm);

    const hovering = model.update({ speedMps: 11.6, throttle: 0.4 }, step);
    expect(hovering.gear).toBe(2);
    expect(hovering.shifting).toBe(false);

    const downshifted = model.update({ speedMps: 6.8, throttle: 0.2 }, step);
    expect(downshifted.gear).toBe(1);
    expect(downshifted.shifting).toBe(true);
  });

  it("does not oscillate when speed sits on a shift point", () => {
    const model = new EngineModel();
    for (let speed = 0; speed <= 21.5; speed += 0.5) {
      model.update({ speedMps: speed, throttle: 1 }, step);
    }
    const gear = model.update({ speedMps: 21.2, throttle: 0.5 }, step).gear;
    expect(gear).toBe(3);
    for (const speed of [20.86, 21.14, 20.98, 21.02]) {
      const telemetry = model.update({ speedMps: speed, throttle: 0.5 }, step);
      expect(telemetry.gear).toBe(3);
      expect(telemetry.shifting).toBe(false);
    }
  });

  it("maps reverse and top speed without leaving the rev range", () => {
    const reverse = new EngineModel().update({ speedMps: -6, throttle: 0.7 }, step);
    expect(reverse.gear).toBe(-1);
    expect(reverse.rpm).toBeGreaterThanOrEqual(820);
    expect(reverse.rpm).toBeLessThan(4000);

    const top = new EngineModel().update({ speedMps: 100, throttle: 1 }, step);
    expect(top.gear).toBe(6);
    expect(top.rpm).toBeGreaterThanOrEqual(6400);
    expect(top.rpm).toBeLessThanOrEqual(6650);
    expect(top.redline).toBe(true);
    expect(top.speedKph).toBe(360);
  });

  it("uses measured acceleration as load when no throttle is supplied", () => {
    const model = new EngineModel();
    let telemetry = model.update({ speedMps: 0 }, 0.1);
    for (let index = 1; index <= 6; index += 1) {
      telemetry = model.update({ speedMps: index * 0.5 }, 0.1);
    }
    expect(telemetry.load).toBeGreaterThan(0.5);
    const coasting = model.update({ speedMps: 3 }, 0.5);
    expect(coasting.load).toBeLessThan(telemetry.load);
  });
});
