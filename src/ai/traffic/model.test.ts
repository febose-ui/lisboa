import { describe, expect, it } from "vitest";
import type { RoadEdge } from "../../contracts";
import {
  cruiseSpeedMps,
  densityForTimeOfDay,
  followingSpeedMps,
  stopSpeedMps,
  targetVehicleCount,
  weatherSpeedFactor,
  wrapAngle,
} from "./model";

function edge(overrides: Partial<RoadEdge> = {}): RoadEdge {
  return {
    id: "model:edge",
    from: "a",
    to: "b",
    points: [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: -100 },
    ],
    class: "secondary",
    lanes: 2,
    oneway: "both",
    speedKph: 0,
    layer: 0,
    bridge: false,
    tunnel: false,
    ...overrides,
  };
}

describe("traffic model", () => {
  it("caps speed by class and scales by vehicle type", () => {
    expect(cruiseSpeedMps(edge({ class: "motorway", speedKph: 0 }), "hatchback")).toBeCloseTo(
      110 / 3.6,
      6,
    );
    expect(cruiseSpeedMps(edge({ class: "residential", speedKph: 60 }), "hatchback")).toBeCloseTo(
      30 / 3.6,
      6,
    );
    expect(cruiseSpeedMps(edge({ class: "tertiary" }), "bus")).toBeLessThan(
      cruiseSpeedMps(edge({ class: "tertiary" }), "motorbike"),
    );
    expect(cruiseSpeedMps(edge({ class: "pedestrian" }), "hatchback")).toBe(0);
  });

  it("reduces speed with rain and fog but keeps a floor", () => {
    const clear = { kind: "clear" as const, cloudCover: 0, precipitation: 0, fog: 0 };
    const storm = { kind: "rain" as const, cloudCover: 1, precipitation: 1, fog: 1 };
    expect(weatherSpeedFactor(clear)).toBe(1);
    expect(weatherSpeedFactor(storm)).toBeCloseTo(0.76, 6);
  });

  it("has morning and evening peaks above the night floor", () => {
    expect(densityForTimeOfDay(18)).toBe(1);
    expect(densityForTimeOfDay(8)).toBeGreaterThan(0.85);
    expect(densityForTimeOfDay(3)).toBeLessThan(0.2);
    expect(densityForTimeOfDay(8)).toBeGreaterThan(densityForTimeOfDay(3));
    expect(densityForTimeOfDay(-4)).toBe(densityForTimeOfDay(0));
    expect(densityForTimeOfDay(30)).toBe(densityForTimeOfDay(24));
    expect(targetVehicleCount(18, 40)).toBe(40);
    expect(targetVehicleCount(3, 40)).toBeLessThan(8);
  });

  it("bounds following and stopping speeds", () => {
    expect(stopSpeedMps(0, 3)).toBe(0);
    expect(stopSpeedMps(10, 3)).toBeCloseTo(Math.sqrt(60), 6);
    expect(followingSpeedMps(0, 3)).toBe(0);
    expect(followingSpeedMps(10, 3)).toBeCloseTo(Math.sqrt(60), 6);
  });

  it("wraps heading error into [-pi, pi]", () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI * 2)).toBeCloseTo(0, 6);
    expect(Math.abs(wrapAngle(Math.PI))).toBeCloseTo(Math.PI, 6);
    expect(wrapAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2, 6);
  });
});
