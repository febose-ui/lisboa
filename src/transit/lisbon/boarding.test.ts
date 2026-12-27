import { Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { createLisbonTransit } from "./index";

vi.mock("../../assets/city-models", () => ({ loadCityModel: async () => undefined }));

function service() {
  return createLisbonTransit(new Scene(), {
    getHeightAt: () => 3,
    raycastGround: () => undefined,
  });
}

describe("stop placement on grades", () => {
  it("places both Glória cars and the passenger on the new grade without another tick", () => {
    const height = (x: number, z: number) => 9 - x * 0.18 + 0.00002 * z * z;
    const transit = createLisbonTransit(new Scene(), {
      getHeightAt: height,
      raycastGround: () => undefined,
    });
    const bottom = transit.advanceToStop("gloria", "restauradores")!;
    expect(transit.boardable(bottom.position)?.board()).toBeDefined();
    const top = transit.advanceToStop("gloria", "sao-pedro")!;
    const { x, z } = top.position;
    const dx = Math.sin(top.heading) * 1.75;
    const dz = Math.cos(top.heading) * 1.75;
    const front = height(x - dx, z - dz);
    const back = height(x + dx, z + dz);
    const y = (front + back) / 2 + 0.1;
    expect(top.position.y).toBeCloseTo(y, 9);
    expect(transit.ride()?.position.y).toBeCloseTo(y + 1, 9);
    expect(transit.ride()?.pitch).toBeCloseTo(Math.atan2(front - back, 3.5), 9);
    for (const { car, group, y } of transit.lines.find((line) => line.key === "gloria")!.vehicles)
      expect(group.position.toArray()).toEqual([car.x, y, car.z]);
    const backDown = transit.advanceToStop("gloria", "restauradores")!;
    expect(backDown.position.y).toBeCloseTo(bottom.position.y!, 9);
    transit.dispose();
  });

  it("distinguishes unloaded street height from sea level and repositions after streaming", () => {
    let loaded = true;
    const transit = createLisbonTransit(new Scene(), {
      getHeightAt: () => (loaded ? 0 : undefined),
      raycastGround: () => undefined,
    });
    const bottom = transit.advanceToStop("lavra", "anunciada")!;
    expect(bottom.position.y).toBe(0.1);
    expect(transit.boardable(bottom.position)?.board()).toBeDefined();
    loaded = false;
    const top = transit.advanceToStop("lavra", "camara-pestana")!;
    expect(top.position.y).toBeUndefined();
    expect(transit.funicularVehicles().some((car) => car.id.startsWith("lavra"))).toBe(false);
    loaded = true;
    expect(transit.placeRiddenStop()?.position).toEqual({ ...top.position, y: 0.1 });
    expect(transit.ride()?.canAlight).toBe(true);
    transit.dispose();
  });
});

describe("Tagus passenger landings", () => {
  it.each([
    ["ferry-barreiro", "terreiro-do-paco", "barreiro", "Terreiro do Paço"],
    ["ferry-trafaria", "belem", "trafaria", "Belém"],
  ])("%s offers a round trip, never an exit offshore", (line, quay, turn, name) => {
    const transit = service();
    const { landing, position } = transit.advanceToStop(line, quay)!;
    expect(landing).toBeDefined();
    expect(transit.boardable(position)).toBeUndefined();
    const offer = transit.boardable(landing!)!;
    expect(offer.roundTrip).toBe(true);
    expect(offer.board()?.destination).toBe(turn);

    const water = transit.advanceToStop(line, turn)!;
    expect(water.landing).toBeUndefined();
    expect(transit.ferryAt(water.position)).toBeUndefined();
    expect(transit.boardable(water.position)).toBeUndefined();
    const ride = transit.ride()!;
    expect(ride.nextStop).toBe(name);
    expect(ride.canAlight).toBe(false);
    expect(ride.alight()).toBeUndefined();
    expect(transit.riding).toBe(true);
    expect(transit.boardable(landing!)).toBeUndefined();
    expect(transit.ferryAt(landing!)).toBe(offer.label);

    transit.advanceToStop(line, quay);
    expect(transit.ride()?.canAlight).toBe(true);
    expect(transit.ride()?.alight()?.position).toEqual({ ...landing, y: 3 });
    expect(transit.riding).toBe(false);
  });

  it("carries riders round the open-water crossings and only sets them down at the quay", () => {
    for (const [key, open, quay] of [
      ["ferry-barreiro", "barreiro", "terreiro-do-paco"],
      ["ferry-trafaria", "trafaria", "belem"],
    ] as const) {
      const transit = createLisbonTransit(new Scene(), {
        getHeightAt: () => 0,
        raycastGround: () => undefined,
      });
      const line = transit.lines.find((candidate) => candidate.key === key)!;
      const land = line.landing!.get(quay)!;
      transit.advanceToStop(key, quay);
      expect(transit.boardable(land)?.board(), key).toBeDefined();
      const { car } = line.vehicles[0]!;
      transit.advanceToStop(key, open);
      expect(car.station?.id).toBe(open);
      expect(transit.ride()!.canAlight).toBe(false);
      expect(transit.ride()!.alight()).toBeUndefined();
      transit.advanceToStop(key, quay);
      expect(transit.ride()!.canAlight).toBe(true);
      expect(transit.ride()!.alight()!.position).toMatchObject(land);
      expect(transit.ride()).toBeUndefined();
      transit.dispose();
    }
  });

  it("boards the Cacilhas shuttle from either quay and never from the offshore hull", () => {
    const transit = service();
    for (const [from, to] of [
      ["cais-do-sodre", "cacilhas"],
      ["cacilhas", "cais-do-sodre"],
    ] as const) {
      const start = transit.advanceToStop("ferry-cacilhas", from, to)!;
      const pier = start.landing!;
      expect(transit.boardable(start.position)).toBeUndefined();
      expect(transit.boardable({ x: pier.x, z: pier.z + 31 })).toBeUndefined();
      const offer = transit.boardable(pier)!;
      expect(offer.roundTrip).toBe(false);
      expect(offer.board()?.destination).toBe(to);
      const end = transit.advanceToStop("ferry-cacilhas", to)!;
      expect(transit.ride()?.canAlight).toBe(true);
      const exit = transit.ride()?.alight();
      expect(exit?.position).toEqual({ ...end.landing, y: 3 });
      // Forward is (−sin heading, −cos heading): inland is south at Cacilhas
      // and north again on the Lisbon side.
      const forwardZ = -Math.cos(exit!.heading);
      expect(forwardZ).toBeGreaterThan(to === "cacilhas" ? 0.8 : -1);
      if (to !== "cacilhas") expect(forwardZ).toBeLessThan(-0.8);
    }
  });
});
