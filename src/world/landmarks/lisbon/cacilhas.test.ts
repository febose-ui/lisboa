import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { buildCacilhas, openCacilhas } from "./cacilhas";
import { createKitMaterials } from "./kit";

const source = lines.terminals.cacilhas.source;

function terminalArea(outer: readonly { x: number; z: number }[]): GeoArea {
  return { id: source, tags: { building: "yes" }, footprint: { outer, holes: [] } };
}

describe("Cacilhas terminal opening", () => {
  const rectangle = [
    { x: -1020, z: 2135 },
    { x: -950, z: 2135 },
    { x: -950, z: 2175 },
    { x: -1020, z: 2175 },
  ];

  it("splits only the mapped concourse footprint into east and west wings", () => {
    const parts = openCacilhas(terminalArea(rectangle));
    expect(parts).toHaveLength(2);
    const [west, east] = parts;
    expect(west?.id).toBe(`${source}:west`);
    expect(east?.id).toBe(`${source}:east`);
    expect(Math.max(...west!.footprint.outer.map((p) => p.x))).toBeLessThanOrEqual(-992);
    expect(Math.min(...east!.footprint.outer.map((p) => p.x))).toBeGreaterThanOrEqual(-978);
    // The fourteen-metre passage is removed from the masses, while the rest
    // of the seventy-metre terminal remains as ordinary collision/rendering.
    expect(west!.footprint.outer.length).toBeGreaterThanOrEqual(4);
    expect(east!.footprint.outer.length).toBeGreaterThanOrEqual(4);
  });

  it("leaves other buildings and already-holed footprints untouched", () => {
    const other = terminalArea(rectangle);
    expect(openCacilhas({ ...other, id: "way/other" })).toEqual([{ ...other, id: "way/other" }]);
    const holed = {
      ...other,
      footprint: { outer: rectangle, holes: [rectangle.map((p) => ({ ...p }))] },
    };
    expect(openCacilhas(holed)).toEqual([holed]);
  });

  it("builds a walkable covered deck without collision across the centre line", () => {
    const terrain = {
      getHeightAt: (x: number, z: number) => 1 + (z - 2138) * 0.01 + (x + 985) * 0.001,
    } as TerrainSampler;
    const built = buildCacilhas(terrain, createKitMaterials());
    expect(built.group.name).toBe("Terminal Fluvial de Cacilhas");
    expect(built.walls?.getAttribute("position").count).toBeGreaterThan(0);
    expect(built.deck?.getAttribute("position").count).toBeGreaterThan(0);

    const position = built.walls!.getAttribute("position");
    let blocking = 0;
    for (let i = 0; i < position.count; i += 3) {
      const xs = [0, 1, 2].map((k) => position.getX(i + k));
      const ys = [0, 1, 2].map((k) => position.getY(i + k));
      const zs = [0, 1, 2].map((k) => position.getZ(i + k));
      const overlaps =
        Math.max(...xs) >= -988 &&
        Math.min(...xs) <= -982 &&
        Math.max(...ys) >= 0.8 &&
        Math.min(...ys) <= 2.2 &&
        Math.max(...zs) >= 2154 &&
        Math.min(...zs) <= 2169;
      if (overlaps) blocking++;
    }
    expect(blocking).toBe(0);

    const deckMesh = new THREE.Mesh(built.deck!, new THREE.MeshBasicMaterial());
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(-985, 5, 2160),
      new THREE.Vector3(0, -1, 0),
    );
    expect(raycaster.intersectObject(deckMesh)).not.toHaveLength(0);
    built.dispose();
  });
});
