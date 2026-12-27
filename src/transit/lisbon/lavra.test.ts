import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import type { TerrainSampler, Vec2 } from "../../contracts";
import { createLisbonTransit, LAVRA } from "./index";
import { polylinePath } from "./line-service";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));

const terrain = { getHeightAt: () => 24 } as unknown as TerrainSampler;

function harness() {
  const scene = new THREE.Scene();
  const transit = createLisbonTransit(scene, terrain);
  const line = transit.lines.find((candidate) => candidate.key === "lavra");
  if (!line) throw new Error("createLisbonTransit did not build the Lavra line");
  return { transit, line };
}

/** Distance from a point to the mapped centreline, metres. */
function offCentreline(points: readonly Vec2[], at: Vec2): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const span = vx * vx + vz * vz || 1;
    const t = Math.max(0, Math.min(1, ((at.x - a.x) * vx + (at.z - a.z) * vz) / span));
    best = Math.min(best, Math.hypot(at.x - (a.x + vx * t), at.z - (a.z + vz * t)));
  }
  return best;
}

describe("Elevador do Lavra alignment", () => {
  it("follows the mapped 52E track between its two OSM halts", () => {
    expect(LAVRA.id).toBe("way/1378960265");
    expect(LAVRA.route).toBe("52E");
    expect(LAVRA.operator).toBe("Carris");
    expect(LAVRA.incline).toBe("23%");
    expect(LAVRA.points.length).toBeGreaterThan(10);
    const path = polylinePath(LAVRA.points);
    expect(path.length).toBeGreaterThan(165);
    expect(path.length).toBeLessThan(190);
    expect(LAVRA.length).toBeCloseTo(path.length, 0);
    // Largo da Anunciada is the lower halt and comes first; the upper halt is
    // at Rua Câmara Pestana beside Campo dos Mártires da Pátria.
    expect(LAVRA.stations.map((station) => station.id)).toEqual(["anunciada", "camara-pestana"]);
    expect(LAVRA.stations.map((station) => station.name)).toEqual([
      "Largo da Anunciada",
      "Rua Câmara Pestana",
    ]);
    expect(LAVRA.stations[0]!.distance).toBe(0);
    expect(LAVRA.stations[1]!.distance).toBeCloseTo(path.length, 0);
    // Every mapped vertex is on the line, and the line runs where OSM puts the
    // two halts: the endpoint nearest each halt is its station.
    expect(offCentreline(LAVRA.points, { x: -461.25, z: -1134.79 })).toBeLessThan(2);
    expect(offCentreline(LAVRA.points, { x: -317.32, z: -1223.72 })).toBeLessThan(2.5);
    // The two mapped direction tracks are about 2.6 m apart.
    expect(LAVRA.laneOffset).toBeGreaterThan(0.9);
    expect(LAVRA.laneOffset).toBeLessThan(1.35);
  });
});

describe("Elevador do Lavra service", () => {
  it("runs two cars that climb, meet and turn back at both stations", () => {
    const { transit, line } = harness();
    try {
      expect(line.label).toBe("Elevador do Lavra");
      expect(line.kind).toBe("funicular");
      expect(line.vehicles).toHaveLength(2);
      const [up, down] = line.service.cars as unknown as [
        (typeof line.service.cars)[number],
        (typeof line.service.cars)[number],
      ];
      const served = new Map<string, string[]>();
      const visits: string[] = [];
      for (const car of [up, down]) served.set(car.id, []);
      for (let elapsed = 0; elapsed < 900; elapsed += 1 / 30) {
        line.service.step(1 / 30);
        for (const car of [up, down]) {
          const list = served.get(car.id)!;
          if (car.station && list.at(-1) !== car.station.id) {
            list.push(car.station.id);
            if (car.id === "lavra-1") visits.push(car.station.id);
          }
          // Both cars run on their own mapped track, laneOffset from the centre.
          const offset = offCentreline(LAVRA.points, car);
          expect(offset).toBeGreaterThan(LAVRA.laneOffset - 0.25);
          expect(offset).toBeLessThan(LAVRA.laneOffset + 0.25);
        }
      }
      const upStops = served.get("lavra-1")!;
      const downStops = served.get("lavra-2")!;
      // The first station each car calls at is the one it starts beside.
      expect(upStops[0]).toBe("anunciada");
      expect(downStops[0]).toBe("camara-pestana");
      // Both alternate between the termini, reversing at each end.
      expect(upStops.length).toBeGreaterThanOrEqual(8);
      for (let i = 1; i < upStops.length; i++)
        expect(upStops[i]).toBe(upStops[i - 1] === "anunciada" ? "camara-pestana" : "anunciada");
      expect(downStops.length).toBeGreaterThanOrEqual(8);
      for (let i = 1; i < downStops.length; i++)
        expect(downStops[i]).toBe(
          downStops[i - 1] === "anunciada" ? "camara-pestana" : "anunciada",
        );
      // A car is never caught mid-hill with zero speed after a dwell: cars
      // always clear the line and come back.
      expect(new Set(visits)).toEqual(new Set(["anunciada", "camara-pestana"]));
      // The two cars start at opposite ends and stay out of phase: one is in
      // the station while the other climbs, so they always have a car waiting.
      expect(Math.abs(up.distance - (LAVRA.length - down.distance))).toBeLessThan(6);
      expect(up.direction).toBe(-down.direction);
    } finally {
      transit.dispose();
    }
  });
});

describe("Elevador do Lavra ride", () => {
  it("offers boarding at Largo da Anunciada and alights at Rua Câmara Pestana", () => {
    const { transit, line } = harness();
    try {
      const car = line.vehicles.find((vehicle) => vehicle.car.direction === 1)!.car;
      transit.update(1 / 30, { x: car.x, y: 24, z: car.z }, []);
      expect(car.station?.id).toBe("anunciada");
      const offer = transit.boardable({ x: car.x, z: car.z + 1.5 });
      expect(offer?.label).toBe("Elevador do Lavra → Rua Câmara Pestana");
      const ride = offer!.board()!;
      expect(ride.label).toBe("Elevador do Lavra");
      // Still standing at the lower halt, where the rider could step back off.
      expect(ride.nextStop).toBe("Largo da Anunciada");
      expect(ride.canAlight).toBe(true);
      const top = LAVRA.points.at(-1)!;
      let arrived: ReturnType<NonNullable<typeof transit.ride>>;
      for (let elapsed = 0; elapsed < 150; elapsed += 1 / 30) {
        transit.update(1 / 30, ride.position, []);
        const view = transit.ride();
        if (
          view?.canAlight &&
          view.nextStop === "Rua Câmara Pestana" &&
          Math.hypot(view.position.x - top.x, view.position.z - top.z) < 4
        ) {
          arrived = view;
          break;
        }
      }
      expect(arrived).toBeDefined();
      // The ride climbed the hill: it is now at the upper halt.
      const exit = arrived!.alight();
      expect(exit).toBeDefined();
      expect(Math.hypot(exit!.position.x - top.x, exit!.position.z - top.z)).toBeLessThan(8);
      expect(transit.ride()).toBeUndefined();
    } finally {
      transit.dispose();
    }
  });

  it("holds the car while the player stands on its track", () => {
    const { transit, line } = harness();
    try {
      const car = line.vehicles.find((vehicle) => vehicle.car.direction === 1)!.car;
      const path = polylinePath(LAVRA.points);
      const ahead = path.at(60);
      const blocked = {
        x: ahead.x - ahead.tz * LAVRA.laneOffset,
        z: ahead.z + ahead.tx * LAVRA.laneOffset,
      };
      for (let elapsed = 0; elapsed < 90; elapsed += 1 / 30)
        transit.update(1 / 30, { x: blocked.x, y: 24, z: blocked.z }, [blocked]);
      expect(car.distance).toBeLessThan(60 - 4.4);
      expect(car.bells).toBeGreaterThan(0);
      // Taking the obstacle away lets the car finish its run.
      for (let elapsed = 0; elapsed < 90; elapsed += 1 / 30)
        transit.update(1 / 30, { x: blocked.x, y: 24, z: blocked.z }, []);
      expect(line.service.cars[0]!.distance).toBeGreaterThan(60);
    } finally {
      transit.dispose();
    }
  });
});

describe("Elevador do Lavra alighting side", () => {
  it("steps off beyond its own track at both termini, whichever way it runs", () => {
    const { transit, line } = harness();
    try {
      const path = polylinePath(LAVRA.points);
      const seen = new Map<string, Set<number>>();
      for (const vehicle of line.vehicles) {
        const { car } = vehicle;
        const lane = car.lane;
        const at = new Set<number>();
        for (let elapsed = 0; elapsed < 420 && at.size < 2; elapsed += 1 / 30) {
          transit.update(1 / 30, { x: car.x, y: 24, z: car.z }, []);
          if (at.has(car.distance) || !car.doorOpen || car.speed >= 0.3) continue;
          const offer = transit.boardable({ x: car.x, z: car.z });
          if (!offer) continue;
          const ride = offer.board()!;
          const view = transit.ride()!;
          const exit = view.alight()!;
          const p = path.at(car.distance);
          const along = { x: -p.tz, z: p.tx };
          const offset = (exit.position.x - p.x) * along.x + (exit.position.z - p.z) * along.z;
          // Outside the car's own track: its lane plus body half-width and the kerb step.
          expect(offset).toBeCloseTo(Math.sign(lane) * (Math.abs(lane) + 1.1 + 1.3), 1);
          expect(Math.hypot(exit.position.x - car.x, exit.position.z - car.z)).toBeCloseTo(2.4, 1);
          at.add(car.distance);
          void ride;
        }
        expect(at.size).toBe(2);
        seen.set(car.id, at);
      }
      expect(
        [...seen.values()].every((distances) => distances.has(0) && distances.has(LAVRA.length)),
      ).toBe(true);
    } finally {
      transit.dispose();
    }
  });
});
