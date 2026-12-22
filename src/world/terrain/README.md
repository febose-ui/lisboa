# W03 terrain

Runtime terrain for LISBOA: `HeightGrid` sampling, a contract `TerrainSampler`, per-chunk
LOD meshes and a five-way surface splat. Everything here imports `src/contracts` only.

## What is in this folder

| File                 | Purpose                                                                    |
| -------------------- | -------------------------------------------------------------------------- |
| `height-grid.ts`     | Validate a `HeightGrid`, fill nulls, piecewise-linear heights and normals. |
| `terrain-sampler.ts` | `TerrainSampler` over loaded tiles: heights, normals and ground raycasts.  |
| `mesh.ts`            | Build LOD 0/1/2 `BufferGeometry` for a `WorldChunk`, with optional skirts. |
| `splat.ts`           | Classify asphalt, calçada, grass, forest floor and dirt per vertex.        |
| `material.ts`        | `MeshStandardMaterial` that blends the five surfaces from `aSplat`.        |
| `fixtures.ts`        | Real elevation fixtures and an authored demo overlay.                      |
| `demo/main.ts`       | Terrain demo scene. Served at `/demo/terrain.html` by the Vite dev server. |

## Usage

```ts
import {
  buildTerrainMesh,
  createTerrainSampler,
  createTerrainSplatMaterial,
  loadTerrainFixture,
} from "./world/terrain";

// Live sampler over a streamer's loaded tiles (W02 keeps the map up to date).
const sampler = createTerrainSampler(streamer.loaded);
const height = sampler.getHeightAt(x, z);
const hit = sampler.raycastGround(origin, direction, maxDistance);

// Per-chunk mesh. Positions are world-space; the mesh sits at the origin.
const material = createTerrainSplatMaterial();
const mesh = buildTerrainMesh(chunk, material, { lod: 0, skirt: 0 });
scene.add(mesh);

// Building a group wires adjacent height grids automatically for seamless normals.
const group = buildTerrainGroup(streamer.loaded.values(), material, { lod: 0 });
```

`createMutableTerrainSampler` / `createStaticTerrainSampler` are conveniences for tests and
standalone scenes. Dispose geometries yourself (`geometry.dispose()`), and the material with
`disposeTerrainSplatMaterial(material)`.

## Heights, rays and seams

- Chunk footprints are half-open in X/Z. A sample exactly on a shared edge belongs to the
  eastern/southern tile when it is loaded; if it is not, the western/northern tile's closed
  edge answers. That matches `chunkIdAt` and avoids a hole at the outer map edge.
- Interpolation is piecewise linear on the same triangulation the mesh emits (north-west to
  south-east diagonal per cell), so `getHeightAt` matches the rendered surface.
- Grid normals at the outer row and column use one-sided differences. `buildTerrainGeometry`
  also accepts `neighbours` (adjacent height grids); when supplied, boundary normals use a
  cross-tile central difference, so lighting is continuous across a seam and identical at every
  LOD. Every LOD keeps the same outer-edge samples, so positions always coincide.
- Null samples are filled from valid 4-neighbours, falling back to the grid mean, then the
  prepared grid is cached per `HeightGrid` object. Mesh, heights and rays share that cache.
- `raycastGround` marches at 0.5 m by default, refines the crossing with bisection and returns
  distance in world metres along the ray. It snaps to the surface when the origin is on or
  below it, and never interpolates a crossing across an unloaded gap.
- LOD samples are always a subset of the next finer level (`0, 2, 4, …, last`). Optional 2.5 m
  skirts hide the remaining T-junction cracks when neighbouring tiles have different LODs.
- Landuse polygons treat their boundary as inside. OSM polygons clipped to a chunk edge
  therefore classify the same on both sides of a seam instead of leaving a bare strip.

## Surface splat

Weights come from the chunk's `landuse` footprints and `roads`:

| Surface | Source                                                                      |
| ------- | --------------------------------------------------------------------------- |
| asphalt | Carriageway cores by `RoadClass` width; `surface=asphalt` areas.            |
| calçada | Sidewalk bands beside roads, pedestrian streets, squares and urban landuse. |
| grass   | `landuse=grass/meadow`, `leisure=park/garden`, `natural=grassland`.         |
| forest  | `natural=wood/scrub`, `landuse=forest`, plus steep slopes away from roads.  |
| dirt    | Paths, quarries, bare rock, farmland and other `surface=...` ground tags.   |

Buildings and streets just outside a tile also colour the ground inside it. Pass them as `beyond`
to `buildTerrainMesh` or `createSplatContext`, or the ground changes colour along the tile line. The
Lisbon game reads them from `tile-margins.json`.

The shader (`material.ts`) blends five authored palettes using a deterministic, tileable detail
texture generated at runtime. It samples world-space coordinates, so the procedural pattern is
continuous across tile seams. There are no external textures or assets.

## Elevation fixtures

`fixtures/monsanto-2x2.json` and `fixtures/alfama-2x2.json` hold four 250 m tiles each, sampled
at 10 m (26×26 including both edges) from the Mapzen Terrain Tiles Skadi tile N38W010. Attribution is stored in each JSON and shown in the demo. The HGT cache stays in `.cache/srtm` outside Git. See the [Tilezen dataset terms](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).

Regenerate with:

```sh
node src/world/terrain/fixtures/generate.mjs
```

The road and landuse layout used by the demo is authored test content (`demo:*` ids), not OSM.
W02 will supply real `WorldChunk` data; the builders do not depend on the fixtures.

## See it

```sh
npm run dev
# open http://localhost:5173/demo/terrain.html
```

The scene starts on the Monsanto ridge, shows real 200–224 m elevations, lets you switch to
Alfama, toggle LOD 0/1/2 for all tiles, toggle shadows and wireframe, and displays draw calls,
triangles, frame time, build time and the maximum seam height delta. Moving the pointer raycasts
the ground and reports the hit position, chunk, LOD and normal.

## Verification

```sh
npx vitest run src/world/terrain
npm run build
```

Tests cover grid validation and null fill, piecewise heights and normals, live/mutable samplers,
vertical and angled rays, seam ownership, LOD sampling, seam height and cross-tile normal
equality, triangle winding, skirt geometry, splat classification and material injection.

## Known limits

- Adjacent tiles with _different_ LODs share exact edge heights and normals, but their edge
  polylines have different vertex counts. The `skirt` option hides most T-junction cracks; a
  streamer that mixes LODs per tile should either use skirts or stitch transition rings. The
  demo uses one LOD for every tile so its surface is crack-free.
- Splat classification only sees the current chunk's landuse and roads. W02 should include
  features that cross or touch a tile edge, as it does for the contract's road edges.
- The elevation fixtures are resampled Skadi data for tests and the demo. Runtime data comes from
  W01/W02 and keeps its own source metadata.
