import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { afterEach, expect, it } from "vitest";

const exec = promisify(execFile);
const script = fileURLToPath(
  new URL("../../scripts/build-lisbon-street-inventory.mjs", import.meta.url),
);
const roots: string[] = [];

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "lisboa-street-inventory-"));
  roots.push(root);
  const cache = join(root, ".cache/lisbon/street-inventory");
  return { root, cache, output: join(root, "public/lisbon/street-inventory") };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

async function seedLayer(
  cache: string,
  name: "trees" | "lamps",
  types: string[],
  omitLastFeature = false,
) {
  const directory = join(cache, name);
  const objectIdFieldName = name === "trees" ? "GESP_C_PK" : "OBJECTID_1";
  const field = name === "trees" ? "ESPECIE_VA" : "TIPOLOGIA";
  const objectIds = types.map((_, index) => index + 1);
  const features = objectIds.map((id, index) => ({
    type: "Feature",
    id,
    geometry: { type: "Point", coordinates: [-9.13649, 38.707616] },
    properties: { [field]: types[index] },
  }));
  if (omitLastFeature) features.pop();
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(join(directory, "ids.json"), JSON.stringify({ objectIdFieldName, objectIds })),
    writeFile(
      join(directory, `1-${types.length}.geojson`),
      JSON.stringify({ type: "FeatureCollection", features }),
    ),
  ]);
}

it("rebuilds mapped species and freestanding lamps in the origin tile from cache", async () => {
  const { root, cache, output } = await fixture();
  await Promise.all([
    seedLayer(cache, "trees", [
      "Acer negundo",
      "Jacaranda mimosifolia",
      "Pinus pinea",
      "Eucalyptus globulus",
    ]),
    seedLayer(cache, "lamps", ["Poste", "Coluna", "Composto", "Consola", "Equipamento"]),
  ]);

  const { stdout } = await exec(process.execPath, [script, "--offline"], { cwd: root });
  expect(stdout.match(/0 downloads/gu)).toHaveLength(2);
  expect(JSON.parse(await readFile(join(output, "index.json"), "utf8"))).toMatchObject({
    version: 1,
    sources: [{ license: "CC0-1.0" }, { license: "CC0-1.0" }],
    tiles: ["0,0"],
  });
  const tile = await readFile(join(output, "0,0.json"), "utf8");
  expect(JSON.parse(tile)).toEqual({
    trees: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 2],
      [0, 0, 3],
    ],
    lamps: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 2],
    ],
  });
  await exec(process.execPath, [script, "--offline"], { cwd: root });
  expect(await readFile(join(output, "0,0.json"), "utf8")).toBe(tile);
});

it("rejects a page with a missing source ID before publishing an index", async () => {
  const { root, cache, output } = await fixture();
  await Promise.all([
    seedLayer(cache, "trees", ["Acer negundo", "Pinus pinea"], true),
    seedLayer(cache, "lamps", ["Poste"]),
  ]);

  await expect(exec(process.execPath, [script, "--offline"], { cwd: root })).rejects.toMatchObject({
    stderr: expect.stringContaining("Unexpected trees IDs in 1–2"),
  });
  await expect(readFile(join(output, "index.json"))).rejects.toMatchObject({ code: "ENOENT" });
});
