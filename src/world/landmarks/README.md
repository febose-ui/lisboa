# W06 landmarks and props

Original, low-poly Lisbon landmarks and street furniture positioned on real
OpenStreetMap footprints in the shared contract frame (EPSG:32629, origin Praça
do Comércio, X east, Z south, Y up, metres).

## What is in here

| Module        | Contents                                                                                      |
| ------------- | --------------------------------------------------------------------------------------------- |
| `survey.ts`   | footprint centroid, oriented extents, yaw, local⇄world helpers and injected ground resolution |
| `anchors.ts`  | surveyed OSM rings for the Rua Augusta arch and Torre de Belém, plus attribution metadata     |
| `arch.ts`     | Arco da Rua Augusta: extruded facade with a walk-through tunnel, order, attic, sculpture      |
| `belem.ts`    | Torre de Belém: bastion, crenellations, Manueline windows, balcony, domed turrets, Virgin     |
| `arcade.ts`   | Pombaline arcade rows and the three-wing Praça arrangement with the Rua Augusta gap           |
| `stone.ts`    | merged vertex-coloured stone assembler, materials, relief lettering, stats and disposal       |
| `fixtures.ts` | synthetic Praça and Belém terraces; tests and the demo need no live data                      |
| `demo/`       | `demo/landmarks.html` scene (Praça, Belém, Monsanto)                                          |

`src/world/props` adds:

| Module          | Contents                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------ |
| `furniture.ts`  | instanced Praça lamps, benches, bins, bollards, kiosks and a schematic layout                    |
| `vegetation.ts` | deterministic tree scatter (jacaranda, stone pine, eucalyptus), per-species instancing, two LODs |

## Placement and ground

A landmark is authored with local +X across the frontage, local +Z out of the
public face and local Y up. `surveyFootprint` derives the centre from the OSM
ring, the yaw from the frontage normal and the width/depth from the ring's
oriented extents, so the model is aligned to the real block rather than to a
hard-coded heading.

```ts
import { ARCO_DA_RUA_AUGUSTA, surveyDefinition, buildArcoDaRuaAugusta } from "./landmarks";

const survey = surveyDefinition(ARCO_DA_RUA_AUGUSTA, { sampler });
const arch = buildArcoDaRuaAugusta({ survey });
scene.add(arch.group); // already at the surveyed centre and injected ground
```

**Inject the street height.** Copernicus GLO-30 is a surface model, so sampling
inside a monument footprint reads the roof. `resolveLandmarkGround` therefore:

1. uses `groundY` when supplied (preferred: W03/W04 pavement height),
2. otherwise samples the pavement a few metres outside the frontage,
3. otherwise returns `fallbackGroundY` (0 by default).

The demo fixture injects 4.2 m at the Praça and 1.2 m at Belém.

## Integration

One call for the live view:

```ts
import { buildLisbonLandmarks } from "./landmarks";

const landmarks = buildLisbonLandmarks({
  sampler, // optional
  archGroundY: 4.2, // from the real terrain/road surface
  belemGroundY: 1.2,
});
scene.add(landmarks.group);
// landmarks.stats: drawCalls, triangles, vertices, buildMs
// on teardown: disposeLisbonLandmarks(landmarks)
```

`buildLisbonLandmarks` currently places the arch and Belém. The arcades,
furniture and vegetation are separate so the lead can choose which slices to
use against the real W04/W05 output:

```ts
const wings = buildPracaArcades({ centre, width, depth, groundY, archGap: 34 });
const furniture = buildPracaFurniture(pracaFurnitureLayout({ centre, width, depth }), {
  sampler,
});
furniture.setLampGlow(clockHour > 19 ? 0.9 : 0.1); // day/night hook

const trees = scatterTrees(worldChunk.landuse, { sampler, seed, densityPerHectare: 120 });
const grove = buildVegetation(trees, { lod: 0 });
grove.setLod(distance > 180 ? 1 : 0);
```

All builders return geometries and materials owned by the caller. Use the
matching `dispose…` function (or `disposeObject3D`) on unload; nothing registers
global listeners or touches the renderer.

## Costs (Round 1 fixture, Node build)

Measured with `vitest` on the prepared checkout; the shipped tests assert the
same budgets. Times are the best of four warm passes unless noted. Triangles
and draw calls are geometry counts; the demo overlay's `renderer.info` figures
include the shadow pass.

| Slice                                                    | Draw calls |        Triangles | Build             |
| -------------------------------------------------------- | ---------: | ---------------: | ----------------- |
| Arco da Rua Augusta, full                                |          3 |           10,036 | 26.7 ms (74 cold) |
| Arco da Rua Augusta, reduced                             |          3 |            4,156 | 16 ms cold        |
| Torre de Belém, full                                     |          1 |            6,678 | 7.1 ms            |
| Praça arcades, 4 wings                                   |          4 |           64,560 | 72 ms             |
| Praça furniture (24 lamps, 10 benches, 8 bins, 2 kiosks) |          7 |           20,076 | 3.9 ms            |
| 19 jacarandas, LOD 0 / LOD 1                             |          1 |   10,564 / 2,850 | ~1 ms             |
| 898 pines+eucalyptus, LOD 0 / LOD 1                      |          2 | 272,192 / 87,008 | ~1 ms             |

```text
arch       3 draws · 10,036 tris
belem      1 draw  ·  6,678 tris
arcades    4 draws · 64,560 tris
furniture  7 draws · 20,076 tris
trees      1–2 draws per species, two LODs
praça view 39 draws · 319k tris including the shadow pass (headless)
belém view  4 draws ·  12k tris including the shadow pass
monsanto    6 draws · 190k tris including the shadow pass
```

## Demo

```sh
npm run dev
# http://localhost:5173/demo/landmarks.html
```

Three scenes: Praça do Comércio (arch at X −28.125, Z −91.699, arcades,
furniture, jacarandas), Belém (tower on its riverside footprint) and Monsanto
(instanced pine/eucalyptus ridge at LOD 1). The overlay reports draw calls,
triangles, frame time and per-slice build cost; `#landmarks-view` exposes
`data-ready`, `data-mode`, `data-draws`, `data-triangles`, `data-build-ms`,
`data-arch-x/y/z`, `data-trees` and `data-lamps` for smoke tests.

## Provenance and open items

- Footprints: © OpenStreetMap contributors, ODbL 1.0, `osm_base
2026-12-10T12:22:00Z`, ways 41683195 and 24341353. Only the rings, centres
  and yaw are data; all geometry, materials, texture-free relief lettering and
  sculpture are original.
- Elevation in fixtures is authored; the live game must inject W03/W04 heights.
- Round 2: São Jorge castle, Cristo Rei, Monsanto viewpoints, real arcade
  footprints, Praça-specific lantern variants, tram-stop furniture, and a
  landmark streaming budget against the real W02 chunks.
