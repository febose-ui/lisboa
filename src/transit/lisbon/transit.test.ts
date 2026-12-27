import * as THREE from "three";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { TerrainSampler } from "../../contracts";
import { createLisbonTransit, TRAM_28E } from "./index";
import { createLineService, polylinePath } from "./line-service";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));

const terrain = { getHeightAt: () => 0 } as unknown as TerrainSampler;
const scene = new THREE.Scene();
const transit = createLisbonTransit(scene, terrain);

afterAll(() => {
  transit.dispose();
});

describe("transit in the street for AI traffic", () => {
  it("reports trams and both funiculars with their whole footprint, and no ferries", () => {
    const at = transit.lines.find(({ key }) => key === "lavra")!.vehicles[0]!.car;
    transit.update(0, { x: at.x, y: 0, z: at.z }, []);
    const cars = transit.funicularVehicles();
    // Glória and Lavra stand within sight of each other: two cars each.
    expect(cars.map(({ id }) => id).sort()).toEqual(["gloria-1", "gloria-2", "lavra-1", "lavra-2"]);
    expect(transit.streetVehicles(false)).toHaveLength(6);
    for (const car of [...cars, ...transit.streetVehicles(false)]) {
      expect(car.kind).toBe("tram");
      expect(car.halfLength).toBeGreaterThan(4);
      expect(car.halfWidth).toBeGreaterThan(1);
      expect(Number.isFinite(car.heading)).toBe(true);
    }
  });
});

describe("Tram 28E real route", () => {
  it("runs the mapped 28E route relations through their mapped stops", () => {
    const path = polylinePath(TRAM_28E.points);
    expect(path.length).toBeCloseTo(TRAM_28E.length, 0);
    expect(path.length).toBeGreaterThan(14300);
    expect(path.length).toBeLessThan(14500);
    // The loop closes on itself at Prazeres.
    const first = TRAM_28E.points[0]!;
    const last = TRAM_28E.points.at(-1)!;
    expect(Math.hypot(first.x - last.x, first.z - last.z)).toBeLessThan(0.1);
    const stations = TRAM_28E.stations;
    // 37 stops out from Prazeres to Martim Moniz and 34 back, together.
    expect(stations).toHaveLength(69);
    expect(stations[0]!.name).toBe("Campo de Ourique (Prazeres)");
    expect(stations.filter((station) => station.terminal).map((station) => station.name)).toEqual([
      "Campo de Ourique (Prazeres)",
      "Martim Moniz",
    ]);
    const names = stations.map((station) => station.name);
    // The mapped runs call at every stop on their streets, not only the
    // main sights: Sapadores and the Anjos loop, Santa Luzia, the Baixa and
    // the Estrela hill.
    for (const name of [
      "Rua da Palma",
      "Igreja dos Anjos",
      "Sapadores",
      "Rua da Graça",
      "Graça",
      "Voz do Operário",
      "Calçada de São Vicente",
      "Miradouro de Santa Luzia",
      "Limoeiro",
      "Igreja de Santa Maria Madalena",
      "Rua Vítor Cordon",
      "Chiado",
      "Calhariz (Bica)",
      "Santa Catarina",
      "Calçada do Combro",
      "Rua dos Poiais de São Bento",
      "Estrela (Basílica)",
      "Rua Saraiva de Carvalho",
      "Igreja do Santo Condestável",
    ])
      expect(names).toContain(name);
    // Running order is strictly along the loop, between the termini.
    for (let i = 1; i < stations.length; i++)
      expect(stations[i]!.distance).toBeGreaterThan(stations[i - 1]!.distance);
    expect(stations.at(-1)!.distance).toBeLessThan(TRAM_28E.length);
    // No hairpins or wrong-way backtracks: the mapped running lines turn
    // smoothly through the city.
    let sharpest = 0;
    for (let i = 1; i < TRAM_28E.points.length - 1; i++) {
      const a = TRAM_28E.points[i - 1]!;
      const b = TRAM_28E.points[i]!;
      const c = TRAM_28E.points[i + 1]!;
      const before = Math.atan2(b.x - a.x, b.z - a.z);
      const after = Math.atan2(c.x - b.x, c.z - b.z);
      let turn = Math.abs(after - before);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      sharpest = Math.max(sharpest, turn);
    }
    expect(sharpest).toBeLessThan((120 * Math.PI) / 180);
  });

  it("serves every stop on the loop without a car getting stuck", () => {
    const path = polylinePath(TRAM_28E.points);
    const service = createLineService({
      path,
      loop: true,
      stations: TRAM_28E.stations,
      cars: [0, 0.17, 0.34, 0.5, 0.67, 0.84].map((f, i) => ({
        id: `28e-${i + 1}`,
        distance: path.length * f,
        direction: 1 as const,
      })),
      cruiseMps: 6.5,
      accelMps2: 0.9,
      decelMps2: 1.5,
      dwellSeconds: 10,
      terminalDwellSeconds: 25,
      laneOffset: 0,
      trackHalfWidth: 1.6,
      stopGap: 6.7,
    });
    const car = service.cars[0]!;
    const served = new Set<number>();
    let stuck = 0;
    let worstStuck = 0;
    for (let elapsed = 0; elapsed < 7200; elapsed += 1 / 30) {
      service.step(1 / 30, [], []);
      for (const candidate of service.cars) {
        if (candidate.station) served.add(candidate.station.distance);
        if (candidate.speed < 0.05 && !candidate.station) {
          stuck += 1 / 30;
          worstStuck = Math.max(worstStuck, stuck);
        } else if (candidate === car) stuck = 0;
      }
    }
    expect(served.size).toBe(TRAM_28E.stations.length);
    expect(worstStuck).toBeLessThan(0.2);
    expect(service.cars.every((candidate) => candidate.bells === 0)).toBe(true);
  });
});

describe("transit boarding, alighting and ferries", () => {
  it("only boards a car with its doors open at a station", () => {
    const fresh = new THREE.Scene();
    const t = createLisbonTransit(fresh, terrain);
    try {
      const gloria = t.lines.find((line) => line.key === "gloria")!;
      const car = gloria.vehicles[0]!.car;
      const focus = () => ({ x: car.x, y: 0, z: car.z });
      t.update(1 / 30, focus(), []);
      expect(car.doorOpen).toBe(true);
      expect(t.boardable({ x: car.x, z: car.z })?.label).toBe(
        "Elevador da Glória → São Pedro de Alcântara",
      );
      // Once the car pulls away the doors close and boarding is over.
      for (let elapsed = 0; elapsed < 40 && car.speed < 1; elapsed += 1 / 30)
        t.update(1 / 30, focus(), []);
      expect(car.speed).toBeGreaterThan(0.3);
      expect(t.boardable({ x: car.x, z: car.z })).toBeUndefined();
    } finally {
      t.dispose();
    }
  });

  it("does not offer or allow a way off a tram held up between stops", () => {
    const t = createLisbonTransit(new THREE.Scene(), terrain);
    const car = t.lines[0]!.vehicles[0]!.car;
    const path = polylinePath(TRAM_28E.points);
    const blocked = path.at(120);
    const focus = { x: blocked.x, y: 0, z: blocked.z };
    expect(t.boardable({ x: car.x, z: car.z })?.board()).toBeDefined();
    for (let step = 0; step < 1200; step++) t.update(1 / 20, focus, [blocked]);
    expect(car.speed).toBe(0);
    expect(car.station).toBeUndefined();
    expect(t.ride()?.canAlight).toBe(false);
    expect(t.ride()?.alight()).toBeUndefined();
    expect(t.boardable({ x: car.x, z: car.z })).toBeUndefined();
    t.dispose();
  });

  it("keeps each ferry in its own berth when it turns back", () => {
    const t = createLisbonTransit(new THREE.Scene(), terrain);
    const [first] = t.lines.find(({ key }) => key === "ferry-cacilhas")!.service.cars;
    t.advanceToStop("ferry-cacilhas", "cacilhas", "cais-do-sodre");
    let last = { x: first!.x, z: first!.z };
    let furthest = 0;
    for (let step = 0; step < 9000; step++) {
      t.update(1 / 20, { x: 0, y: 0, z: 0 }, []);
      furthest = Math.max(furthest, Math.hypot(first!.x - last.x, first!.z - last.z));
      last = { x: first!.x, z: first!.z };
    }
    // It used to jump 60 m to the other lane at each terminal. The lane sits
    // 30 m off the centreline, so a bend in the crossing still shifts it a little.
    expect(furthest).toBeLessThan(5);
    t.dispose();
  });

  it("advances the timetable by the whole of a slow frame", () => {
    const smooth = createLisbonTransit(new THREE.Scene(), terrain);
    const slow = createLisbonTransit(new THREE.Scene(), terrain);
    const focus = { x: 0, y: 0, z: 0 };
    for (let step = 0; step < 600; step++) smooth.update(0.1, focus, []);
    for (let step = 0; step < 120; step++) slow.update(0.5, focus, []);
    const [a, b] = [smooth, slow].map((t) => t.lines[0]!.vehicles[1]!.car.distance);
    expect(b).toBeCloseTo(a!, 3);
    smooth.dispose();
    slow.dispose();
  });
});

describe("rails on graded streets", () => {
  it("lays them again when a street deck arrives, at the deck's height", () => {
    let deck = 0;
    const world = new THREE.Scene();
    const t = createLisbonTransit(world, {
      getHeightAt: () => 10 + deck,
      raycastGround: () => undefined,
      deckCount: () => (deck ? 1 : 0),
    });
    const at = TRAM_28E.points[200]!;
    const focus = { x: at.x, y: 0, z: at.z };
    const top = () => {
      const { geometry } = world.getObjectByName("tram-rails") as THREE.Mesh;
      geometry.computeBoundingBox();
      return geometry.boundingBox!.max.y;
    };
    t.update(0.1, focus, []);
    expect(top()).toBeCloseTo(10.1);
    deck = 1.6;
    for (let step = 0; step < 40; step++) t.update(0.1, focus, []);
    expect(top()).toBeCloseTo(11.7);
    t.dispose();
  });
});
