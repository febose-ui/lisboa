import { describe, expect, it } from "vitest";
import { Mesh, Raycaster, Vector3 } from "three";
import { createKitMaterials } from "./kit";
import { prepareLandmarkChunk } from "./registry";
import { TORREAO_SITES, buildTorreao } from "./torreoes";
import type { WorldChunk } from "../../../contracts";

/** Mapped corners from OSM ways 96315907 and 96313047 in game metres. */
const CORNERS: Record<string, readonly (readonly [number, number])[]> = {
  "way/96315907": [
    [-91.3, 84.4],
    [-69.4, 77.7],
    [-62.5, 100.1],
    [-84.4, 106.8],
  ],
  "way/96313047": [
    [107.7, 47.8],
    [130.4, 40.9],
    [123.4, 17.8],
    [100.6, 24.7],
  ],
};
const terrain = { getHeightAt: () => 2 } as unknown as Parameters<typeof buildTorreao>[1];

describe("torreões", () => {
  it("stands on both mapped squares", () => {
    for (const site of TORREAO_SITES) {
      const half = site.side / 2;
      const ours = [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ].map(([lx, lz]) => [
        site.x + lx! * Math.cos(site.yaw) + lz! * Math.sin(site.yaw),
        site.z - lx! * Math.sin(site.yaw) + lz! * Math.cos(site.yaw),
      ]);
      for (const [x, z] of CORNERS[site.id]!) {
        const nearest = Math.min(...ours.map(([a, b]) => Math.hypot(a! - x, b! - z)));
        expect(nearest, site.name).toBeLessThan(0.6);
      }
    }
  });

  it("replaces the extrusion and blocks the player at the wall", () => {
    const area = { id: "way/96315907", tags: { building: "yes", height: "28" } };
    const ring = CORNERS[area.id]!.map(([x, z]) => ({ x, z }));
    const chunk = {
      id: "-1,0",
      roads: [],
      buildings: [{ ...area, footprint: { outer: ring, holes: [] } }],
    } as unknown as WorldChunk;
    expect(prepareLandmarkChunk(chunk).buildings).toHaveLength(0);

    const site = TORREAO_SITES[0]!;
    const built = buildTorreao(site, terrain, createKitMaterials());
    const hit = new Raycaster(
      new Vector3(site.x, 4, site.z - 40),
      new Vector3(0, 0, 1),
    ).intersectObject(new Mesh(built.walls))[0]!;
    expect(hit.distance).toBeGreaterThan(26);
    expect(hit.distance).toBeLessThan(29);
    built.dispose();
  });
});
