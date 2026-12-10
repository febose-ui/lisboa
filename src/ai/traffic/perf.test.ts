import { describe, expect, it } from "vitest";
import { createTrafficFixture } from "./fixtures";
import { createTrafficSystem } from "./system";

const DT = 1 / 60;

interface BenchResult {
  readonly active: number;
  readonly target: number;
  readonly steps: number;
  readonly totalMs: number;
  readonly msPerUpdate: number;
}

function bench(maxVehicles: number): BenchResult {
  const fixture = createTrafficFixture("grid", { hour: 18 });
  const system = createTrafficSystem({
    graph: fixture.graph,
    vehicles: fixture.vehicles,
    clock: fixture.clock,
    seed: 4242,
    idPrefix: `bench-${maxVehicles}`,
    config: { maxVehicles },
  });
  for (let warmup = 0; warmup < 120; warmup += 1) {
    fixture.clock.tick(DT);
    system.update(DT, { x: 120, z: 120 });
  }

  const steps = 300;
  const start = performance.now();
  for (let index = 0; index < steps; index += 1) {
    fixture.clock.tick(DT);
    system.update(DT, { x: 120, z: 120 });
  }
  const totalMs = performance.now() - start;
  return {
    active: system.state.activeCount,
    target: system.state.targetCount,
    steps,
    totalMs,
    msPerUpdate: totalMs / steps,
  };
}

describe("traffic update cost", () => {
  it("reports milliseconds at two reasonable densities", () => {
    const light = bench(48);
    const heavy = bench(120);

    console.log(
      `traffic cpu: ${light.active} vehicles ${light.msPerUpdate.toFixed(3)} ms/update; ` +
        `${heavy.active} vehicles ${heavy.msPerUpdate.toFixed(3)} ms/update ` +
        `(${light.steps} updates each, fixture kinematics included)`,
    );

    expect(light.active).toBeGreaterThan(20);
    expect(heavy.active).toBeGreaterThan(60);
    expect(light.msPerUpdate).toBeLessThan(15);
    expect(heavy.msPerUpdate).toBeLessThan(30);
  }, 20_000);
});
