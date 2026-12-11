import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import { createKitMaterials } from "./kit";
import {
  CASTLE_CENTRE,
  PRACA_CENTRE,
  buildCastle,
  buildJeronimos,
  isCastlePart,
  offsetRing,
  outwardNormal,
  pracaFacades,
} from "./footprint-models";

const flat = (h: number): TerrainSampler => ({
  getHeightAt: () => h,
  raycastGround: () => undefined,
});
const square = (
  cx: number,
  cz: number,
  r: number,
  tags: Record<string, string>,
  id = "way/1",
): GeoArea => ({
  id,
  tags,
  footprint: {
    outer: [
      { x: cx - r, z: cz - r },
      { x: cx + r, z: cz - r },
      { x: cx + r, z: cz + r },
      { x: cx - r, z: cz + r },
    ],
    holes: [],
  },
});

describe("footprint landmarks", () => {
  it("computes outward edge normals for both windings", () => {
    const ring = square(0, 0, 5, {}).footprint.outer;
    const area = 50;
    expect(outwardNormal(ring[0]!, ring[1]!, area)).toEqual({ x: 0, z: -1 });
    expect(outwardNormal(ring[1]!, ring[0]!, -area).z).toBe(-1);
  });

  it("selects mapped castle towers and walls on the hill only", () => {
    expect(isCastlePart(square(CASTLE_CENTRE.x, CASTLE_CENTRE.z, 4, { wall: "castle_wall" }))).toBe(
      true,
    );
    expect(
      isCastlePart(
        square(CASTLE_CENTRE.x + 20, CASTLE_CENTRE.z, 4, { historic: "yes", man_made: "tower" }),
      ),
    ).toBe(true);
    expect(isCastlePart(square(CASTLE_CENTRE.x, CASTLE_CENTRE.z, 4, { building: "house" }))).toBe(
      false,
    );
    expect(isCastlePart(square(0, 0, 4, { wall: "castle_wall" }))).toBe(false);
  });

  it("offsets a wall ring outward on either winding (R7 C4 plinth)", () => {
    const ring = square(0, 0, 4, {}).footprint.outer.slice(0, 4);
    for (const r of [ring, [...ring].reverse()]) {
      const grown = offsetRing(r, 1);
      for (const p of grown) {
        expect(Math.abs(p.x)).toBeCloseTo(5, 5);
        expect(Math.abs(p.z)).toBeCloseTo(5, 5);
      }
    }
  });

  it("builds the castle above its hilltop with a keep flag", () => {
    const castle = buildCastle(
      [square(250, -700, 5, { historic: "yes", man_made: "tower", name: "Torre de Menagem" })],
      flat(90),
      createKitMaterials(),
    );
    const mesh = castle.group.children[0] as THREE.Mesh;
    expect(mesh.geometry.boundingBox!.max.y).toBeGreaterThan(90 + 24);
    expect(castle.walls.getAttribute("position").count).toBeGreaterThan(0);
    castle.dispose();
  });

  it("builds Jerónimos with a domed tower taller than the nave", () => {
    const built = buildJeronimos(
      [square(-6000, 1080, 20, { building: "church" }, "relation/11318402")],
      flat(8),
      createKitMaterials(),
    );
    const mesh = built.group.children[0] as unknown as {
      geometry: { boundingBox: { max: { y: number } } };
    };
    expect(mesh.geometry.boundingBox.max.y).toBeGreaterThan(8 + 45);
    built.dispose();
  });

  it("finds only plaza-facing facades of the yellow wings", () => {
    const wing = square(PRACA_CENTRE.x - 90, PRACA_CENTRE.z, 20, { "building:colour": "#DBBE39" });
    const other = square(PRACA_CENTRE.x + 90, PRACA_CENTRE.z, 20, { "building:colour": "#a8edec" });
    const facades = pracaFacades([wing, other]);
    expect(facades).toHaveLength(1);
    expect(facades[0]!.normal.x).toBeCloseTo(1);
  });
});
