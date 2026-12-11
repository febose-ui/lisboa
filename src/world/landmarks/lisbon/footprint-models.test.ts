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
  ARCADE_BASE_TAG,
  ARCADE_CLEAR,
  ARCADE_DEPTH,
  buildPracaArcadeSkins,
  insetEdges,
  pracaFacades,
  splitArcadedWing,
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

  it("ignores a courtyard edge that faces the square from behind the front (R7 C5)", () => {
    // A U-shaped wing west of the square: its front at x = cx + 20 and a notch
    // whose inner wall also faces east, 25 m behind the front.
    const cx = PRACA_CENTRE.x - 90;
    const z = PRACA_CENTRE.z;
    const wing: GeoArea = {
      id: "way/2",
      tags: { "building:colour": "#dbbe39" },
      footprint: {
        outer: [
          { x: cx - 20, z: z - 30 },
          { x: cx + 20, z: z - 30 },
          { x: cx + 20, z: z + 30 },
          { x: cx - 20, z: z + 30 },
          { x: cx - 20, z: z + 8 },
          { x: cx - 5, z: z + 8 },
          { x: cx - 5, z: z - 8 },
          { x: cx - 20, z: z - 8 },
        ],
        holes: [],
      },
    };
    const facades = pracaFacades([wing]);
    expect(facades).toHaveLength(1);
    expect(facades[0]!.a.x).toBeCloseTo(cx + 20);
  });

  it("splits a wing into a lifted upper mass over a gallery and a set-back ground floor", () => {
    const wing = square(PRACA_CENTRE.x - 90, PRACA_CENTRE.z, 20, {
      "building:colour": "#dbbe39",
      height: "17",
      "roof:shape": "hipped",
    });
    const [upper, base] = splitArcadedWing(wing);
    expect(upper!.tags.min_height).toBe(String(ARCADE_CLEAR));
    expect(upper!.footprint.outer).toEqual(wing.footprint.outer);
    expect(base!.tags[ARCADE_BASE_TAG]).toBe("yes");
    expect(base!.tags["roof:shape"]).toBeUndefined();
    expect(Number(base!.tags.height)).toBeGreaterThan(ARCADE_CLEAR);
    // Only the square-facing (east) side moves in, by the gallery depth.
    const maxX = Math.max(...base!.footprint.outer.map((p) => p.x));
    expect(maxX).toBeCloseTo(PRACA_CENTRE.x - 70 - ARCADE_DEPTH);
    expect(Math.min(...base!.footprint.outer.map((p) => p.x))).toBeCloseTo(PRACA_CENTRE.x - 110);
    // Other buildings, and an already split wing, pass through unchanged.
    const other = square(0, 0, 5, { building: "yes" });
    expect(splitArcadedWing(other)).toEqual([other]);
    expect(splitArcadedWing(upper!)).toEqual([upper]);
    expect(pracaFacades([upper!, base!])).toHaveLength(1);
  });

  it("insets a chosen edge and meets its neighbours on their own lines", () => {
    const ring = square(0, 0, 10, {}).footprint.outer;
    const inset = insetEdges(ring, new Set([1]), 3);
    // Edge 1 runs x = 10 from z −10 to 10 (counter-clockwise in X/Z).
    expect(inset[1]).toEqual({ x: 7, z: -10 });
    expect(inset[2]!.x).toBeCloseTo(7);
    expect(inset[2]!.z).toBeCloseTo(10);
    expect(inset[0]).toEqual(ring[0]);
    expect(inset[3]).toEqual(ring[3]);
  });

  it("builds walkable piers, a soffit at the lifted base and lit lanterns", () => {
    const wing = square(PRACA_CENTRE.x - 90, PRACA_CENTRE.z, 20, {
      "building:colour": "#dbbe39",
      height: "17",
    });
    const [upper] = splitArcadedWing(wing);
    const built = buildPracaArcadeSkins(pracaFacades([upper!]), flat(3), createKitMaterials());
    expect(built.lanterns).toBeGreaterThan(2);
    const walls = built.walls;
    walls.computeBoundingBox();
    // Pier colliders stand on the front line and stop at the soffit.
    expect(walls.boundingBox!.max.x).toBeCloseTo(PRACA_CENTRE.x - 70, 0);
    const stone = built.group.children[0] as THREE.Mesh;
    stone.geometry.computeBoundingBox();
    expect(stone.geometry.boundingBox!.min.x).toBeGreaterThan(
      PRACA_CENTRE.x - 70 - ARCADE_DEPTH - 0.5,
    );
    built.dispose();
  });
});
