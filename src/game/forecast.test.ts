import { describe, expect, it } from "vitest";
import { Group, Matrix4 } from "three";
import { weatherSpeedFactor } from "../ai/traffic/model";
import { createPedestrianBatch, createPlazaFixture, createPedestrianSystem } from "../ai/peds";
import { createUmbrellas } from "../stubs/lisbon-umbrellas";
import { vehicleSpec } from "../vehicles/specs";
import { createWipers } from "../vehicles/wipers";
import { resolveWeather } from "../world/env/weather";
import { cycleRate, forecast, fronts, weatherFootfall } from "./forecast";

describe("Lisbon weather fronts", () => {
  it("keeps the existing clock speed except for bounded QA time lapses", () => {
    for (const query of [
      "",
      "daySeconds=90",
      "qa=1&daySeconds=1",
      "qa=1&daySeconds=NaN",
      "qa=1&daySeconds=86401",
    ])
      expect(24 / cycleRate(new URLSearchParams(query))).toBe(2880);
    expect(24 / cycleRate(new URLSearchParams("qa=1&daySeconds=1800"))).toBeCloseTo(1800, 9);
  });
  it("blends continuously through changing kinds and successive days", () => {
    let previous = resolveWeather(forecast(0), 0, 0),
      maxJump = 0;
    const seen = new Set<string>();
    for (let i = 1; i <= 2000; i++) {
      const current = forecast(i / 2000);
      seen.add(current.front);
      const next = resolveWeather(current, previous.wetness, 1);
      for (const key of ["precipitation", "fog", "cloudCover"] as const)
        maxJump = Math.max(maxJump, Math.abs(next[key] - previous[key]));
      previous = next;
    }
    expect(seen).toEqual(new Set(Object.keys(fronts)));
    expect(maxJump).toBeLessThan(0.013);
    expect(forecast(1)).toEqual(forecast(0));
    expect(forecast(0.3, "clear").precipitation).toBe(0);
    expect(forecast(0.01, "storm").precipitation).toBe(1);
  });
  it("thins the square and slows traffic as a storm builds, then leaves puddles", () => {
    const dry = forecast(0),
      rain = forecast(0.23),
      storm = forecast(0.3);
    for (const response of [weatherFootfall, weatherSpeedFactor]) {
      expect(response(dry)).toBeGreaterThan(response(rain));
      expect(response(rain)).toBeGreaterThan(response(storm));
    }
    const wet = resolveWeather(storm, 0, 45);
    expect(wet.wetness).toBeGreaterThan(0.9);
    expect(resolveWeather(dry, wet.wetness, 30).wetness).toBeGreaterThan(0.7);
    expect(resolveWeather(forecast(0.66), 0, 1).fogDensity).toBeGreaterThan(wet.fogDensity);
  });
  it("attaches canopies to rendered people, skipping riders and packing up when dry", () => {
    const people = createPedestrianSystem({
      navData: createPlazaFixture().navData,
      maxPedestrians: 16,
    });
    const group = people.spawnCrowd(14);
    people.setRiding(group[1]!.state.id, true);
    const umbrellas = createUmbrellas(16);
    const batch = createPedestrianBatch(people, { capacity: 16, holdUmbrella: umbrellas.hold });
    umbrellas.begin(1);
    expect(batch.update().instances).toBe(13);
    umbrellas.end();
    expect(umbrellas.object.visible).toBe(true);
    const pose = batch.object3D.geometry.getAttribute("pedPose");
    let count = 0;
    for (let i = 0; i < 13; i++)
      if (pose.getY(i) < 0) {
        const person = new Matrix4(),
          canopy = new Matrix4();
        batch.object3D.getMatrixAt(i, person);
        umbrellas.object.getMatrixAt(count++, canopy);
        expect(canopy.equals(person)).toBe(true);
      }
    expect(count).toBe(umbrellas.object.count);
    umbrellas.begin(0);
    batch.update();
    umbrellas.end();
    expect(umbrellas.object.visible).toBe(false);
    expect(umbrellas.object.count).toBe(0);
    batch.dispose();
  });
  it("sweeps the hatchback front and rear screens, follows the car and excludes scooters", () => {
    const blades = createWipers();
    const vehicle = new Group();
    vehicle.position.set(45, 5, -100);
    function frame(seconds: number) {
      expect(blades.begin(seconds, 1)).toBe(true);
      blades.fit(vehicle, vehicleSpec("motorbike"));
      blades.fit(vehicle, vehicleSpec("hatchback"));
      blades.end();
      expect(blades.object.count).toBe(6);
      return [1, 3, 5].map((i) => {
        const matrix = new Matrix4();
        blades.object.getMatrixAt(i, matrix);
        expect(Math.abs(matrix.elements[12]! - 45)).toBeLessThan(0.85);
        return matrix;
      });
    }
    const start = frame(0),
      middle = frame(0.24);
    for (let i = 0; i < 3; i++) expect(start[i]!.equals(middle[i]!)).toBe(false);
    expect(blades.begin(0.3, 0)).toBe(false);
    expect(blades.object.visible).toBe(false);
  });
});
