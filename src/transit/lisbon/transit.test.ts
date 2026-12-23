import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../contracts";
import { createLisbonTransit, TRAM_28E } from "./index";
import { createLineService, polylinePath } from "./line-service";

const terrain = { getHeightAt: () => 0 } as unknown as TerrainSampler;
const scene = new THREE.Scene();
const transit = createLisbonTransit(scene, terrain);

afterAll(() => {
  transit.dispose();
});

describe("transit traffic obstacles", () => {
  it("covers every tram car with discs and leaves ferries out", () => {
    const discs = transit.trafficObstacles();
    // Six 28E trams and the four funicular cars (Glória and Lavra), three discs each;
    // ferries stay on the river.
    expect(discs).toHaveLength((transit.tramCars.length + 4) * 3);
    expect(discs.every((disc) => disc.transit && disc.radiusM > 1.1)).toBe(true);
    for (const car of transit.tramCars) {
      const near = discs.filter(
        (disc) => Math.hypot(disc.position.x - car.x, disc.position.z - car.z) < disc.radiusM + 4,
      );
      expect(near.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("spans the car length along its heading", () => {
    const car = transit.tramCars[0]!;
    const discs = transit
      .trafficObstacles()
      .filter((disc) => Math.hypot(disc.position.x - car.x, disc.position.z - car.z) < 5);
    const forward = { x: -Math.sin(car.heading), z: -Math.cos(car.heading) };
    const along = discs.map(
      (disc) => (disc.position.x - car.x) * forward.x + (disc.position.z - car.z) * forward.z,
    );
    expect(Math.min(...along)).toBeLessThan(-2);
    expect(Math.max(...along)).toBeGreaterThan(2);
    expect(TRAM_28E.points.length).toBeGreaterThan(10);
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
        "Elevador da Glória to São Pedro de Alcântara",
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

  it("does not offer boarding at a ferry stop with no landing", () => {
    const fresh = new THREE.Scene();
    const t = createLisbonTransit(fresh, terrain);
    try {
      const ferry = t.lines.find((line) => line.key === "ferry-barreiro")!;
      const car = ferry.vehicles[0]!.car;
      const focus = () => ({ x: car.x, y: 0, z: car.z });
      for (
        let elapsed = 0;
        elapsed < 400 && !(car.station?.id === "barreiro" && car.doorOpen && car.speed <= 0.3);
        elapsed += 1 / 30
      )
        t.update(1 / 30, focus(), []);
      expect(car.station?.id).toBe("barreiro");
      expect(car.doorOpen).toBe(true);
      expect(t.boardable({ x: car.x, z: car.z })).toBeUndefined();
    } finally {
      t.dispose();
    }
  });

  it("never lets a ferry rider off at a stop whose landing is null", () => {
    const fresh = new THREE.Scene();
    const t = createLisbonTransit(fresh, terrain);
    try {
      for (const [key, openId] of [
        ["ferry-barreiro", "barreiro"],
        ["ferry-trafaria", "trafaria"],
      ] as const) {
        const line = t.lines.find((candidate) => candidate.key === key)!;
        const car = line.vehicles[0]!.car;
        const offer = t.boardable({ x: car.x, z: car.z });
        expect(offer?.label).toContain("Ferry");
        const ride = offer!.board()!;
        expect(ride.canAlight).toBe(true);
        const open = line.service.stations.find((station) => station.id === openId)!;
        car.distance = open.distance;
        car.direction = 1;
        car.speed = 0;
        car.station = open;
        car.doorOpen = true;
        t.update(0, { x: car.x, y: 0, z: car.z }, []);
        const view = t.ride()!;
        expect(view.nextStop).toBe(open.name);
        expect(view.canAlight).toBe(false);
        expect(view.alight()).toBeUndefined();
      }
    } finally {
      t.dispose();
    }
  });

  it("lets a ferry rider off at the quays only, never at an open-water stop", () => {
    const fresh = new THREE.Scene();
    const t = createLisbonTransit(fresh, terrain);
    try {
      const ferry = t.lines.find((line) => line.key === "ferry-barreiro")!;
      const car = ferry.vehicles[0]!.car;
      const focus = () => ({ x: car.x, y: 0, z: car.z });
      t.update(1 / 30, focus(), []);
      const offer = t.boardable({ x: car.x, z: car.z });
      expect(offer?.label).toBe("Ferry Terreiro do Paço – Barreiro to Barreiro (open water)");
      const ride = offer!.board()!;
      expect(ride.nextStop).toBe("Terreiro do Paço");
      expect(ride.canAlight).toBe(true);
      // Cross the Tagus: the car stands at Barreiro but there is no quay.
      let atBarreiro = false;
      for (let elapsed = 0; elapsed < 400 && !atBarreiro; elapsed += 1 / 30) {
        t.update(1 / 30, focus(), []);
        const view = t.ride()!;
        if (car.station?.id === "barreiro" && car.doorOpen) {
          atBarreiro = true;
          expect(view.nextStop).toBe("Barreiro (open water)");
          expect(view.canAlight).toBe(false);
          expect(view.alight()).toBeUndefined();
        }
      }
      expect(atBarreiro).toBe(true);
      // It turns back and the rider can step ashore at Terreiro do Paço.
      let home = false;
      for (let elapsed = 0; elapsed < 500 && !home; elapsed += 1 / 30) {
        t.update(1 / 30, focus(), []);
        const view = t.ride()!;
        if (car.station?.id === "terreiro-do-paco" && view.canAlight) {
          const exit = view.alight();
          expect(exit).toBeDefined();
          expect(Math.hypot(exit!.position.x - 292, exit!.position.z - 95)).toBeLessThan(0.5);
          home = true;
        }
      }
      expect(home).toBe(true);
      expect(t.ride()).toBeUndefined();
    } finally {
      t.dispose();
    }
  });
});
