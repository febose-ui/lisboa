import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { register } from "node:module";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

register("../tools/osm/ts-loader.mjs", import.meta.url);
const { GEOGRAPHIC_BOUNDS, chunkIdAt } = await import("../src/contracts/coordinates.ts");
const { geographicToLocal } = await import("../tools/osm/projection.ts");

const cache = ".cache/lisbon/street-inventory";
const output = "public/lisbon/street-inventory";
const service = "https://services.arcgis.com/1dSrzEWVQn5kHHyK/arcgis/rest/services";
const pageSize = 2_000;
const { west, south, east, north } = GEOGRAPHIC_BOUNDS;
const filter = {
  geometry: [west, south, east, north].join(","),
  geometryType: "esriGeometryEnvelope",
  spatialRel: "esriSpatialRelIntersects",
  inSR: "4326",
};

const treeSpecies = new Map([
  ["jacaranda mimosifolia", 1],
  ["pinus pinea", 2],
]);
const lampTypes = new Map([
  ["poste", 0],
  ["coluna", 1],
  ["composto", 2],
]);
const layers = [
  {
    key: "trees",
    serviceName: "Ambiente_DMEVAE",
    field: "ESPECIE_VA",
    oid: "GESP_C_PK",
    info: {
      name: "Lisbon Arvoredo",
      url: "https://dados.cm-lisboa.pt/en/dataset/arvoredo",
      license: "CC0-1.0",
      attribution: "Município de Lisboa · Arvoredo",
    },
    code(value) {
      return treeSpecies.get(value) ?? (value.startsWith("eucalyptus ") ? 3 : 0);
    },
  },
  {
    key: "lamps",
    serviceName: "Equipamentos_EspacoPublico",
    field: "TIPOLOGIA",
    oid: "OBJECTID_1",
    info: {
      name: "Lisbon Candeeiros de Iluminação Pública",
      url: "https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica",
      license: "CC0-1.0",
      attribution: "Município de Lisboa · Candeeiros de Iluminação Pública",
    },
    code(value) {
      return lampTypes.get(value);
    },
  },
];

const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--offline")) {
  throw new Error("Usage: node scripts/build-lisbon-street-inventory.mjs [--offline]");
}
const offline = args.includes("--offline");

async function writeAtomic(path, text) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text);
  await rename(temporary, path);
}

async function readOrFetch(layer, file, params, validate) {
  const path = join(cache, layer.key, file);
  try {
    const data = await readFile(path, "utf8");
    return { value: validate(JSON.parse(data)), bytes: Buffer.byteLength(data), cached: true };
  } catch (error) {
    if (error.code !== "ENOENT" || offline)
      throw new Error(`Invalid or missing ${path}`, { cause: error });
  }
  const url = `${service}/${layer.serviceName}/FeatureServer/0/query?${new URLSearchParams({
    ...filter,
    ...params,
  })}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.text();
      const value = validate(JSON.parse(data));
      await writeAtomic(path, data);
      return { value, bytes: Buffer.byteLength(data), cached: false };
    } catch (error) {
      if (attempt === 2)
        throw new Error(`Could not acquire ${layer.key}/${file}`, { cause: error });
      await delay(1_000 * (attempt + 1));
    }
  }
}

function readIds(result, layer) {
  const ids = result.objectIds;
  if (
    result.objectIdFieldName !== layer.oid ||
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.some((id) => !Number.isSafeInteger(id) || id < 1) ||
    new Set(ids).size !== ids.length
  ) {
    throw new Error(`Invalid ${layer.key} object ID list`);
  }
  return ids.sort((a, b) => a - b);
}

function readPage(result, ids, layer) {
  if (result.type !== "FeatureCollection" || !Array.isArray(result.features)) {
    throw new Error(`Invalid ${layer.key} feature page`);
  }
  const records = result.features.sort((a, b) => a.id - b.id);
  if (records.length !== ids.length || records.some(({ id }, index) => id !== ids[index])) {
    throw new Error(`Unexpected ${layer.key} IDs in ${ids[0]}–${ids.at(-1)}`);
  }
  return records;
}

function projectFeature(record, layer) {
  const [longitude, latitude] = record.geometry?.coordinates ?? [];
  if (
    record.geometry?.type !== "Point" ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    longitude < west ||
    longitude > east ||
    latitude < south ||
    latitude > north
  ) {
    throw new Error(`Invalid ${layer.key} point ${record.id}`);
  }
  const code = layer.code(
    String(record.properties?.[layer.field] ?? "")
      .trim()
      .toLowerCase(),
  );
  if (code === undefined) return null;
  const { x, z } = geographicToLocal({ latitude, longitude });
  return [Math.round(x * 10) / 10, Math.round(z * 10) / 10, code];
}

async function loadLayer(layer) {
  const snapshot = await readOrFetch(
    layer,
    "ids.json",
    { f: "json", where: "1=1", returnIdsOnly: "true" },
    (result) => readIds(result, layer),
  );
  const ids = snapshot.value;
  console.log(`${layer.key}: ${ids.length} source IDs`);
  const pages = [];
  for (let offset = 0; offset < ids.length; offset += pageSize) {
    pages.push(ids.slice(offset, offset + pageSize));
  }
  let bytes = snapshot.bytes;
  let downloads = Number(!snapshot.cached);
  const points = [];
  for (let offset = 0; offset < pages.length; offset += 3) {
    const results = await Promise.all(
      pages.slice(offset, offset + 3).map((page) =>
        readOrFetch(
          layer,
          `${page[0]}-${page.at(-1)}.geojson`,
          {
            f: "geojson",
            where: `${layer.oid} >= ${page[0]} AND ${layer.oid} <= ${page.at(-1)}`,
            outFields: `${layer.oid},${layer.field}`,
            orderByFields: `${layer.oid} ASC`,
            outSR: "4326",
            resultRecordCount: String(pageSize),
          },
          (result) => readPage(result, page, layer),
        ),
      ),
    );
    for (const result of results) {
      bytes += result.bytes;
      downloads += Number(!result.cached);
      for (const feature of result.value) {
        const point = projectFeature(feature, layer);
        if (point) points.push(point);
      }
    }
  }
  console.log(
    `${layer.key}: packed ${points.length} of ${ids.length} · ${bytes} source bytes · ${downloads} downloads`,
  );
  return points;
}

const started = performance.now();
const [trees, lamps] = await Promise.all(layers.map(loadLayer));
const tiles = new Map();
for (const [key, points] of Object.entries({ trees, lamps })) {
  for (const point of points) {
    const [x, z] = point;
    const id = chunkIdAt({ x, z });
    const tile = tiles.get(id) ?? { trees: [], lamps: [] };
    tile[key].push(point);
    tiles.set(id, tile);
  }
}

const chunkIds = [...tiles.keys()].sort();
let outputBytes = 0;
for (let offset = 0; offset < chunkIds.length; offset += 40) {
  await Promise.all(
    chunkIds.slice(offset, offset + 40).map(async (id) => {
      const text = `${JSON.stringify(tiles.get(id))}\n`;
      outputBytes += Buffer.byteLength(text);
      await writeAtomic(join(output, `${id}.json`), text);
    }),
  );
}
const index = `${JSON.stringify({ version: 1, sources: layers.map(({ info }) => info), tiles: chunkIds })}\n`;
await writeAtomic(join(output, "index.json"), index);
outputBytes += Buffer.byteLength(index);
console.log(
  `Wrote ${chunkIds.length} tiles · ${outputBytes} output bytes · ${Math.round(performance.now() - started)} ms`,
);
