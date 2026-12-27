import { describe, expect, it } from "vitest";
import type { TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { geoToLocal } from "../../geo";
import { createKitMaterials } from "./kit";
import { buildMiradouro, terraceRoof, viewHeading } from "./miradouros";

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

  it("keeps both bridge towers clear of the Rua dos Cordoeiros corner from Santa Catarina", () => {
    const site = lines.miradouros.find((m) => m.id === "santa-catarina")!;
    const built = buildMiradouro(site, eastSlope, createKitMaterials());
    const { x, z } = built.eye;
    const corner = { x: -988.4, z: -187.6 };
    for (const [tx, tz] of [
      [-3618.85, 1504.98],
      [-3448.09, 2503.42],
    ] as const)
      expect(z + ((corner.x - x) * (tz - z)) / (tx - x)).toBeGreaterThan(corner.z);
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

it("steps the untagged lower roof below Santa Luzia without overwriting mapped heights", () => {
  const area = {
    id: "way/565894104",
    footprint: { outer: [], holes: [] },
    tags: { building: "residential" },
  };
  expect(terraceRoof(area).tags).toEqual({
    building: "residential",
    height: "3.2",
    "roof:shape": "flat",
  });
  expect(terraceRoof({ ...area, id: "way/245004857" }).tags.height).toBe("5.8");
  const next = { ...area, id: "way/565894102" };
  expect(terraceRoof(next)).toBe(next);
  for (const key of ["height", "building:levels"]) {
    const mapped = { ...area, tags: { ...area.tags, [key]: "5" } };
    expect(terraceRoof(mapped)).toBe(mapped);
  }
});
