import { BoxGeometry, LOD, type InstancedMesh } from "three";
import { expect, it } from "vitest";
import type { GeoArea } from "../../../contracts";
import { CASTLE_CENTRE, buildCastle, buildJeronimos } from "./footprint-models";
import { createKitMaterials } from "./kit";
import { sculptSource } from "./sculpts";

const sculpts = (...names: string[]) =>
  sculptSource(
    new Map(names.flatMap((n) => [n, `${n}-far`]).map((n) => [n, new BoxGeometry()] as const)),
  );
const area = (
  id: string,
  [x0, z0, x1, z1]: readonly [number, number, number, number],
  tags: Record<string, string>,
): GeoArea => ({
  id,
  tags,
  footprint: {
    outer: [
      { x: x0, z: z0 },
      { x: x1, z: z0 },
      { x: x1, z: z1 },
      { x: x0, z: z1 },
    ],
    holes: [],
  },
});
const level = (y: number) => ({ getHeightAt: () => y, raycastGround: () => undefined });

it("gives a church cut by a tile line one tower, one portal and no windows on the cut", () => {
  const built = buildJeronimos(
    [
      area("relation/11318402", [-6040, 1060, -6000, 1100], { building: "church" }),
      area("relation/11318402", [-6000, 1060, -5950, 1100], { building: "church" }),
    ],
    level(8),
    createKitMaterials(),
    sculpts("jeronimos-bay", "jeronimos-church", "jeronimos-portal", "jeronimos-tower"),
  );
  const named = (name: string) =>
    built.group.children.filter(
      (child): child is LOD =>
        child instanceof LOD && [child.name, child.levels[0]?.object.name].includes(name),
    );
  const [tower, ...towers] = named("jeronimos-tower");
  const [portal, ...portals] = named("jeronimos-portal");
  expect([towers, portals]).toEqual([[], []]);
  expect(tower!.position.x).toBeLessThan(-6030);
  expect(tower!.position.z).toBeGreaterThan(1100);
  expect(portal!.position.z).toBeCloseTo(1100);
  expect(portal!.position.x).toBeGreaterThan(-6015);
  const rows = named("jeronimos-church");
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) {
    const { count, instanceMatrix } = row.levels[0]!.object as InstancedMesh;
    for (let i = 0; i < count; i++)
      expect(Math.abs(instanceMatrix.array[i * 16 + 12]! + row.position.x + 6000)).toBeGreaterThan(
        0.05,
      );
  }
  built.dispose();
});

it("swaps the castle core and towers for sculpts and keeps the mapped walls solid", () => {
  const { x, z } = CASTLE_CENTRE;
  const box = (dx: number, dz: number, r: number) =>
    [x + dx - r, z + dz - r, x + dx + r, z + dz + r] as const;
  const tower = { historic: "yes", man_made: "tower" };
  const castle = buildCastle(
    [
      area("relation/19072300", box(0, 0, 30), { wall: "castle_wall" }),
      area("way/211288191", box(-2, -18, 4), { ...tower, name: "Torre de Menagem" }),
      area("way/5555", box(60, 40, 4), tower),
    ],
    level(90),
    createKitMaterials(),
    sculpts("castelo", "castelo-tower"),
  );
  const lods = castle.group.children.filter((child): child is LOD => child instanceof LOD);
  expect(lods).toHaveLength(2);
  expect(lods[0]!.position.toArray()).toEqual([x, 90, z]);
  castle.walls.computeBoundingBox();
  expect(castle.walls.boundingBox!.max.y).toBeGreaterThan(100);
  expect(castle.walls.boundingBox!.min.x).toBeCloseTo(x - 30);
  castle.dispose();
});
