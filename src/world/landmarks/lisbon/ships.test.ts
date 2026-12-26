import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler, WorldChunk } from "../../../contracts";
import { createKitMaterials } from "./kit";
import { prepareLandmarkChunk } from "./registry";
import { sculptSource } from "./sculpts";
import { buildShip, isShipArea, shipKind, shipPose, shipRequires } from "./ships";

const sculptParts = (names: readonly string[]) =>
  new Map(
    names.map((name) => {
      return [name, new THREE.BoxGeometry(1, 1, 1)] as const;
    }),
  );

const hull = (
  cx: number,
  cz: number,
  length: number,
  beam: number,
  tags: Record<string, string> = {},
  id = "way/155449351",
): GeoArea => ({
  id,
  tags: { building: "ship", ...tags },
  footprint: {
    outer: [
      { x: cx - beam * 0.42, z: cz },
      { x: cx + beam * 0.42, z: cz },
      { x: cx + beam * 0.5, z: cz + length * 0.7 },
      { x: cx + beam * 0.12, z: cz + length },
      { x: cx - beam * 0.12, z: cz + length },
      { x: cx - beam * 0.5, z: cz + length * 0.7 },
    ],
    holes: [],
  },
});

describe("Cacilhas museum ships", () => {
  it("orients the hull with the pointed bow ahead and sizes it from the footprint", () => {
    const pose = shipPose([hull(100, 200, 60, 10)])!;
    expect(pose.axis.x).toBeCloseTo(0, 2);
    expect(pose.axis.z).toBeCloseTo(1, 2);
    expect(pose.length).toBeCloseTo(60, 1);
    expect(pose.width).toBeCloseTo(10, 1);
    expect(pose.centre.x).toBeCloseTo(100, 1);
    expect(pose.centre.z).toBeCloseTo(230, 1);
    expect(Math.cos(pose.yaw)).toBeCloseTo(-1, 2);
    expect(Math.sin(pose.yaw)).toBeCloseTo(0, 2);
  });

  it("waits for the tiles around a ship basin before building it", () => {
    const tiles = shipRequires([hull(100, 200, 60, 10)]);
    expect(tiles).toContain("0,0");
    expect(tiles).toContain("0,1");
  });

  it("keeps the dock and its perimeter walls close to the hull on the service road side", () => {
    const area = hull(0, 0, 63.2, 11.7);
    const built = buildShip(
      [area],
      createKitMaterials(),
      sculptSource(sculptParts(["doca", "doca-far"])),
    )!;
    const dock = built.group.getObjectByName("doca")!;
    expect(dock.scale.x * 6).toBeCloseTo(6.7);
    built.walls.computeBoundingBox();
    const edge = built.walls.boundingBox!.max.x;
    expect(edge).toBeGreaterThan(6.7);
    expect(edge).toBeLessThan(7);
    built.dispose();
  });

  it("reads the two mapped museum ships apart and leaves other buildings alone", () => {
    expect(isShipArea(hull(0, 0, 60, 10))).toBe(true);
    expect(isShipArea({ ...hull(0, 0, 60, 10), tags: { building: "house" } })).toBe(false);
    expect(shipKind(hull(0, 0, 60, 10, { "ship:type": "submarine" }))).toBe("submarine");
    expect(
      shipKind(hull(0, 0, 60, 10, { "ship:type": "frigate", name: "Fragata Dom Fernando" })),
    ).toBe("frigate");
  });

  it("places the frigate sculpt at the mapped hull with a collision box", () => {
    const materials = createKitMaterials();
    const sculpts = sculptSource(
      sculptParts(["fragata", "fragata-far", "submarino", "submarino-far"]),
    );
    const area = hull(-830, 2330, 63.2, 11.7, { "ship:type": "frigate", name: "Fragata" });
    const built = buildShip([area], materials, sculpts)!;
    const lod = built.group.children.find(
      (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === "fragata",
    ) as THREE.LOD | undefined;
    expect(lod).toBeDefined();
    const pose = shipPose([area])!;
    expect(lod!.position.x).toBeCloseTo(pose.centre.x, 3);
    expect(lod!.position.z).toBeCloseTo(pose.centre.z, 3);
    expect(lod!.position.y).toBeCloseTo(0.02, 2);
    expect(lod!.scale.x).toBeCloseTo(63.2 / 64, 2);
    expect(built.walls.getAttribute("position").count).toBeGreaterThan(0);
    built.dispose();
  });

  it("lifts the hull and adds a local basin when the shelf is above the river", () => {
    const materials = createKitMaterials();
    const sculpts = sculptSource(
      sculptParts(["fragata", "fragata-far", "submarino", "submarino-far"]),
    );
    const area = hull(-830, 2330, 63.2, 11.7, { "ship:type": "frigate", name: "Fragata" });
    const terrain: TerrainSampler = {
      getHeightAt: () => 1.2,
      raycastGround: () => undefined,
    };
    const built = buildShip([area], materials, sculpts, terrain)!;
    const lod = built.group.children.find((child) => child instanceof THREE.LOD) as
      THREE.LOD | undefined;
    expect(lod!.position.y).toBeCloseTo(1.35, 2);
    const basin = built.group.children.find((child) => child.name === "ship:basin") as
      THREE.Mesh | undefined;
    expect(basin).toBeDefined();
    basin!.geometry.computeBoundingBox();
    const box = basin!.geometry.boundingBox!;
    expect(box.max.y).toBeCloseTo(1.35, 2);
    expect(box.min.y).toBeLessThan(0);
    built.dispose();
  });

  it("uses the submarine sculpt and falls back to a mesh without sculpts", () => {
    const materials = createKitMaterials();
    const sculpts = sculptSource(
      sculptParts(["fragata", "fragata-far", "submarino", "submarino-far"]),
    );
    const area = hull(-890, 2300, 57.7, 6.7, { "ship:type": "submarine" }, "way/232222207");
    const built = buildShip([area], materials, sculpts)!;
    expect(
      built.group.children.some(
        (child) => child instanceof THREE.LOD && child.levels[0]?.object.name === "submarino",
      ),
    ).toBe(true);
    const fallback = buildShip([area], createKitMaterials())!;
    expect(fallback.group.children.some((child) => child instanceof THREE.Mesh)).toBe(true);
    built.dispose();
    fallback.dispose();
  });

  it("strips mapped ship footprints from the streamed chunk", () => {
    const ship = hull(-830, 2330, 63.2, 11.7);
    const house: GeoArea = {
      id: "way/1",
      tags: { building: "house" },
      footprint: {
        outer: [
          { x: 0, z: 0 },
          { x: 10, z: 0 },
          { x: 10, z: 10 },
          { x: 0, z: 10 },
        ],
        holes: [],
      },
    };
    const chunk = {
      id: "0,0",
      lod: 0,
      roads: [],
      buildings: [ship, house],
    } as unknown as WorldChunk;
    const filtered = prepareLandmarkChunk(chunk);
    expect(filtered.buildings.map(({ id }) => id)).toEqual(["way/1"]);
  });
});
