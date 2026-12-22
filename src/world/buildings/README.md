# W05 buildings

Round 1 ships grey extruded massing for `WorldChunk.buildings` on contract 0.1.0.

```sh
npm run dev
# open http://127.0.0.1:5173/demo/buildings.html
npm test -- src/world/buildings
```

## API

```ts
import {
  buildBuildingsGroup,
  createBuildingMassingMaterial,
  loadBuildingsFixture,
} from "./src/world/buildings";

const fixture = loadBuildingsFixture("grey-district"); // or "seam-block" / "dense-blocks" / "roof-study"
const material = createBuildingMassingMaterial();
const { group, totals } = buildBuildingsGroup(fixture.chunks, material, {
  sampler: fixture.sampler, // optional TerrainSampler for foundations
  pitchedRoofs: true, // opt-in; omit or false for the round-1 flat massing
});
scene.add(group);
// later
disposeBuildingsGroup(group);
material.dispose();
```

- `buildChunkBuildingGeometry(chunk, options)` returns a world-space `BufferGeometry`, warnings and
  `ChunkBuildingsStats`. One geometry becomes one draw call.
- `buildChunkBuildings(chunk, material, options)` wraps it in a shadow-casting mesh.
- `buildBuildingsGroup(chunks, material, options)` builds all chunks and sums the counters.
- `resolveBuildingHeight({ footprint, tags }, options)` exposes tag and district resolution without
  touching Three.js.
- `validateFootprint`, `triangulateFootprint` and `footprintSamplePoints` are reusable polygon
  helpers.

### Height resolution

1. `height` (metres, or a `ft` / `'` suffix), otherwise
2. `building:levels` with a taller ground floor plus `roof:levels`, otherwise
3. district fallback (`pombaline`, `chiado`, `alfama`, `monsanto`, `alfragide`, `urban`).

`min_height` lifts the base; malformed tags fall through. Heights are clamped to 2.5–300 m and the
stats count clamped footprints.

### Geometry rules

- Outer rings are normalised open, positive (x, z) area. Courtyards are negative and get inward
  facing walls.
- Roofs use Three's earcut wrapper; triangles are rewound to face +Y.
- Non-finite, short, zero-area, self-intersecting, outside-hole and overlapping-hole footprints are
  rejected with a warning instead of producing NaNs.
- Walls whose edge lies on the chunk boundary are skipped because W02 clips features at tile seams;
  the neighbouring chunk draws the continuation. `skipSeamWalls: false` keeps them. This assumes the
  neighbouring tile is loaded; at the outer edge of the full world, pass `false` if an end wall is
  required.
- LOD 0 keeps courtyard walls and roof openings, LOD 1 drops courtyard walls, LOD 2 also fills
  courtyard openings. Outer walls never change, so shared seams stay aligned.
- Foundation walls reach the lowest sampled ground under the footprint (including courtyards), with
  a 0.25 m skirt when `TerrainSampler` is injected. Roofs clear the highest ground by 2.6 m.

### Pitched roofs (opt-in)

`pitchedRoofs: true` replaces the flat cap on supported buildings with modest original geometry.
The default is `false`, so every existing caller keeps byte-identical round-1 massing.

- Shapes: `roof:shape=gabled|hipped|pyramidal|skillion`, plus `skillion` aliases `shed` and
  `lean_to`. Missing shapes use a conservative default: gabled on long rectangles (aspect ≥ 1.15),
  hipped on square-ish ones.
- Tags: `roof:height` sets the roof rise; otherwise `roof:levels`,
  `roof:angle`, or a 30° pitch scaled by the slope run. `roof:direction` is a compass bearing or
  N/NE/… for the downhill direction. The planner selects the closest footprint axis for the ridge.
  `roof:orientation=along|across`
  rotates the ridge relative to the long side when no direction is tagged.
- Heights: the ridge always stays at `resolveBuildingHeight().topY`, so an explicitly tagged total
  height is preserved. Walls stop at the eave (`topY - roof rise`) and the roof occupies the
  difference; roofs never take more than 45% of the building height.
- Irregular plans (courtyards, L and T shapes, crescents) go to `planHippedRoof`, which uses the
  straight skeleton in `skeleton.ts`: every wall's eave moves inward at the same speed. Roofs too
  deep for the height limit are levelled off, and `mansard` and `gambrel` get a steep lower slope.
- Fallbacks (flat roof): `flat`, domes and other curved shapes, untagged irregular buildings over
  26 m, `paint.flatRoof`, degenerate slivers and outlines the skeleton cannot cover.
- Buildings cut by a tile edge need `whole`, a lookup of the uncut outline and its ground range.
  Height, paint and roof then come from the whole building, the roof is clipped to the tile, and
  no wall is drawn along the cut. Without it they stay flat.
- LOD 0 and LOD 1 keep pitched roofs; LOD 2 is the flat solid block.
- Roof planes are up-facing, gable and mono-pitch fills use the wall tint, all in the same chunk
  mesh and draw call. The optional `buildingGable` attribute marks the fills for the facade shader.

`BuildingsMeshStats` adds `pitchedRoofs` and `roofGableTriangles`. `planPitchedRoof` and the tag
parsers are exported for tests and future facade work.

## Counters

`BuildingsMeshStats` reports buildings, accepted/rejected/clamped footprints, wall quads, roof
triangles, pitched roofs, gable triangles, skipped seam walls, vertices, triangles, draw calls,
estimated bytes, Y range and build milliseconds. The demo prints the same values plus renderer draw
calls and frame time.

## Deferred

Roof overhangs/eaves, terracotta roof colours, procedural Pombaline facades, azulejo panels,
balconies, shop fronts, pastel palettes, night window lighting, instancing and batching are later
milestones. Pitched roofs are currently opt-in and share the grey massing material.
