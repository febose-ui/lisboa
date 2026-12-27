import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { buildCaisDoSodre, openCaisDoSodre } from "./cais-do-sodre";
import { createKitMaterials } from "./kit";

const source = lines.terminals["cais-do-sodre"].source;

function terminalArea(outer: readonly { x: number; z: number }[]): GeoArea {
  return { id: source, tags: { building: "transportation" }, footprint: { outer, holes: [] } };
}

describe("Cais do Sodré terminal opening", () => {
  const rectangle = [
    { x: -887, z: 260 },
    { x: -714, z: 260 },
    { x: -714, z: 318 },
    { x: -887, z: 318 },
  ];

  it("splits only the mapped concourse footprint around the passenger passage", () => {
    const parts = openCaisDoSodre(terminalArea(rectangle));
    expect(parts).toHaveLength(2);
    const [west, east] = parts;
    expect(west?.id).toBe(`${source}:west`);
    expect(east?.id).toBe(`${source}:east`);
    expect(Math.max(...west!.footprint.outer.map((p) => p.x))).toBeLessThanOrEqual(-809);
    expect(Math.min(...east!.footprint.outer.map((p) => p.x))).toBeGreaterThanOrEqual(-793);
  });

  it("leaves other buildings and holed footprints untouched", () => {
    const other = terminalArea(rectangle);
    expect(openCaisDoSodre({ ...other, id: "way/other" })).toEqual([{ ...other, id: "way/other" }]);
    const holed = {
      ...other,
      footprint: { outer: rectangle, holes: [rectangle.map((p) => ({ ...p }))] },
    };
    expect(openCaisDoSodre(holed)).toEqual([holed]);
  });

  it("builds a walkable concourse and ferry gangway without centre-line collision", () => {
    const terrain = { getHeightAt: () => 1 } as unknown as TerrainSampler;
    const built = buildCaisDoSodre(terrain, createKitMaterials());
    expect(built.group.name).toBe("Terminal Fluvial do Cais do Sodré");
    const position = built.walls.getAttribute("position");
    let blocking = 0;
    for (let i = 0; i < position.count; i += 3) {
      const xs = [0, 1, 2].map((k) => position.getX(i + k));
      const ys = [0, 1, 2].map((k) => position.getY(i + k));
      const zs = [0, 1, 2].map((k) => position.getZ(i + k));
      const overlaps =
        Math.max(...xs) >= -804 &&
        Math.min(...xs) <= -798 &&
        Math.max(...ys) >= 1 &&
        Math.min(...ys) <= 2.4 &&
        Math.max(...zs) >= 286 &&
        Math.min(...zs) <= 306;
      if (overlaps) blocking++;
    }
    expect(blocking).toBe(0);

    const deckMesh = new THREE.Mesh(built.deck, new THREE.MeshBasicMaterial());
    const raycaster = new THREE.Raycaster();
    for (const [x, z] of [
      [-801, 288],
      // Sample the whole approach at walking intervals, including both sides
      // of the mission marker. Checking only the ends missed a gap over water.
      ...Array.from({ length: 41 }, (_, i) => [-801, 305 + i]),
      [-802, 326],
      [-800, 326],
      [-798, 328],
      [-803, 345],
    ]) {
      raycaster.set(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
      expect(raycaster.intersectObject(deckMesh), `${x},${z}`).not.toHaveLength(0);
    }
    built.dispose();
  });
});
