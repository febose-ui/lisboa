import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import { createKitMaterials } from "./kit";
import { sculptSource } from "./sculpts";
import {
  CASTLE_CENTRE,
  PRACA_CENTRE,
  buildCastle,
  buildJeronimos,
  isCastlePart,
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

  it("replaces the castle core and towers with sculpts while keeping its collision ring", () => {
    const materials = createKitMaterials();
    const names = ["castelo", "castelo-tower", "castelo-belltower"];
    const parts = Object.fromEntries(
      names.flatMap((name) =>
        [name, `${name}-far`].map((part) => {
          const group = new THREE.Group();
          group.add(
            new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()),
          );
          return [part, group];
        }),
      ),
    );
    const core = square(
      CASTLE_CENTRE.x,
      CASTLE_CENTRE.z,
      30,
      { wall: "castle_wall" },
      "relation/19072300",
    );
    const keep = square(
      CASTLE_CENTRE.x - 2,
      CASTLE_CENTRE.z - 18,
      4,
      { historic: "yes", man_made: "tower", name: "Torre de Menagem" },
      "way/211288191",
    );
    const tower = square(
      CASTLE_CENTRE.x + 12,
      CASTLE_CENTRE.z + 8,
      4,
      { historic: "yes", man_made: "tower", name: "Torre do Castelo" },
      "way/5555",
    );
    const castle = buildCastle(
      [core, keep, tower],
      flat(90),
      materials,
      sculptSource(parts, materials),
    );
    const named = (name: string) =>
      castle.group.children.filter(
        (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === name,
      );
    const [start] = named("castelo");
    expect(start).toBeDefined();
    expect(start!.position.x).toBeCloseTo(CASTLE_CENTRE.x, 2);
    expect(start!.position.y).toBeCloseTo(90, 2);
    expect(start!.position.z).toBeCloseTo(CASTLE_CENTRE.z, 2);
    expect(named("castelo-tower")).toHaveLength(1);
    const walls = new THREE.Box3().setFromBufferAttribute(
      castle.walls.getAttribute("position") as THREE.BufferAttribute,
    );
    expect(walls.max.y).toBeGreaterThan(100);
    expect(castle.walls.getAttribute("position").count).toBeGreaterThan(100);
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

  it("stands the sculpted Jerónimos bell tower proud of the south front", () => {
    const materials = createKitMaterials();
    const names = ["jeronimos-bay", "jeronimos-church", "jeronimos-portal", "jeronimos-tower"];
    const parts = Object.fromEntries(
      names.flatMap((name) =>
        [name, `${name}-far`].map((part) => {
          const group = new THREE.Group();
          group.add(
            new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()),
          );
          return [part, group];
        }),
      ),
    );
    const built = buildJeronimos(
      [square(-6010, 1080, 20, { building: "church" }, "relation/11318402")],
      flat(8),
      materials,
      sculptSource(parts, materials),
    );
    const tower = built.group.children.find(
      (child): child is THREE.LOD =>
        child instanceof THREE.LOD && child.levels[0]?.object.name === "jeronimos-tower",
    );
    expect(tower).toBeDefined();
    expect(tower!.position.z).toBeGreaterThan(1080 + 20);
    expect(tower!.position.x).toBeCloseTo(-6010 - 20 + 4, 1);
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
