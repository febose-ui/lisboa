// Append an independently regenerable Almada corridor to the existing Lisbon tiles.
import { register } from "node:module";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
register("../osm/ts-loader.mjs", import.meta.url);
const { buildWorld, decodeWorldChunk } = await import("../../src/world/streaming/index.ts");
const { fetchDemTile } = await import("../dem/fetch.ts");
const { readGeoTiffWindow } = await import("../dem/geotiff.ts");
const { buildHeightmap } = await import("../osm/heightmap.ts");
const { normalizeWorld } = await import("../osm/normalize.ts");
const { DEFAULT_OVERPASS_ENDPOINTS, OVERPASS_USER_AGENT } = await import("../osm/fetch.ts");
const { geoToLocal } = await import("../../src/world/geo");
const root = "public/lisbon";
const file = join(root, "manifest.json");
const base = JSON.parse(await readFile(file, "utf8"));
if (base.tileSize !== 250 || !base.sources.some((s) => s.name === "OpenStreetMap"))
  throw Error("Build the base Lisbon world first");
const cache = ".cache/almada/osm.json";
async function download(query) {
  const failures = [];
  for (const endpoint of DEFAULT_OVERPASS_ENDPOINTS) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json", "User-Agent": OVERPASS_USER_AGENT },
        body: new URLSearchParams({ data: query }),
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw Error("HTTP " + response.status);
      const raw = await response.json();
      if (raw.remark || !raw.elements?.some((w) => w.id === 683823411))
        throw Error(raw.remark ?? "Almada approach missing");
      return raw;
    } catch (error) {
      failures.push(`${endpoint}: ${error.message}`);
    }
  }
  throw Error("Almada download failed:\n" + failures.join("\n"));
}
async function mapData() {
  try {
    return JSON.parse(await readFile(cache, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const box = "38.667,-9.182,38.681,-9.165";
  const query = `[out:json][timeout:60];(way[highway](${box});way[building](${box});way[natural](${box});nwr[name~"Cristo Rei"](${box}););out geom;`;
  const raw = await download(query);
  await mkdir(".cache/almada", { recursive: true });
  await writeFile(cache, JSON.stringify(raw));
  return raw;
}
const osm = await mapData();
const dem = await fetchDemTile({ cacheDir: ".cache/dem" });
const raster = readGeoTiffWindow(await readFile(dem.path), {
  minLon: -9.185,
  minLat: 38.665,
  maxLon: -9.162,
  maxLat: 38.683,
});
const bounds = { minX: -3750, minZ: 3000, maxX: -2750, maxZ: 4250 };
const { heightmap, stats } = buildHeightmap(raster, bounds, 5);
if (stats.missing) throw Error("Missing Copernicus samples");
const old = new Map();
for (let x = -15; x <= -12; x++)
  old.set(
    x,
    decodeWorldChunk(await readFile(join(root, "chunks", x + "_12.l0.bin"))).terrain.heightmap,
  );
const statue = geoToLocal(38.678606, -9.171337);
const nearest = (x, z) =>
  heightmap.samples[Math.round((z - 3000) / 5) * heightmap.columns + Math.round((x + 3750) / 5)];
// Use surrounding ground rather than the DSM return on top of the monument.
const ring = Array.from({ length: 24 }, (_, i) =>
  nearest(
    statue.x + 55 * Math.cos((i * Math.PI) / 12),
    statue.z + 55 * Math.sin((i * Math.PI) / 12),
  ),
);
const top = ring.sort((a, b) => a - b)[12];
const mix = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
for (let i = 0; i < heightmap.samples.length; i++) {
  const x = bounds.minX + (i % heightmap.columns) * 5;
  const z = 3000 + Math.floor(i / heightmap.columns) * 5;
  let h = heightmap.samples[i];
  // Retain original shared vertices on the northern seam.
  if (z < 3080) {
    const tile = old.get(Math.min(-12, Math.floor(x / 250)));
    const y = tile.samples[((z - 3000) / 5) * tile.columns + (x - tile.bounds.minX) / 5];
    h = mix(y, h, (z - 3020) / 60);
  }
  // The DSM sees the bridge superstructure. Grade the last 100 m of the
  // abutment to the measured road level, then blend back onto the A2.
  const lateral = Math.abs(x - (-3340.44 + (z - 3117.35) * 0.154));
  if (z >= 3000 && z <= 3200 && lateral < 28) {
    // A tangent-matched vertical curve at the abutment keeps both axles grounded.
    const d = z - 3117.35;
    const crest = 71.92 + 0.015 * d - 0.00155 * d * d;
    const grade =
      d < -12 ? Math.min(h, 71.51 + 0.051 * (d + 12)) : d <= 24 ? crest : 71.3872 - (d - 24) * 0.06;
    h = mix(h, grade, Math.min((z - 3000) / 30, (3200 - z) / 30, (28 - lateral) / 10));
  }
  // Flatten just the podium footprint at its DEM height.
  h = mix(h, top, (56 - Math.max(Math.abs(x - statue.x), Math.abs(z - statue.z))) / 16);
  heightmap.samples[i] = h;
}
const sources = base.sources.filter((s) => s.name !== "OpenStreetMap Almada");
sources.push({
  ...sources.find((s) => s.name === "OpenStreetMap"),
  name: "OpenStreetMap Almada",
  version: "osm_base " + osm.osm3s.timestamp_osm_base,
});
const { world, stats: features } = normalizeWorld(
  osm.elements.filter((w) => w.id !== 87891338),
  { bounds, heightmap, sources, contractVersion: base.contractVersion },
);
const build = buildWorld(world);
const extra = build.result.manifest.chunks.map((c) => ({
  ...c,
  lods: c.lods.map((l) => l && { ...l, url: "almada/" + l.url }),
}));
const ids = new Set(extra.map((c) => c.id));
const chunks = [...base.chunks.filter((c) => !ids.has(c.id)), ...extra];
await mkdir(join(root, "almada/chunks"), { recursive: true });
for (const tile of build.tiles) await writeFile(join(root, "almada", tile.path), tile.bytes);
// The base graph already contains both bridge carriageways, including their OSM
// end nodes at layer 4. Join only the ground approaches at those two nodes.
// Keep the original compressed 170 MiB graph intact and ship only the delta.
const graph = JSON.parse(build.roadGraphText);
const original = JSON.parse(await readFile(join(root, base.roadGraphUrl), "utf8"));
const nodeIds = new Set(original.nodes.map((n) => n.id));
const edgeIds = new Set(original.edges.map((e) => e.id));
const abut = new Map(
  ["25276519", "82779577"].map((id) => ["n:node/" + id + "@0", "n:node/" + id + "@4"]),
);
const nodes = graph.nodes.filter(
  (n) =>
    !nodeIds.has(n.id) &&
    !abut.has(n.id) &&
    n.position.x >= bounds.minX &&
    n.position.x < bounds.maxX &&
    n.position.z >= bounds.minZ &&
    n.position.z < bounds.maxZ,
);
for (const n of nodes) nodeIds.add(n.id);
const restricted = new Set(
  osm.elements
    .filter((e) =>
      ["no", "private", "agricultural", "forestry", "delivery", "destination"].includes(
        e.tags?.motor_vehicle ?? e.tags?.vehicle ?? e.tags?.access,
      ),
    )
    .map((e) => "way/" + e.id),
);
const edges = graph.edges
  .filter(
    (e) => !edgeIds.has(e.id) && !e.id.startsWith("ramp:") && !restricted.has(e.id.split("#")[0]),
  )
  .map((e) => ({ ...e, from: abut.get(e.from) ?? e.from, to: abut.get(e.to) ?? e.to }))
  .filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));
for (const id of abut.values())
  if (!edges.some((e) => e.from === id || e.to === id))
    throw Error("A2 abutment disconnected " + id);
const { createRoadGraph, canReach } = await import("../../src/world/roads/graph.ts");
const merged = createRoadGraph({
  ...original,
  nodes: [...original.nodes, ...nodes],
  edges: [...original.edges, ...edges],
});
if (
  !canReach(merged, "n:abut:way/10073105:node/293283782@4", "n:node/3492409175@0") ||
  !canReach(merged, "n:node/3976925797@0", "n:node/3520530790@4")
)
  throw Error("A2 graph route disconnected");
await writeFile(join(root, "almada/map.json"), JSON.stringify({ nodes, edges }));

const updated = { ...base, sources, chunks, bounds: { ...base.bounds, maxZ: bounds.maxZ } };
await writeFile(file + ".next", JSON.stringify(updated, null, 2) + "\n");
await rename(file + ".next", file);
console.log({ tiles: extra.length, total: chunks.length, top, features });
