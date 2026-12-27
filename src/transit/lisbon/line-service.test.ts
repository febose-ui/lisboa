import { describe, expect, it } from "vitest";
import { createLineService, polylinePath, type LineCar } from "./line-service";

// A straight 600 m line running south (+Z) with three stations.
const path = polylinePath([
  { x: 0, z: 0 },
  { x: 0, z: 300 },
  { x: 0, z: 600 },
]);
const stations = [
  { id: "a", name: "A", distance: 0 },
  { id: "b", name: "B", distance: 300 },
  { id: "c", name: "C", distance: 600 },
];

function run(service: ReturnType<typeof createLineService>, seconds: number, obstacles = []) {
  for (let t = 0; t < seconds; t += 0.05) service.step(0.05, obstacles);
}

describe("line service", () => {
  it("accepts an empty alignment without throwing", () => {
    const empty = polylinePath([]);
    expect(empty.length).toBe(0);
    expect(empty.at(0)).toEqual({ x: 0, z: 0, tx: 0, tz: 0 });
    expect(empty.at(25)).toEqual({ x: 0, z: 0, tx: 0, tz: 0 });
  });

  it("handles trailing duplicate vertices and non-finite distances", () => {
    const duplicated = polylinePath([
      { x: 0, z: 0 },
      { x: 10, z: 0 },
      { x: 10, z: 0 },
    ]);
    expect(duplicated.length).toBeCloseTo(10, 6);
    expect(duplicated.at(10)).toEqual({ x: 10, z: 0, tx: 1, tz: 0 });
    expect(duplicated.at(Number.NaN)).toEqual({ x: 0, z: 0, tx: 1, tz: 0 });
    expect(duplicated.at(Number.POSITIVE_INFINITY)).toEqual({ x: 10, z: 0, tx: 1, tz: 0 });
  });

  it("reverses at a terminus even when the terminal dwell is zero", () => {
    const service = createLineService({
      path,
      stations: [stations[0]!, stations[2]!],
      cars: [{ id: "t", distance: 580, direction: 1 }],
      cruiseMps: 8,
      dwellSeconds: 2,
      terminalDwellSeconds: 0,
    });
    const car = service.cars[0]!;
    let reached = false;
    let reversed = false;
    for (let t = 0; t < 20; t += 0.05) {
      service.step(0.05);
      if (car.distance >= 599.5) reached = true;
      if (reached && car.direction === -1) {
        reversed = true;
        break;
      }
    }
    expect(reversed).toBe(true);
    const at = car.distance;
    for (let t = 0; t < 5; t += 0.05) service.step(0.05);
    expect(car.distance).toBeLessThan(at - 5);
  });

  it("serves every station, dwells and reverses at the terminus", () => {
    const service = createLineService({
      path,
      stations,
      cars: [{ id: "t1", distance: 10, direction: 1 }],
      cruiseMps: 8,
      dwellSeconds: 5,
      terminalDwellSeconds: 8,
    });
    const car = service.cars[0]!;
    const served: string[] = [];
    let direction = car.direction;
    const reversed: number[] = [];
    for (let t = 0; t < 400; t += 0.05) {
      service.step(0.05);
      if (car.station && served.at(-1) !== car.station.id) served.push(car.station.id);
      if (car.direction !== direction) {
        reversed.push(car.distance);
        direction = car.direction;
      }
    }
    expect(served.slice(0, 4)).toEqual(["b", "c", "b", "a"]);
    expect(reversed[0]).toBeCloseTo(600, 1);
    expect(car.speed).toBeLessThanOrEqual(8);
  });

  it("brakes for an obstacle on the track and rings the bell, then carries on", () => {
    const service = createLineService({
      path,
      stations,
      cars: [{ id: "t1", distance: 20, direction: 1 }],
      cruiseMps: 8,
      stopGap: 7,
    });
    const car = service.cars[0]!;
    const parked = [{ x: 0, z: 150 }];
    run(service, 60, parked as never);
    expect(car.speed).toBe(0);
    expect(car.blocked).toBe(true);
    expect(car.z).toBeLessThan(150 - 6);
    expect(car.z).toBeGreaterThan(150 - 12);
    expect(car.bells).toBeGreaterThan(3);
    run(service, 40);
    expect(car.z).toBeGreaterThan(150);
  });

  it("ignores things beside the track", () => {
    const service = createLineService({
      path,
      stations,
      cars: [{ id: "t1", distance: 20, direction: 1 }],
      cruiseMps: 8,
    });
    run(service, 30, [{ x: 4, z: 150 }] as never);
    expect(service.cars[0]!.z).toBeGreaterThan(150);
    expect(service.cars[0]!.bells).toBe(0);
  });

  it("keeps same-direction cars apart and lets opposite cars pass", () => {
    const service = createLineService({
      path,
      stations: [stations[0]!, stations[2]!],
      cars: [
        { id: "lead", distance: 100, direction: 1 },
        { id: "follow", distance: 60, direction: 1 },
        { id: "oncoming", distance: 580, direction: -1 },
      ],
      cruiseMps: 8,
      laneOffset: 1.6,
    });
    const [lead, follow, oncoming] = service.cars as [LineCar, LineCar, LineCar];
    let minGap = Infinity;
    for (let t = 0; t < 60; t += 0.05) {
      service.step(0.05);
      minGap = Math.min(minGap, lead.distance - follow.distance);
    }
    expect(minGap).toBeGreaterThan(7);
    expect(oncoming.distance).toBeLessThan(200);
    // Opposite lanes sit on either side of the centreline.
    expect(Math.sign(lead.x)).toBe(-Math.sign(oncoming.x));
  });

  it("keeps each shuttle car on its own lane when it turns back", () => {
    const service = createLineService({
      path,
      stations: [stations[0]!, stations[2]!],
      cars: [
        { id: "up", distance: 0, direction: 1 },
        { id: "down", distance: 600, direction: -1 },
      ],
      cruiseMps: 8,
      dwellSeconds: 2,
      terminalDwellSeconds: 2,
      laneOffset: 2,
    });
    const [up, down] = service.cars as [LineCar, LineCar];
    const sides = { up: Math.sign(up.x), down: Math.sign(down.x) };
    expect(Math.abs(up.x)).toBeCloseTo(2, 5);
    expect(Math.abs(down.x)).toBeCloseTo(2, 5);
    expect(sides.up).toBe(-sides.down);
    let reversals = 0;
    for (let t = 0, last = up.direction; t < 500; t += 0.05) {
      const before = { x: up.x, z: up.z, downX: down.x };
      service.step(0.05);
      if (up.direction !== last) {
        reversals++;
        last = up.direction;
      }
      // No sideways hop at the termini: the car stays on its own rail.
      expect(Math.abs(up.x - before.x)).toBeLessThan(0.2);
      expect(Math.abs(down.x - before.downX)).toBeLessThan(0.2);
      expect(Math.sign(up.x)).toBe(sides.up);
      expect(Math.sign(down.x)).toBe(sides.down);
      expect(Math.abs(up.x)).toBeCloseTo(2, 5);
      expect(Math.abs(down.x)).toBeCloseTo(2, 5);
    }
    expect(reversals).toBeGreaterThan(2);
  });

  it("is deterministic", () => {
    const make = () =>
      createLineService({
        path,
        stations,
        cars: [{ id: "t1", distance: 0, direction: 1 }],
        cruiseMps: 7,
      });
    const a = make();
    const b = make();
    run(a, 120);
    run(b, 120);
    expect(a.cars[0]!.distance).toBe(b.cars[0]!.distance);
  });

  it("runs a closed loop through repeated stop names and dwells longer at termini", () => {
    // 400 m square loop: out along the top, back along the bottom.
    const square = polylinePath([
      { x: 0, z: 0 },
      { x: 100, z: 0 },
      { x: 100, z: 100 },
      { x: 0, z: 100 },
      { x: 0, z: 0 },
    ]);
    const service = createLineService({
      path: square,
      loop: true,
      stations: [
        { id: "west", name: "West", distance: 0, terminal: true },
        { id: "mid", name: "Middle", distance: 50 },
        { id: "east", name: "East", distance: 150, terminal: true },
        { id: "mid", name: "Middle", distance: 250 },
      ],
      cars: [{ id: "t", distance: 5, direction: 1 }],
      cruiseMps: 8,
      dwellSeconds: 4,
      terminalDwellSeconds: 12,
    });
    const car = service.cars[0]!;
    const served: string[] = [];
    const dwells = new Map<number, number>();
    for (let t = 0; t < 300; t += 0.05) {
      service.step(0.05);
      if (car.station) {
        const key = car.station.distance;
        if (!dwells.has(key) || served.at(-1) !== `${car.station.id}@${key}`)
          served.push(`${car.station.id}@${key}`);
        dwells.set(key, Math.max(dwells.get(key) ?? 0, car.dwell));
      }
    }
    expect(served.slice(0, 5)).toEqual(["mid@50", "east@150", "mid@250", "west@0", "mid@50"]);
    expect(dwells.get(150)!).toBeGreaterThan(10);
    expect(dwells.get(50)!).toBeLessThan(5);
    expect(car.direction).toBe(1);
  });

  it("waits for traffic, then creeps through it instead of deadlocking", () => {
    const service = createLineService({
      path,
      stations,
      cars: [{ id: "t1", distance: 20, direction: 1 }],
      cruiseMps: 8,
    });
    const car = service.cars[0]!;
    const stuckTraffic = [{ x: 0, z: 150 }];
    for (let t = 0; t < 25; t += 0.05) service.step(0.05, [], stuckTraffic);
    const held = car.distance;
    expect(car.bells).toBeGreaterThan(0);
    for (let t = 0; t < 20; t += 0.05) service.step(0.05, [], stuckTraffic);
    expect(car.distance).toBeGreaterThan(held + 10);
    // The player (a hard obstacle) is never pushed through.
    const blocked = createLineService({
      path,
      stations,
      cars: [{ id: "t2", distance: 20, direction: 1 }],
      cruiseMps: 8,
    });
    for (let t = 0; t < 60; t += 0.05) blocked.step(0.05, [{ x: 0, z: 150 }]);
    expect(blocked.cars[0]!.z).toBeLessThan(150 - 6);
  });
});

describe("driving a tram from the cab", () => {
  const straight = polylinePath([
    { x: 0, z: 0 },
    { x: 0, z: -1000 },
  ]);
  const make = () =>
    createLineService({
      path: straight,
      stations: [
        { id: "a", name: "A", distance: 0 },
        { id: "b", name: "B", distance: 300 },
        { id: "c", name: "C", distance: 900 },
      ],
      cars: [{ id: "t", distance: 0, direction: 1 }],
      cruiseMps: 6.5,
      laneOffset: 0,
    });

  it("follows the driver's throttle and opens the doors where they stop", () => {
    const service = make();
    const car = service.cars[0]! as LineCar;
    car.manual = 1;
    for (let i = 0; i < 600; i++) service.step(0.1);
    expect(car.speed).toBeGreaterThan(6.5); // faster than the timetable's cruise
    expect(car.speed).toBeLessThanOrEqual(6.5 * 1.3 + 1e-6);
    // Run on past B, stop short of C, then creep up to the platform.
    for (let i = 0; i < 2000 && car.distance < 870; i++) service.step(0.1);
    car.manual = -1;
    for (let i = 0; i < 100 && car.speed > 0; i++) service.step(0.1);
    expect(car.speed).toBe(0);
    car.manual = 0.3;
    for (let i = 0; i < 2000 && car.distance < 897; i++) service.step(0.1);
    car.manual = -1;
    for (let i = 0; i < 50; i++) service.step(0.1);
    expect(car.station?.id).toBe("c");
    expect(car.doorOpen).toBe(true);
  });

  it("treats S as a brake only and opens doors only at a platform", () => {
    const service = make();
    const car = service.cars[0]!;
    car.manual = 1;
    while (car.distance < 120) service.step(0.1);
    car.manual = -1;
    for (let i = 0; i < 200; i++) service.step(0.1);
    expect(car.speed).toBe(0);
    expect(car.distance).toBeGreaterThan(110);
    expect(car.distance).toBeLessThan(200);
    expect(car.station).toBeUndefined();
    expect(car.doorOpen).toBe(false);
  });

  it("keeps the safety interlock: the cab cannot run into the player", () => {
    const service = make();
    const car = service.cars[0]! as LineCar;
    car.manual = 1;
    const player = { x: 0, z: -200 };
    for (let i = 0; i < 900; i++) service.step(0.1, [player]);
    expect(car.distance).toBeLessThan(200);
    expect(200 - car.distance).toBeGreaterThan(5);
    expect(car.speed).toBeLessThan(0.1);
  });

  it("lets the cab nudge past a stopped car after a wait, but never past the player", () => {
    const drive = (firm: boolean) => {
      const service = createLineService({
        path,
        stations,
        cars: [{ id: "t", distance: 100, direction: 1 }],
        cruiseMps: 8,
      });
      const car = service.cars[0]!;
      const blocker = [{ x: 0, z: 140 }];
      car.manual = 1;
      const trace: number[] = [];
      for (let t = 0; t < 40; t += 0.05) {
        if (firm) service.step(0.05, blocker);
        else service.step(0.05, [], blocker);
        trace.push(car.distance);
      }
      return trace;
    };
    const past = drive(false);
    expect(past[180]).toBeLessThan(134);
    expect(past.at(-1)).toBeGreaterThan(150);
    expect(drive(true).at(-1)).toBeLessThan(134);
  });

  it("waits for occupied single track even with full cab power", () => {
    const service = createLineService({
      path: straight,
      loop: true,
      cruiseMps: 6.5,
      stations: [
        { id: "a", name: "A", distance: 0 },
        { id: "b", name: "B", distance: 600 },
      ],
      cars: [
        { id: "driver", distance: 50, direction: 1 },
        { id: "rival", distance: 510, direction: 1 },
      ],
      blocks: [{ start: 100, end: 160, otherStart: 500, otherEnd: 560 }],
    });
    const driver = service.cars[0]!,
      rival = service.cars[1]!;
    driver.manual = 1;
    rival.manual = 0;
    for (let i = 0; i < 300; i++) service.step(0.1);
    expect(driver.distance).toBeLessThan(100);
    expect(driver.speed).toBeLessThan(0.1);
    rival.manual = 1;
    for (let i = 0; i < 250; i++) service.step(0.1);
    expect(driver.distance).toBeGreaterThan(160);
  });

  it("closes the doors and clears the stop when the cab hands back to the timetable", () => {
    const service = make();
    const car = service.cars[0]!;
    car.manual = 0;
    service.step(0.05);
    expect(car.station?.id).toBe("a");
    expect(car.doorOpen).toBe(true);
    car.manual = undefined;
    // The tram departs, then stops mid-track behind a hard obstacle.
    const blocked = { x: 0, z: -100 };
    for (let i = 0; i < 600; i++) service.step(0.05, [blocked]);
    expect(car.distance).toBeGreaterThan(50);
    expect(car.distance).toBeLessThan(100);
    expect(car.speed).toBeLessThan(0.2);
    expect(car.station).toBeUndefined();
    expect(car.doorOpen).toBe(false);
  });

  it("hands back to the timetable, which carries on to the next stop", () => {
    const service = make();
    const car = service.cars[0]! as LineCar;
    car.manual = 1;
    for (let i = 0; i < 2000 && car.distance < 120; i++) service.step(0.1);
    car.manual = undefined;
    for (let i = 0; i < 900 && car.station?.id !== "b"; i++) service.step(0.1);
    expect(car.station?.id).toBe("b");
  });
});
