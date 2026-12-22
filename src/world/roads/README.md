# W04 · Roads

Runtime road graph and road meshes for LISBOA. Everything here consumes
`src/contracts` only; the serialized `RoadGraphData` shipped by W02 is parsed from
JSON, never imported from another worker's modules.

## API

```ts
import {
  buildRoadMeshes,
  createRoadGraph,
  parseRoadGraphData,
  validateLisbonLandmarks,
} from "./src/world/roads";

const data = parseRoadGraphData(await (await fetch("/world/road-graph.json")).text());
const graph = createRoadGraph(data);
const nearest = graph.nearestNode({ x, z }, 40);

// `terrain` is any contract TerrainSampler, for example a ChunkStreamer.
const meshes = buildRoadMeshes(chunk, { terrain: streamer, graph });
scene.add(meshes.group);
// ...
meshes.dispose();
```

- `createRoadGraph(data)` validates ids, endpoints, junction and traffic-light
  references, then indexes outgoing/incoming edges. `outgoing(nodeId)` respects
  `oneway`: `forward` only leaves `from`, `reverse` only leaves `to`. Layer
  separation comes from the node ids themselves, so a deck node and a ground node
  at the same XZ coordinate never join.
- `parseRoadGraphData(text)` is the JSON decoder for the file named by
  `ChunkManifest.roadGraphUrl`.
- `findBridgeApproachGaps(graph)` reports deck terminals with no same-layer
  continuation and lists coincident nodes on other layers.
- `findRoundaboutRings(graph)` extracts closed one-way rings from the roundabout
  junction marks and returns them in permitted travel order.
- `validateLisbonLandmarks(graph, terrain?)` checks 25 de Abril and Marquês by name.
  It reports `pending: true` until W01/W02 ship the real extract.
- `buildStreetNetwork(edges, profileOf, keyOf)` joins two-point segments into streets
  and returns the junctions (arms with a trim distance, rounded corners) and the
  seams where one street continues as another.
- `inferRoundaboutRings(edges)` finds roundabouts in streamed tiles, which carry no
  junction marks, from one-way pieces of one way that close into a circle.
- `buildRoadMeshes(chunk, options)` returns a `THREE.Group` with up to four draw
  calls: surface, markings, kerbs and roundabout islands. Ground edges follow the
  injected sampler; `edge.bridge` decks are planar across their width and keep the
  elevation serialized on the edge points.

Pass `beyond`, the pieces from neighbouring tiles that meet a junction on this tile's
edge, so the junction gets all its arms. One tile owns each such junction and draws it.
The same pieces also let a street that continues as a different width blend to the mean
width over a taper, including across tile lines, instead of stepping at the seam.

`RoadMeshOptions`: `terrain` (required), `graph`, `beyond`, `markings`, `kerbs`,
`crossings`, `roundaboutIslands`, `includeTunnels`, `sampleStep`,
`surfaceOffset`, `markingLift`, `bridgeClearance`, `maxJunctionMarkings`.

`RoadMeshMetrics` carries edge counts, skipped tunnels, vertices, triangles per
layer, draw calls, the lowest deck clearance and build milliseconds.

## Portuguese markings

All markings are original white geometry, no external art:

- continuous edge lines with a 0.35 m inset, on primary roads and above;
- dashed lane separators for every marked lane boundary;
- solid stop bars on the arriving side of junction approaches;
- zebra crossings on residential, tertiary, secondary, unclassified and living
  street approaches;
- a dashed give-way line at roundabout entries;
- kerbs with a raised top, taller on bridges;
- a domed green island inside detected roundabouts.

Ground-level streets ease onto a ramp's serialized height over 18 m, so the two
surfaces meet without a step.

## Bridge approaches: required topology data

W02 qualifies every node id by layer (`n:<osm>@<layer>`) and only shares nodes
with the same id. That is exactly what keeps a bridge from joining the road below,
but it also means **the deck is isolated unless the data includes its approaches**.
If a bridge way (`layer=1`) ends at the same OSM node as a ground way (`layer=0`),
the builder emits `n:…@0` and `n:…@1` with no edge between them.

`findBridgeApproachGaps` is the check to run on real data. For every bridge edge it
looks for same-layer neighbours at both terminals and reports the ones with none,
together with any coincident node on another layer. The W04 fixture
`createLayerCrossingFixture` proves the negative case (two gaps, no join); the demo
fixture carries explicit ramp connectors and proves the positive case (zero gaps).

The integration fix needs one of these, in order of preference:

1. **Preferred, no contract change.** W02 emits a short connector `RoadEdge` at
   each bridge/viaduct abutment where a bridge way meets a ground way at a shared
   OSM node. The connector keeps the deck layer, runs from the ground node id to the
   deck node id, and carries the bridge class. Only emit it when one way is
   `bridge=yes`/`viaduct` and the other is not, so overpasses that must not join stay
   separate. The demo fixture's `fixture/bridge/west-approach` and
   `east-approach` edges are the shape of that output.
2. **Deck elevation.** `RoadEdge.points[].y` is the deck elevation source. W02
   currently fills every point with the DEM sample, so a deck over the Tagus would
   sit at water/ground level and undulate. W02 should write the deck profile
   (interpolated between abutment elevations, or a supplied bridge profile) into
   the bridge edge points. W04 already averages nothing: it keeps the serialized
   deck y, stays flat across the width, and lifts the whole deck if
   `bridgeClearance` would put it under terrain. If a separate field is preferred,
   the exact contract change to request from the lead is an optional
   `deck?: { startY: number; endY: number }` on `RoadEdge`.
3. **Roundabout classification.** `RoadJunction.kind` must be `roundabout` for every
   node on a `junction=roundabout` way, as W02 already does, and ring edges must keep
   their `oneway` tag. Without that, W04 falls back to intersections and no island is
   generated.

## Fixtures

`src/world/roads/fixtures.ts` is original CC0 synthetic data, not OSM or Copernicus:

- `createRoadsFixture()`: 500 m block with a four-lane avenue, a lower road, a
  bridge deck on layer 1 with ramp approaches, an eight-node one-way roundabout,
  a reverse one-way street, a terrain-following diagonal and a tunnel.
- `createLayerCrossingFixture()`: minimal bridge-over-road proof. Deck and lower
  road share an XZ coordinate on different layers and never join.
- `createLandmarkFixture()`: 2 km named bridge and a 55 m one-way roundabout used to
  exercise the real-data validator before the extract arrives.

## Demo

```sh
npm run dev
# open http://localhost:5173/demo/roads.html
```

Drag to orbit, wheel to zoom, use the buttons to toggle markings, kerbs and the
roundabout island or rebuild. The panel reports build time, draw calls, triangles,
frame time, graph size, roundabout rings, deck clearance and approach gaps.

## Measured fixture cost

`createRoadsFixture` on this checkout, without a graph (so no islands): 29 serialized
edges (28 rendered, one tunnel omitted), 15,790 triangles (5,630 surface, 3,084
markings, 7,076 kerbs and piers), 47,370 vertices, 3 draw calls, about 50 ms to
build. `createLayerCrossingFixture` is 3,240 triangles and 3 draw calls. The demo adds a
101×101 local terrain mesh for context; in headless software Chromium it renders at
0.3 ms CPU frame time and single-digit FPS, so that number is not a hardware
performance claim.

## Checks

```sh
npx vitest run src/world/roads
npm run lint
npm run format:check
npm run build
npm test
```

## Pending real data

Marquês de Pombal and 25 de Abril can only be signed off once W01/W02 ship the real
extract. Run `validateLisbonLandmarks(createRoadGraph(parseRoadGraphData(json)),
terrain)` against that data; it verifies the named deck length, layer, flatness,
clearance and approach continuity, plus the roundabout ring, one-way order, radius
and entry count. The synthetic landmark fixture passes all of those checks, but it
is not evidence about the real places.
