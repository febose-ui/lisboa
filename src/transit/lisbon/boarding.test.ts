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
