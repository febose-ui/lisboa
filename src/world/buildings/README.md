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

const fixture = loadBuildingsFixture("grey-district"); // or "seam-block" / "dense-blocks"
const material = createBuildingMassingMaterial();
const { group, totals } = buildBuildingsGroup(fixture.chunks, material, {
  sampler: fixture.sampler, // optional TerrainSampler for foundations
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
  a 0.25 m skirt when `TerrainSampler` is injected.

## Counters

`BuildingsMeshStats` reports buildings, accepted/rejected/clamped footprints, wall quads, roof
triangles, skipped seam walls, vertices, triangles, draw calls, estimated bytes, Y range and build
milliseconds. The demo prints the same values plus renderer draw calls and frame time.

## Deferred

Procedural Pombaline facades, azulejo panels, balconies, terracotta pitched roofs, shop fronts,
pastel palettes, night window lighting, instancing and batching are later milestones. Round 1 keeps
the shared material grey and uses one mesh per chunk.
