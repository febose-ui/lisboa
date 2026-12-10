# W07 water, sky and weather

Round 1 runtime for the Tagus, the Lisbon sky and the 24-hour/weather response.
Everything is original procedural art; no textures, models or generated world
tiles are loaded.

## What is in here

| File                | Role                                                                                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `solar.ts`          | NOAA solar position, sunrise/sunset, air mass and direct-sun colour for the contract latitude (38.707616° N, 9.13649° W).                                                                |
| `sky.ts`            | Back-side sky dome: atmospheric gradient, horizon haze, sun disc and glow, deterministic stars, two cloud layers. `skyPalette()` turns solar altitude and weather into the dome colours. |
| `sky-glsl.ts`       | Shared GLSL for the sky gradient and value noise, so water reflections and the dome agree.                                                                                               |
| `water.ts`          | `WorldChunk.water` → welded, horizontally flat water geometry. Clipping, global snapping, tile-edge lattice, holes, triangulation and stats.                                             |
| `water-material.ts` | Tagus shader: crossed wave trains, distance-faded chop, shore-depth body colour, sky reflection, sun glint, shoreline foam, fog.                                                         |
| `shore-field.ts`    | Union-of-loaded-water coverage raster plus chamfer distance transform. Gives every tile the same distance-to-land, so depth tint has no per-tile seams.                                  |
| `weather.ts`        | `ClockState.weather` → cloud/rain/fog/wetness, deterministic rain lines and a drifting river-mist plane.                                                                                 |
| `environment.ts`    | `TagusEnvironment`: owns lights, sky, water meshes, rain, mist and fog; updates exclusively from an injected `ClockState`.                                                               |
| `fixtures.ts`       | Original synthetic 4×2-tile Tagus bank (meandering bank, islet hole, harbour basin, pond) and an open channel fixture, plus a `ClockState` builder.                                      |
| `demo/main.ts`      | Demo scene: ground, quay, original town massing and a moving ferry.                                                                                                                      |

## Wiring

```ts
import { TagusEnvironment } from "../world/env";

const environment = new TagusEnvironment(scene, {
  renderer, // optional: exposure only
  shoreField: { cellSize: 6 },
  shadows: true,
});

// Per streamed chunk (attach also replaces an existing chunk):
const stats = environment.attachChunk(chunk); // WaterGeometryStats | undefined
environment.detachChunk(chunk.id); // boolean

// Every frame, after the clock has ticked:
environment.update(clock.state, camera);

environment.dispose(); // removes lights/dome/water/rain/mist, restores fog and exposure
```

`update` returns an `EnvironmentState` snapshot (`sun.altitude`, `sun.azimuth`,
`daylight`, `night`, `wetness`, `fogDensity`, `waterChunks`, `waterTriangles`,
`exposure`, …) for HUD or tests. The environment never reads a clock of its own:
feed `GameClock.state`.

`ClockState.day === 0` maps to `startDayOfYear` (default 172, 21 June), so the
demo can walk any 24-hour cycle. `utcOffsetHours` defaults to 0 (Lisbon winter
time); pass `1` if the game clock publishes WEST.

### Water level

One world water level for the whole map: `waterLevel` (default 0.35 m). All
chunks must be attached with the same level; the geometry keeps Y constant so
neighbouring tiles cannot disagree.

## Seam strategy

W02 clips each water feature to its 250 m tile. To make the halves render as one
river:

1. each ring is clipped to the chunk again (idempotent);
2. plan coordinates snap to a global 0.125 m lattice;
3. coordinates on a tile edge are locked to the exact edge value;
4. tile-edge segments are subdivided on a global 6.25 m lattice, so both
   neighbours emit identical boundary vertices;
5. earcut triangulates the welded ring and every triangle is flipped upward.

Because the surface is flat and wave detail is a fragment-shader normal, no seam
vertex is ever displaced. `water.test.ts` compares the sorted edge vertices of
adjacent chunks exactly, for both the x and z seams, and the environment test
does it through the public `attachChunk` path.

Shore distance uses the rasterised union of the loaded chunks, never a single
tile's clipped polygon. The field is rebuilt when the loaded set changes and is
sampled in world space by the shader; the demo reports its cost.

## Weather and roads

`resolveWeather` treats the published `kind` as a preset and lets the normalised
channels raise it (`cloudCover`, `precipitation`, `fog`). Wetness is the only
integrated value: it rises with a 16 s constant and dries with a 260 s one. Read
`environment.state.wetness` for the road material's wet state (W04 owns the road
material; this module does not touch it).

## Tests

`npx vitest run src/world/env` covers solar altitude/azimuth/sunrise against
Lisbon dates, palette bands, sky desaturation, wave-free geometry validity,
exact seam welding, island holes, determinism, shore-field order independence,
weather integration, morning/noon/night, rain and fog.

## Round 1 costs (fixture, measured)

4×2 tiles, 1,000 m × 500 m of Tagus bank:

- 8 water chunks, 8 water draw calls, 890 triangles, ≈900 vertices; the water
  geometry builds in ≈0.8 ms per tile warm (6 ms per tile cold in Vitest).
- Sky dome 1 draw / ≈960 triangles; rain 1 draw / 3,400 line vertices; mist 1
  draw / 2 triangles.
- Shore field 168×85 cells at 6 m (the demo setting; the default is 10 m),
  rebuilt in ~16 ms for the eight-chunk fixture and throttled to one rebuild per
  0.5 s while chunks stream in.
- `TagusEnvironment.update` costs ≈0.14 ms per frame on this fixture (CPU only).
- Demo draw calls: 20–24 (including ground, instanced town and ferry).

Frame milliseconds are not comparable in headless Chromium (software
rasterisation); the GPU-bound cost is the full-screen water/sky shaders at
1440×900 with no render targets.

## Open work (after Round 1)

- Ferries and river traffic (full brief) are not built here.
- Water shadows and planar reflections of the city are approximated by the sky
  gradient; a screen-space reflection pass can replace `lisboaSkyGradient` later.
- Night city lights on the water need W05's emissive windows.
- The shore field rebuild is synchronous; if streaming attaches many chunks per
  frame, move it to a worker or rebuild on a timer.
