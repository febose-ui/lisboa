import { beforeAll, describe, expect, it } from "vitest";
import type { VehicleType } from "../../contracts";
import { createVehicleSystem } from "../../vehicles";
import { createSilentBus, initRapier } from "../../vehicles/test-support";
import { createFixtureClock, createFixtureRoadGraph } from "./fixtures";
import { createTrafficSystem } from "./system";
import type { TrafficObstacle } from "./types";

const STEP = 1 / 60;
let physics: Awaited<ReturnType<typeof initRapier>>;
beforeAll(async () => {
  physics = await initRapier();
});

/** A car with its nose against a house front, `turn` radians off its lane. */
function wedge(type: VehicleType, turn: number) {
  const wallX = 4.2;
  const world = new physics.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = STEP;
  world.createCollider(physics.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
  for (const side of [-1, 1])
    world.createCollider(
      physics.ColliderDesc.cuboid(0.5, 4, 200).setTranslation(side * (wallX + 0.5), 4, 0),
    );
  const vehicles = createVehicleSystem({ world, physics, events: createSilentBus() });
  const ends = [
    { x: 0, y: 0, z: 150 },
    { x: 0, y: 0, z: -150 },
  ] as const;
  const clock = createFixtureClock({ hour: 12 });
  const system = createTrafficSystem({
    graph: createFixtureRoadGraph({
      nodes: [
        { id: "a", position: ends[0] },
        { id: "b", position: ends[1] },
      ],
      edges: [
        {
          id: "street",
          from: "a",
          to: "b",
          points: ends,
          class: "residential",
          lanes: 2,
          oneway: "both",
          speedKph: 30,
          layer: 0,
          bridge: false,
          tunnel: false,
        },
      ],
      junctions: [],
      trafficLights: [],
    }),
    vehicles,
    clock,
    visible: () => true,
    config: { maxVehicles: 0, despawnRadiusM: 400 },
  });
  const id = system.spawn({ edgeId: "street", direction: "forward", distanceM: 100, type })!;
  const car = vehicles.get(id)!;
  const { x: hx, z: hz } = car.spec.halfExtents;
  const reach = hz * Math.abs(Math.sin(turn)) + hx * Math.abs(Math.cos(turn));
  car.reset({ x: Math.sign(-Math.sin(turn)) * (wallX - reach - 0.03), y: 0, z: 50 }, turn);
  const run = (seconds: number, obstacles: readonly TrafficObstacle[] = []) => {
    for (let i = 0; i < seconds / STEP; i++) {
      clock.tick(STEP);
      system.update(STEP, { x: 0, z: 40 }, obstacles);
      world.step();
    }
    return car.state;
  };
  return { run, car };
}

describe("a car knocked across the street", () => {
  it.each([
    ["hatchback", 90],
    ["van", -70],
    ["police", 45],
  ] as const)("backs a %s off the wall at %i degrees and drives on", (type, degrees) => {
    const { run } = wedge(type, (degrees * Math.PI) / 180);
    const { position, heading, speedMps } = run(20);
    expect(position.z).toBeLessThan(0);
    expect(Math.abs(heading)).toBeLessThan(0.1);
    expect(speedMps).toBeGreaterThan(5);
  });

  it("does not back into someone standing behind it", () => {
    const behind = {
      kind: "player" as const,
      position: { x: 1.7, y: 0, z: 50 },
      velocity: { x: 0, y: 0, z: 0 },
      halfWidth: 0.3,
      halfLength: 0.3,
    };
    const { run, car } = wedge("hatchback", Math.PI / 2);
    const { x } = car.state.position;
    run(12, [behind]);
    expect(Math.abs(car.state.position.x - x)).toBeLessThan(0.5);
    run(20);
    expect(car.state.speedMps).toBeGreaterThan(5);
  });
});
