# W01 geodata pipeline (`tools/osm`, `tools/dem`)

Repeatable OpenStreetMap + Copernicus GLO-30 extraction and normalization for the
contract bbox (**38.68–38.78 N, −9.25 to −9.12 E**). The output is the shared
`NormalizedWorldData` shape from `src/contracts` (contract **0.1.0**), projected to
**WGS84 / UTM zone 29N (EPSG:32629)** and the LISBOA local metre frame
(+X east, +Y up, +Z south, origin at Praça do Comércio).

Everything under `.cache/` is a source cache or a generated world file and is
excluded from Git by the root `.gitignore`. No downloaded geodata is committed.

## Run it

```bash
# Full pipeline: fetch/cache sources, normalize, write world + preview + meta
node tools/osm/cli.mjs world

# Download/cache only
node tools/osm/cli.mjs fetch

# Projection control points only (no network)
node tools/osm/cli.mjs verify
```

Requires Node 22+ (tested with Node 24) and the pinned dependencies. The CLI runs
TypeScript directly through Node's type stripping; `tools/osm/ts-loader.mjs` only
adds extensionless `.ts` resolution so the same files type-check under the root
`tsconfig.json`.

Options:

| Flag                | Default                              | Meaning                                  |
| ------------------- | ------------------------------------ | ---------------------------------------- |
| `--out <path>`      | `.cache/world/normalized-world.json` | authoritative `NormalizedWorldData` JSON |
| `--preview <path>`  | `.cache/world/preview.json`          | simplified browser demo JSON             |
| `--meta <path>`     | `.cache/world/world.meta.json`       | provenance and run statistics            |
| `--step <metres>`   | `30`                                 | heightmap spacing                        |
| `--osm-cache <dir>` | `.cache/osm`                         | Overpass response cache                  |
| `--dem-cache <dir>` | `.cache/dem`                         | GeoTIFF cache                            |
| `--refresh`         | off                                  | ignore cached source responses           |
| `--quiet`           | off                                  | final summary only                       |

`node tools/osm/cli.mjs world --out /tmp/world.json --preview /tmp/preview.json`
places outputs anywhere; the defaults stay out of the repository tree.

## Outputs

`normalized-world.json` — `NormalizedWorldData`:

- `roads`: 52,395 OSM ways (302,860 vertices), split into contract road classes
  with lanes, oneway, speed, layer, bridge and tunnel.
- `buildings`: 62,985 footprints (426,115 vertices), including multipolygon
  relations and inner courtyards.
- `landuse`: 8,403 OSM landuse / natural-terrain / leisure polygons.
- `water`: 342 polygons (8 clipped to the bbox). The Tagus estuary comes from OSM
  water multipolygon `relation/22661194` (23.87 km² inside the bbox); the rest are
  ponds, reservoirs, docks and basins.
- `rail`: 951 rail/tram/light-rail/funicular lines.
- `pois`: 39,911 nodes/way-centres (amenity, tourism, historic, leisure, shop,
  office, craft, stations/tram stops).
- `heightmap`: 380 × 373 samples at 30 m, row-major from `minZ`/`minX`, no missing
  samples in the cached run, −3.22 m to 511.34 m.
- `sources`: OSM (ODbL) and Copernicus GLO-30 attribution strings.

`world.meta.json` records the exact source layers (URL, bytes, SHA-256, OSM base
timestamp), DEM tile hash, download timestamps, projection control checks,
heightmap statistics, feature counts and the output hash.

Measured on 2026-12-10:

| Step                     | Value                                          |
| ------------------------ | ---------------------------------------------- |
| OSM source cache         | 164,782 unique elements, 129.2 MiB, 104 layers |
| OSM base timestamp       | 2026-12-10T12:22:00Z                           |
| Copernicus tile          | 8,966,215 bytes, SHA-256 `5679589263f1…`       |
| Full JSON                | 66.7 MiB                                       |
| Preview JSON             | 24.5 MiB                                       |
| Normalize + write (warm) | 2.2 s                                          |
| Normalize + write (cold) | 43.0 s                                         |
| Draw calls / triangles   | n/a — offline pipeline                         |

## Pipeline

1. **Fetch OSM** (`fetch.ts`). 4 × 4 sub-bboxes for roads, buildings, areas and
   POIs; water ways once for the full bbox; water relations without member
   geometry, then their member ways by id in batches. Every response is cached
   individually and merged/deduplicated by `type/id`. Failed sub-bboxes split
   recursively (up to depth 3) before giving up.
2. **Fetch DEM** (`tools/dem/fetch.ts`). One Copernicus GLO-30 COG tile
   (`Copernicus_DSM_COG_10_N38_00_W010_00_DEM`), cached with SHA-256.
3. **Read DEM** (`tools/dem/geotiff.ts`). Minimal GeoTIFF reader: Float32,
   tiled, Deflate, floating-point predictor 3, EPSG:4326. Only the needed pixel
   window is decoded.
4. **Normalize** (`normalize.ts`, `geometry.ts`, `tag-mapping.ts`). Ring
   stitching for unordered/reversed multipolygon members, hole assignment,
   clipping of water to the world rectangle, stable `way/…` and `relation/…`
   ids, deterministic sorting.
5. **Heightmap** (`heightmap.ts`). Snapped 30 m local grid; each node converted
   back to WGS84 and bilinearly sampled from the DEM.
6. **Write** (`cli.ts`, `preview.ts`, `provenance.ts`). Compact JSON, simplified
   preview, provenance metadata.

## Projection and control points

The projection is implemented locally with the standard transverse Mercator
series (Snyder) so the pipeline has no runtime projection dependency. It is
verified against the pinned `proj4` 2.23.0 dependency for every control point and
a 5 × 5 grid across the bbox (budget < 1 mm):

| Control point                  | Latitude  | Longitude | Easting (m)   | Northing (m)   | Error    |
| ------------------------------ | --------- | --------- | ------------- | -------------- | -------- |
| Praça do Comércio (origin)     | 38.707616 | −9.13649  | 488132.601583 | 4284340.07058  | 118.1 µm |
| Belém Tower                    | 38.6916   | −9.216    | 481215.249238 | 4282576.144925 | 117.3 µm |
| Cristo Rei                     | 38.6786   | −9.1714   | 485091.258006 | 4281125.400327 | 118.0 µm |
| Monsanto viewpoint             | 38.7286   | −9.19     | 483484.893257 | 4286676.867243 | 118.3 µm |
| Lisbon Airport                 | 38.7742   | −9.1342   | 488342.540288 | 4291728.350229 | 118.7 µm |
| Marquês de Pombal              | 38.7255   | −9.15     | 486961.196401 | 4286326.418689 | 118.6 µm |
| bbox NW / NE / SW / SE corners |           |           |               |                | < 120 µm |

The grid cross-check with `proj4` stays below 1 mm. Run
`node tools/osm/cli.mjs verify` to print the current table.

Local frame: `x = easting − 488132.60158269166`,
`z = 4284340.070580035 − northing`. World bounds are snapped outwards to the
30 m heightmap grid: X −9900…1470 m, Z −8070…3090 m.

## Elevation

Copernicus GLO-30 is a **DSM** on the **EGM2008 orthometric** vertical datum;
heights are copied through unchanged (Y metres). The 30 m sample grid is
bilinear. The DSM includes vegetation and structures, so canopy and towers can
read higher than terrain (for example the Monsanto transmitter area). Vertical
datum, tile id, source URL and SHA-256 are recorded in `world.meta.json`.

## Source licences

- **OpenStreetMap** — data © OpenStreetMap contributors, available under the
  Open Database Licence (ODbL) 1.0. Any map or game screen using this data must
  display “© OpenStreetMap contributors” and keep derived databases under ODbL.
- **Copernicus GLO-30 DEM** — © DLR e.V. 2010–2014 and © Airbus Defence and
  Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA;
  all rights reserved. Attribution is required. The tile is the 2021 release.

Both licence strings and attributions are emitted in `NormalizedWorldData.sources`
and in the demo credits.

## Real download results and remote blockers (2026-12-10)

Public Overpass availability was the limiting factor. Measured from this
workstation:

- `overpass-api.de`, `z.overpass-api.de`, `lz4.overpass-api.de` — HTTP 200 with
  `{"error": "Your queries are permanently banned from overpass-api.de…"}` for
  this network. **No queries can be served.**
- `overpass.private.coffee` and `overpass.kumi.systems` — return an Overpass XML
  error: `runtime error: open64: 2 No such file or directory
/opt/osm/db//osm3s_osm_base`; the database is unavailable.
- `overpass.osm.ch` — responds, but is a Switzerland-only extract and returns
  zero Lisbon elements.
- `maps.mail.ru/osm/tools/overpass` / `maps.vk.com/osm/tools/overpass` — the only
  working global endpoint. It intermittently returns nginx 504 or
  `Dispatcher_Client::request_read_and_idx::timeout` under load. The fetcher
  retries with backoff, uses small sub-bboxes, splits on failure, and separates
  water relations from their ~490 member ways. With those measures the full bbox
  was downloaded successfully (OSM base 2026-12-10T12:22:00Z).

Re-running `world`/`fetch` reuses the cache and only retries missing layers.
Use `--refresh` only when a fresh OSM snapshot is required.

## Tests

Offline and deterministic (`npm test`):

- `projection.test.ts` — origin, control points, proj4 grid, inverse round-trip,
  grid snapping.
- `geometry.test.ts` — area, containment, ring stitching (including reversed
  segments), hole assignment, clipping, simplification.
- `normalize.test.ts` — road tag mapping, building holes, landuse/water split,
  rail/POI filters, deterministic ordering, heightmap completeness, preview,
  separately fetched relation members.
- `fetch.test.ts` — query construction, bbox splitting, cache hits, endpoint
  fallback, exact failure reporting, invalid HTML rejection.
- `geotiff.test.ts` — Deflate + predictor 3, sub-windows, predictor 1, no-data,
  plus an optional check against the real cached DEM tile.

## Verification

Historical recovery baseline, before the TIFF decoder correction, in a fresh isolated checkout with the source cache
mounted read-only:

- **W01 tests**: 5 files / 33 tests pass (`npx vitest run tools/osm tools/dem`),
  including the real cached Copernicus tile check (not skipped). The whole
  repository runs 23 files / 175 tests. `npm run lint`, `npm run format:check`
  and `npm run build` are clean.
- **Warm regeneration**: `node tools/osm/cli.mjs world --quiet` with the recovered
  cache reproduces `normalized-world.json` byte for byte —
  SHA-256 `392de12946e9a968da096cb2b6653424cdd09e98400441418e3dc006ab6c82b6`,
  69,991,676 bytes, 8.2 s, 0 network requests.
- **Demo**: `demo/data.html` loads the 24.5 MiB generated preview in headless
  Chromium with zero console or page errors and renders both source credits.

The corrected decoder accumulates predictor 3 deltas across each full shuffled row and uses the PixelIsPoint tiepoint as a sample centre. The rebuilt 380 × 373 lattice ranges from −2.56 to 265.11 m with no missing samples. The decoder tests compare source raster values to independent libtiff readings. [GDAL PixelIsPoint reference](https://gdal.org/en/stable/development/rfc/rfc33_gtiff_pixelispoint.html)

Frame, elevation and attribution recap: local metres in EPSG:32629 with the
origin at Praça do Comércio (38.707616 N, −9.13649 E), +X east and +Z south;
Y is Copernicus GLO-30 DSM metres on the EGM2008 orthometric datum, unchanged
from the source; OSM is ODbL 1.0 (“© OpenStreetMap contributors”) and the DEM
requires the DLR/Airbus Copernicus attribution above. Both strings travel in
`NormalizedWorldData.sources` and `world.meta.json`.

## Coverage decomposition

The contract bbox (0.13° × 0.10°) projects to a local rectangle of
11,370 m × 11,160 m (X −9900…1470 m, Z −8070…3090 m; 126.9 km²), i.e. 46 × 46
half-open 250 m chunks (2,116) and a 380 × 373 heightmap at 30 m (141,740
samples, none missing). The download is decomposed, not the output:

- 4 × 4 sub-bboxes × 4 vector layers = 64 jobs; water ways once for the whole
  bbox and water relations once without member geometry; 29 member-way batches
  of 20 ids. Two sub-bboxes were retried as 2 × 2 children, so a cached run
  records 104 layers (19 roads, 19 buildings, 16 areas, 19 POIs, 1 waterways,
  1 water relations, 29 water members) holding 164,782 unique elements.
- Excluded by design: 12 open multipolygon rings, 104 areas below the minimum
  area, 2 empty relations; 8 water polygons are clipped at the world edge and
  315 road ways extend slightly outside it, because OSM ways are kept whole.
  Coastline ways are not polygonized, so the Tagus comes from
  `relation/22661194` and other water polygons only.

## Demo

`demo/data.html` renders the generated preview (`.cache/world/preview.json`) and
falls back to the committed synthetic fixture
`tools/osm/fixtures/demo-world.json`. Start Vite (`npm run dev`), open
`/demo/data.html`, then pan/zoom and click a POI or building.

## Limits

- Features are selected by the queries listed in `fetch.ts`; OSM data is kept as
  supplied (coordinates rounded to millimetres) and not clipped except water.
  Ways can extend slightly outside the bbox, as OSM ways do.
- Coastline ways are not polygonized. Water comes from OSM water polygons; the
  Tagus estuary is present as `relation/22661194`.
- Building height is not invented by W01; only OSM tags are carried. Deriving
  massing height belongs to W05.
- Traffic lights, turn restrictions, lanes-per-direction and route relations are
  outside W01's contract.
- The preview is intentionally simplified (sampled buildings, simplified rings,
  reduced tags) and is not authoritative; use `normalized-world.json`.
