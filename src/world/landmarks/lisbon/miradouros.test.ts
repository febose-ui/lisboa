import { describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { geoToLocal } from "../../geo";
import { createKitMaterials } from "./kit";
import { buildMiradouro, viewHeading } from "./miradouros";

/** A hillside that falls away to the east (+X). */
const eastSlope: TerrainSampler = {
  getHeightAt: (x: number) => 80 - x * 0.4,
} as unknown as TerrainSampler;

describe("miradouros", () => {
  it("face the direction in which the ground falls away", () => {
    const heading = viewHeading(eastSlope, { x: 0, z: 0 });
    expect(-Math.sin(heading)).toBeCloseTo(1, 1);
    expect(Math.abs(Math.cos(heading))).toBeLessThan(0.15);
  });

  it("put the panorama eye at the balustrade, above the terrace", () => {
    const built = buildMiradouro(
      { id: "test", name: "Test", x: 100, z: 50 },
      eastSlope,
      createKitMaterials(),
    );
    expect(built.eye.x).toBeGreaterThan(106);
    expect(built.eye.y).toBeCloseTo(80 - 100 * 0.4 + 7, 0);
    built.dispose();
  });

  it("look along the authored bearing when one is given", () => {
    const built = buildMiradouro(
      { id: "test", name: "Test", x: 0, z: 0, bearing: 180 },
      eastSlope,
      createKitMaterials(),
    );
    // Bearing 180° is due south: +Z in the game frame.
    expect(built.eye.z).toBeGreaterThan(7);
    expect(Math.abs(built.eye.x)).toBeLessThan(0.01);
    built.dispose();
  });

  it("sit on the mapped viewpoint nodes", () => {
    const reference = {
      "santa-luzia": [38.7117382, -9.1301295],
      "senhora-do-monte": [38.7190781, -9.1329112],
      "sao-pedro-de-alcantara": [38.7154576, -9.1440371],
    } as const;
    for (const [id, [lat, lon]] of Object.entries(reference)) {
      const site = lines.miradouros.find((m) => m.id === id)!;
      const p = geoToLocal(lat, lon);
      expect(Math.hypot(site.x - p.x, site.z - p.z)).toBeLessThan(0.5);
    }
  });
});
