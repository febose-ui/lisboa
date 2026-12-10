import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { register } from "node:module";
import { dirname } from "node:path";

register("../tools/osm/ts-loader.mjs", import.meta.url);
const { geographicToLocal } = await import("../tools/osm/projection.ts");
const { cleanRing, ringArea } = await import("../tools/osm/geometry.ts");

const input = process.argv[2] ?? ".cache/osm/pois-38_705000-m9_152500-38_730000-m9_120000.json";
const output = process.argv[3] ?? "public/lisbon/praca-paving.json";
const snapshot = JSON.parse(await readFile(input, "utf8"));
const way = snapshot.elements.find(({ id, type }) => id === 677181958 && type === "way");
const geometry = way?.geometry;
const first = geometry?.[0];
const last = geometry?.at(-1);
if (
  way?.tags?.place !== "square" ||
  way.tags.surface !== "sett" ||
  !geometry ||
  geometry.length < 4 ||
  geometry.some(({ lat, lon }) => !Number.isFinite(lat) || !Number.isFinite(lon)) ||
  first.lat !== last.lat ||
  first.lon !== last.lon
) {
  throw new Error(
    "Cached OSM response is missing the closed Praça do Comércio paving (way/677181958).",
  );
}

const outer = cleanRing(
  geometry.map(({ lat, lon }) => {
    const { x, z } = geographicToLocal({ latitude: lat, longitude: lon });
    return { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 };
  }),
);
if (outer.length < 3 || Math.abs(ringArea(outer)) <= 1) {
  throw new Error("The projected Praça do Comércio paving is degenerate.");
}

const paving = { id: `way/${way.id}`, tags: way.tags, footprint: { outer, holes: [] } };
await mkdir(dirname(output), { recursive: true });
const temporary = `${output}.${process.pid}.tmp`;
await writeFile(temporary, `${JSON.stringify(paving)}\n`);
await rename(temporary, output);
console.log(`Wrote ${paving.id} (${outer.length} vertices) to ${output}.`);
