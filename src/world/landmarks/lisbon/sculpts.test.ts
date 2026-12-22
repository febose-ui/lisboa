import { BoxGeometry, Group, InstancedMesh, LOD, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import type { GeoArea } from "../../../contracts";
import { buildJeronimos } from "./footprint-models";
import { createKitMaterials } from "./kit";
import { sculptSource } from "./sculpts";

const names = ["bay", "church", "portal", "tower"].flatMap((part) => [
  `jeronimos-${part}`,
  `jeronimos-${part}-far`,
]);
const parts = Object.fromEntries(
  names.map((name) => {
    const group = new Group();
    group.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()));
    return [name, group];
  }),
);
const church = (id: string, x0: number, x1: number): GeoArea => ({
  id,
  tags: { building: "church" },
  footprint: {
    outer: [
      { x: x0, z: 1060 },
      { x: x1, z: 1060 },
      { x: x1, z: 1100 },
      { x: x0, z: 1100 },
    ],
    holes: [],
  },
});
const flat = { getHeightAt: () => 8, raycastGround: () => undefined };

function build(pieces: GeoArea[]) {
  const materials = createKitMaterials();
  const built = buildJeronimos(pieces, flat, materials, sculptSource(parts, materials));
  const named = (name: string) =>
    built.group.children.filter(
      (child) => child instanceof LOD && child.levels[0]?.object.name === name,
    );
  return { built, named };
}

describe("sculpted Jerónimos", () => {
  // The tile line at x = −6000 cuts the church in two.
  const { named } = build([church("w", -6040, -6000), church("e", -6000, -5950)]);

  it("gives a church cut by a tile line one tower and one portal", () => {
    const [tower] = named("jeronimos-tower");
    const [portal] = named("jeronimos-portal");
    expect(named("jeronimos-tower")).toHaveLength(1);
    expect(named("jeronimos-portal")).toHaveLength(1);
    expect(tower!.position.x).toBeLessThan(-6030);
    expect(portal!.position.z).toBeCloseTo(1100);
    expect(portal!.position.x).toBeGreaterThan(-6015);
  });

  it("hangs no windows on the cut face", () => {
    for (const row of named("jeronimos-church")) {
      const mesh = (row as LOD).levels[0]!.object as InstancedMesh;
      for (let i = 0; i < mesh.count; i++)
        expect(mesh.instanceMatrix.array[i * 16 + 12]! + row.position.x).not.toBeCloseTo(-6000, 1);
    }
  });
});
