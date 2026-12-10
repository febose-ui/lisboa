# W02 · Chunk builder and streaming

Owned paths: `tools/chunks/**` and `src/world/streaming/**`. Everything here is
original code; the fixture is synthetic and CC0. Real input is W01's
`NormalizedWorldData`; its OSM (ODbL) and Copernicus attribution is copied into
the manifest unchanged.

## Build tiles

```sh
# Original 6×6-tile fixture (36 chunks, 72 LOD files)
node tools/chunks/run.mjs --fixture --output .cache/world

# Real W01 output
node tools/chunks/run.mjs --input normalized-world.json --output dist/world

# LOD1 off, or a different edge sample count
node tools/chunks/run.mjs --fixture --no-lod1 --output .cache/world-lod0
node tools/chunks/run.mjs --fixture --lod1-samples 18 --output .cache/world-coarse
```

`run.mjs` uses the pinned Vite SSR module runner, so the TypeScript builder runs
without a separate compile step. `--json` prints a machine-readable summary.
The CLI is also importable: `tools/chunks/cli.ts` exports `main(argv, io)`.

Output layout:

```
manifest.json
road-graph.json          # serialized RoadGraphData for W04
chunks/<column>_<row>.l0.bin
chunks/<column>_<row>.l1.bin
```

Chunk URLs are relative to `manifest.json`, so the directory can be mounted at
any origin and served with a plain static server.

## Tiles

- 250 m half-open tiles from `chunkBounds`. Bounds `minX..maxX-1` belong to the
  tile; heightmap samples include the shared edge at `maxX`/`maxZ`.
- LOD0 uses 51×51 samples (5 m). LOD1 uses 26×26 samples (10 m), a subset of the
  same lattice, so shared edges match exactly at coincident samples. LOD2 is
  published as `null`; the streamer falls back to LOD1 (contract behaviour).
- Building, landuse and water polygons are clipped with Sutherland–Hodgman at
  tile edges. A feature spanning a seam produces complementary halves in each
  tile. Holes are clipped and preserved.
- Roads are split at every tile boundary. The split point becomes one shared
  node id, used by the edge in each neighbouring tile. Nodes are qualified by
  road layer (`n:<osm-node>@<layer>`), so a bridge does not merge with the road
  underneath it. Original OSM node ids stay stable, which keeps junctions
  connected across seams.
- See [Bridge approaches and deck elevation](#bridge-approaches-and-deck-elevation)
  for the abutment connectors and the serialized deck profile.
- `road-graph.json` is deterministic, sorted `RoadGraphData`: nodes, edges,
  junctions (degree ≥ 3 or roundabout) and traffic lights. W04 reads it with
  `parseRoadGraphData` or its own reader; no builder internals are required.
- Nav data is provisional: tile road endpoints and links, enough for W02 tests.
  W11 owns the sidewalk graph.

### Binary tile format (`LSB1`, version 1)

Little-endian, 16-byte header (`magic`, `u16 version`, `u16 flags`,
`u32 payload length`, `u32 FNV-1a checksum`) followed by a payload with the chunk
id, column/row, LOD, bounds, heightmap as `f32` samples (NaN = missing DEM),
roads, polygons, props and nav data. Decoding rejects wrong magic, version,
length, checksum and trailing bytes. A tile is self-describing; `decodeWorldChunk`
needs no manifest.

## Bridge approaches and deck elevation

Layer-qualified node ids keep a deck from merging into the road below, but a real
bridge must still connect where its way shares an OSM node with an approach road.
The builder handles that in two parts.

**Abutment connectors.** For each terminal of a `bridge: true` way, the builder
looks for a non-bridge way on a lower layer that contains the _same original OSM
node id_. If it finds one, it emits a short connector `RoadEdge`:

- the ground node (`n:<osm-node>@<ground-layer>`) on one end;
- a deck node (`n:abut:<road-id>:<osm-node>@<deck-layer>`) offset 12 m into the
  span on the other end;
- the bridge class, lanes and speed, `bridge: false`, and the deck layer;
- the legal travel direction, so a `oneway=forward` bridge gets ground → deck at
  the start and deck → ground at the end, `oneway=reverse` is inverted, and
  `both` stays two-way.

The horizontal offset is at least 1 µm and at most 25% of the way length, so no
connector is a zero-length drive edge. Ways that only _coincide_ at the same XZ
coordinate but have different OSM node ids are never joined. A shared node in the
middle of a bridge (an overpass crossing) is not a terminal and remains
disconnected, which is the desired layered crossing.

**Deck elevation.** `RoadEdge.points[].y` and every bridge/deck node position now
carry a deck elevation instead of the DEM sample under the span. The profile is
computed once per way before tiles are split, so both sides of a seam receive the
same value. Two sources are supported:

1. A supplied profile, which is labelled `surveyed` in `BuiltRoadGraph.decks`.
   Match by `roadId` (the `GeoRoad.id`) or by OSM `name`:

   ```json
   [
     { "roadId": "way/123456", "startY": 72.4, "endY": 74.1 },
     { "name": "Ponte 25 de Abril", "startY": 70.0 }
   ]
   ```

   ```sh
   node tools/chunks/run.mjs --input normalized-world.json \
     --bridge-profile bridges.json --output dist/world
   ```

   `startY` and `endY` are orthometric metres at the first and last point;
   `endY` defaults to `startY` for a level deck. A name match applies the same
   profile to every way with that name; if a named bridge is split into several
   OSM ways, supply only `startY` (a level deck) or match each way by `roadId`
   so the ends meet. The file may also be `{ "profiles": [ ... ] }`.
   `parseBridgeDeckProfiles` validates it.

2. No profile: the builder draws a straight deck line through the two abutment
   elevations. If that line would sit less than 6 m above any terrain sample
   under the span, the whole line is lifted by the smallest amount that restores
   the clearance, so it stays straight and meets both abutments where possible.
   `bridgeClearance` changes the 6 m guard (set it to 0 for a deck that may sit
   flush with the ground); `BuiltRoadGraph.decks` labels the result `estimated`
   and reports the way, edge ids and lifted end elevations.

**Limitations and provenance.** The estimate is a game-model height derived from
the input DEM and the abutment nodes. It is not a surveyed profile, not a
navigational clearance, and not evidence that a real bridge has been validated.
For the 25 de Abril deck in particular, the DEM is mostly the Tagus surface and
the banks; without real elevation or a surveyed profile (or W01 supplying one),
the emitted deck is only an estimate and must be reported as such. Do not claim
real-world validation from synthetic fixtures or from this estimate. The
`BridgeDeckSummary` list in `BuiltRoadGraph.decks` is the machine-readable
provenance for a build; it is intentionally not added to the contract
`RoadGraphData`, so W04 sees only the serialized points.

## Streamer

```ts
import {
  createChunkStreamer,
  createFetchChunkLoader,
  loadChunkManifest,
} from "./src/world/streaming";

const manifest = await loadChunkManifest("/world/manifest.json");
const streamer = createChunkStreamer({
  manifest,
  loader: createFetchChunkLoader("/world/manifest.json"),
  viewDistance: 480, // request tiles whose centre is inside this radius
  unloadDistance: 700, // hysteresis before eviction
  lod0Distance: 320,
  lod1Distance: 640,
  concurrency: 2, // hard cap on in-flight requests
});

await streamer.update(playerPosition); // resolves when the queue drains
streamer.getHeightAt(x, z);
streamer.raycastGround(origin, direction, 60);
```

- Requests are sorted by distance to the tile centre and limited to
  `concurrency`. Tiles outside `viewDistance` are never requested at startup.
  Loaded tiles stay until their centre leaves `unloadDistance`.
- Moving closer swaps a tile to a finer LOD; moving away swaps to a coarser one.
  The old chunk is removed and an unload event fires before the replacement load
  event.
- `dispose()` aborts in-flight requests and unloads every chunk. `update` after
  disposal is a no-op.
- `getHeightAt` and `raycastGround` are seam-aware: a point exactly on a tile
  edge is served by either loaded neighbour.
- Extra diagnostics: `onRequest`, `onError`, `diagnostics` (requests, completed,
  failed, aborted, in-flight, peak in-flight, queued, loaded) and
  `whenIdle()`. The public contract surface (`loaded`, `update`, `onLoad`,
  `onUnload`, `getHeightAt`, `raycastGround`, `dispose`) is unchanged.

## Fixture and measured results

`tools/chunks/fixture.ts` builds a 1.5 km × 1.5 km synthetic world: a 61×61
elevation lattice with a missing-sample patch, five ways crossing every seam
(including a seam-crossing diagonal and a layer-1 bridge that shares an OSM node
with the ground road), clipped buildings, a holed building, park, water, POIs
and rail. `createBridgeApproachFixture()` is a second CC0 fixture: two bridges
with shared-terminal abutments (one `oneway=forward`, one `oneway=reverse`), a
bridge deck crossing the 250 m seam, a layered underpass with no shared OSM node,
and a coincident ground node with a different OSM id. Neither fixture contains
real geodata.

Measured on 2026-12-10, Node 24.22.1, Apple silicon:

| Metric                               | Value                                                           |
| ------------------------------------ | --------------------------------------------------------------- |
| Fixture build (36 chunks, 72 files)  | 20 ms core; ~41 ms warm CLI (169 ms cold)                       |
| Bridge fixture (2 chunks, 4 files)   | 2–3 ms core; 18 edges, 22 nodes, 4 abutment ramps               |
| Total tile bytes                     | 577,172 B (~564 KiB)                                            |
| Total including manifest and graph   | 740,540 B (~723 KiB)                                            |
| Bridge fixture, estimate/profile     | 49,190 B / 49,148 B including manifest and graph                |
| Initial 9-tile load, demo settings   | 5 LOD0 + 4 LOD1, 77,749 B (~76 KiB), 13.5% of tile bytes        |
| Initial load, test settings (450 m)  | 1 LOD0 + 8 LOD1, < 80 KiB                                       |
| First request                        | centre tile `2,2`, LOD0                                         |
| Streamer update (9 tiles, in-memory) | 1.8 ms                                                          |
| Concurrency cap                      | 2, peak observed 2                                              |
| Demo after 4 s                       | 15 loaded, 205 KiB transferred, 12 unloads, zero console errors |
| Draw calls / triangles               | not applicable (offline)                                        |

The demo reports the live transferred bytes, request count, peak concurrency and
update milliseconds in its HUD.

## Checks

```sh
npx vitest run src/world/streaming tools/chunks
npm run lint
npm run format:check
npm run build
npm test
npm run smoke
```

The streaming tests cover a seam junction, seam-shared nodes, the multi-tile
fixture and, in `src/world/streaming/roadGraph.test.ts`, a connected bridge
approach, a disconnected layered crossing, a coincident-but-unrelated ground
node, and a deck profile across two tiles.

## Demo

```sh
npm run dev
# open http://localhost:5173/demo/streaming.html
```

The demo builds the fixture in the browser, streams it with artificial 40–150 ms
network latency, draws LODs and the view/unload radii, and lets you click to move
the focus or pause the automatic path.

## Licence notes

- No Rockstar/GTA material, names, logos or assets.
- The fixture is original and CC0.
- Real geodata attribution is carried from `NormalizedWorldData.sources` into
  `manifest.json`. Keep OSM/ODbL and Copernicus notices with generated tiles.
