import { readFileSync } from "node:fs";
import { BufferAttribute, BufferGeometry } from "three";
import { expect, it } from "vitest";
import { withoutLeaves } from "./trees";
import { STREET_MODELS } from "./street-models";
import { TREE_SPECIES } from "./vegetation";

function nodesOf(name: string) {
  const file = readFileSync(`src/assets/models/${name}.glb`);
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString()) as {
    nodes: { name: string; mesh: number }[];
    meshes: { primitives: { indices: number }[] }[];
    accessors: { count: number }[];
  };
  return new Map(
    json.nodes.map((node) => [
      node.name,
      json.meshes[node.mesh]!.primitives.reduce(
        (sum, { indices }) => sum + json.accessors[indices]!.count / 3,
        0,
      ),
    ]),
  );
}

it("ships every tree level the game looks up, each far cheaper than the last", () => {
  const nodes = nodesOf("trees");
  for (const species of TREE_SPECIES) {
    const levels = [0, 1, 2, 3].map((level) => nodes.get(`${species}-${level}`)!);
    expect(levels[0]).toBeLessThan(5000);
    expect(levels[3]).toBeLessThan(90);
    for (let level = 1; level < 4; level++)
      expect(levels[level]).toBeLessThan(levels[level - 1]! * 0.45);
  }
});

it("ships every street piece and monument level", () => {
  const street = nodesOf("street");
  for (const name of STREET_MODELS) expect(street.has(name), name).toBe(true);
  for (const [file, names] of [
    ["arch", ["arch", "arch-1", "arch-2"]],
    ["belem", ["stone", "stone-1", "stone-2", "collider"]],
    ["statue", ["stone", "stone-1", "stone-2", "bronze", "bronze-1", "bronze-2", "collider"]],
  ] as const) {
    const nodes = nodesOf(file);
    for (const name of names) expect(nodes.has(name), `${file} ${name}`).toBe(true);
  }
});

it("drops only the leaf cards for the opaque shadow", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(27), 3));
  geometry.setAttribute(
    "uv",
    new BufferAttribute(
      new Float32Array([-1, 0, -1, 0, -1, 0, 3, 0, 3, 0, 3, 0, 0, 0, 1, 0, 1, 1]),
      2,
    ),
  );
  geometry.setIndex([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect([...withoutLeaves(geometry).getIndex()!.array]).toEqual([0, 1, 2, 3, 4, 5]);
});
