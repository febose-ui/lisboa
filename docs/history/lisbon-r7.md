# LISBOA review fixes and interiors

## R7 C1: the Praça do Comércio "Recovered the car" (2026-12-11)

**Cause.** The Praça's west wing (`way/96315896`, the yellow government block) was never built.
Tiles clip building footprints to 250 m squares with Sutherland–Hodgman, and clipping this concave
wing left a ring that runs back and forth along the tile edge (z = 0, x −250…−100). The building
builder rejected it as self-intersecting, so there were no walls and no collider, while the
footprint stayed in the chunk data that placement and the fall-through watchdog read. Driving
west across the square from the spawn took the car onto open ground "inside" that footprint
(reproduced at (−95.9, 40) at 16 m/s, integrity untouched) and the watchdog pulled it out with
"Recovered the car" and 0 km/h. 19 of 3,732 footprints around the centre were rejected the same
way (among them the Igreja de Santo António).

**Fixes.**

- `splitClippedRing` (`src/world/buildings/footprint.ts`) drops the zero-width tile-edge edges and
  reconnects the remaining chains along the tile rectangle in the ring's winding, giving simple
  rings with the same area. `repairClippedBuildings` in the builder uses it for rings rejected as
  self-intersecting, so the west wing now stands with walls, roof and collider. Genuine bow-ties
  are still rejected with a warning.
- The watchdog's building rule (`stuckInBuilding` in `src/game/placement.ts`) ignores mapped
  ground roads that pass through a footprint (Arco Escuro, Arco das Portas do Mar, the wing
  gateways) and needs two consecutive checks (1 s) before recovering.
- OSM maps the Rua Augusta Arch's columns and the wings' corner columns as `building=pillar`;
  they were extruded as little shuttered houses with doors standing in front of the arch. The
  arch model already has its columns, so those are dropped; the others are built as plain
  limestone piers with colliders (`src/stubs/lisbon-piers.ts`).

**Verified.** `src/game/praca-recovery.test.ts` (the real clipped ring and gateway road: wing
extruded, gateway not flagged, the wing interior still caught) and
`src/world/buildings/clipped-ring.test.ts`. In Metal Chromium the crash runs (pillars, arch,
statue, wing wall, both wing passages, the river edge) gave 0 recoveries; the wing wall now stops
the car with damage. A recorded two-lap drive round the statue, all three arcade faces and the
arch front at 10 and 15 m/s covered 1,368 m with 0 recoveries and no collisions
([trace](../screenshots/r7/c1-praca-loop-trace.json)). Before/after:
[arch](../screenshots/r7/c1-arch-before.jpg) → [arch](../screenshots/r7/c1-arch-after.jpg),
[west wing from above](../screenshots/r7/c1-west-wing-before.jpg) →
[west wing](../screenshots/r7/c1-west-wing-after.jpg).
Lint, format, build, 756 unit tests (1 skip) and the fixture (1,296 frames), Lisbon (336) and
Bica (506) smokes passed with zero browser errors.

## R7 C2: a living Praça do Comércio (2026-12-11)

The square was a near-empty beige plane: at 15:00 two people were in view from the spawn camera.

**What is there now.**

- **Square life** (`src/stubs/lisbon-praca-life.ts`, hosted by `src/stubs/lisbon-praca.ts`): a
  seeded simulation on a 2 m grid of the mapped paving (`praca-paving.json`). The grid is clipped
  off every road and tram track (lanes × 1.7 m + 1.4 m), out of buildings, clear of the statue,
  the arch piers and the furniture. People stroll, stand in talking groups with a rotating speaker
  (gesture pose), sit on benches and café chairs (seated pose) and photograph the arch and statue
  (camera pose). Shader poses use a new `pedPose` attribute in the pedestrian batch. Numbers
  follow the hour (`pracaCrowdTarget`: 116 at 15:00, 58 at 09:00, 30 at 23:00, 7 at 03:00), with
  70% of arrivals near hotspots: the arch front, the statue ring, the arch–statue promenade, the
  river edge and the terraces. Vehicles are hard obstacles: nobody stands inside or touching a car
  (pushed out at 0.45 m), and people dodge sideways out of a moving car's swept path.
- **Birds** (`src/stubs/lisbon-birds.ts`): 72 pigeons peck and hop in clumps, take off with their
  neighbours from a running person, the player or a car, and land elsewhere. 14 gulls circle over
  the river. Each is one instanced draw with shader wing flaps.
- **Props** (`src/stubs/lisbon-praca-props.ts`):
  - café terraces under the three arcades: bistro tables, chairs and square parasols, whose chairs
    feed seats into the square life;
  - a row of striped market stalls east of the statue;
  - 28 cars parked along the kerbs round the square, 7 of them black-and-green taxis. Each is the
    live vehicle model baked into two instanced draws per type, tinted per instance, and sits past
    the carriageway edge (width/2 + 0.95 m) with a static collider;
  - six boats on the Tagus: moored off Cais das Colunas and drifting under sail, bobbing on the
    water level. They wait for the shore field before placing.

**Verified.**

- Unit tests:
  - `lisbon-praca-life.test.ts` covers population by hour, staying on the paving and nobody inside
    a crossing car.
  - `lisbon-praca-props.test.ts` checks parked cars never in a lane, a building or the square;
    café tables off the street and out of the building; stalls on open paving only.
  - `lisbon-birds.test.ts` covers scatter-and-resettle and gulls staying aloft.
- In Metal Chromium from the new-game camera, `visible` was 18 at 08:00, 31 at 15:00 and 10 at
  23:00, against 2–3 before. Population was 39, 116 and 30.
- Before/after: [spawn camera at 08:00, 15:00, 23:00](../screenshots/r7/c2-spawn-before-after.jpg),
  [from above](../screenshots/r7/c2-high-before-after.jpg). Also [15:00 overview](../screenshots/r7/c2-high-1500.jpg),
  [terraces](../screenshots/r7/c2-terraces.jpg), [parked cars from above](../screenshots/r7/c2-parked.jpg)
  and [boats](../screenshots/r7/c2-boats.jpg).
- `perf-lisbon.mjs balanced` (1920×1080, M4 Metal):

  | Spot   | fps | avg ms | p95 ms | draws |
  | ------ | --- | ------ | ------ | ----- |
  | Praça  | 59  | 17.0   | 16.8   | 162   |
  | Baixa  | 60  | 16.7   | 16.7   | 236   |
  | Alfama | 60  | 16.7   | 16.8   | 186   |
  | Belém  | 60  | 16.7   | 16.8   | 68    |

  The square's simulation costs 0.1 ms a frame on the CPU (117 people and 72 pigeons, measured in
  Node).

- Lint, format, build, 762 unit tests (1 skip) and the fixture (1,038 frames), Lisbon (222, rerun 85) and Bica (81, rerun 276) smokes all passed with zero browser errors. SwiftShader frame counts
  swing with machine load: a second Vite server was running during the first set.

**Seen and left for later goals.**

- C3: a dark triangular road spike where the Praça's west service road (`way/678975996`) is split
  at the z = 0 tile seam, around (−76, 0).
- C6: too many red tops in the pedestrian palette.
- C5: night lighting is dim on the square.

## R7 C3: ground and calçada readability (2026-12-11)

**What was wrong.** From the spawn camera the Praça looked like blotchy sand. The Portas do Sol
terrace was a flat untextured slab, and a dark triangular spike stood on the Praça's west service
road. The paving shader was also losing its setts to mip blur a few metres from the camera.

**Causes and fixes.**

- **The Praça's real pattern was missing.** OSM maps the open field as 122 `highway=pedestrian`,
  `surface=fine_gravel` sections in a lozenge grid round the statue. The game drew them all as one
  dirt splat. `planGravelStrips` (`src/stubs/lisbon-praca-props.ts`) turns every shared or outer
  section edge, skipping tile-seam edges, into a 0.6 m limestone strip drawn with the calçada
  shader. The square now shows its diamond grid from eye level and from above.
- **Sand-dune blotches.** Broad noise varied calçada albedo by ±14% and gravel by ±19%. Calçada now
  varies ±5% and gravel ±10% (`src/world/terrain/material.ts`), keeping the fine speckle.
- **Setts blur to a flat colour.** The ground detail texture now uses 8× anisotropic filtering on
  hardware renderers. Once setts are under about a pixel, an arched laying pattern takes over:
  courses follow segmental arches 1.6 m wide, so paving still reads as laid stone at mid-distance.
- **Flat miradouro terraces.** The terrace top is now a calçada overlay (`calcadaOverlayMaterial`,
  the terrain shader with polygon offset) at every miradouro.
- **The road spike.** Road cross-sections at a tile seam reach into the neighbouring tile. If that
  tile was not loaded yet, the terrain sample fell back to the edge's raw elevation (6.8 m against
  3.6 m ground). `createTerrainHeights(sampler, home)` now clamps such samples into the home tile.
- **Software renderers.** They skip anisotropy and simulate 40% of the Praça crowd.

**Verified.** In Metal Chromium:

- [Praça from the spawn camera](../screenshots/r7/c3-praca-eye-before-after.jpg) and
  [mid-square](../screenshots/r7/c3-praca-mid-before-after.jpg), before → after;
- [the grid from above](../screenshots/r7/c3-praca-grid.jpg);
- [Portas do Sol terrace](../screenshots/r7/c3-miradouro-before-after.jpg);
- [the seam spike](../screenshots/r7/c3-seam-spike-before-after.jpg).

`__lisboaQA.pick` confirmed the spike was `road-surface < roads:-1,0` and that it is gone.

Tests: `build.test.ts` covers the seam clamp, and `lisbon-praca-props.test.ts` covers strip
planning (shared edges once, seams skipped). `perf-lisbon.mjs balanced` on M4 gave 60 fps at all
four spots: Praça 16.74 ms avg (162 draws), Baixa 16.67 (313), Alfama 16.74 (205), Belém 16.67
(68).

Lint, format, build and 764 unit tests (1 skip) passed, and the fixture (971 frames), Lisbon (52,
then 131) and Bica (258) smokes passed with zero browser errors. The machine had just rebooted and
load averages were 34–83, so the Lisbon SwiftShader counts are not comparable with earlier runs.
One Bica run before the reboot exited with an uncaptured Node error and passed on two reruns.

**Open.** An A/B of SwiftShader smoke frame counts against `bff0f6b` (pre-C2) on a quiet machine.
The Lisbon smoke has ranged 52–336 since C1, and the new Praça crowd is the likeliest cost. The
software crowd scale is the first mitigation.

## R7 C4: landmarks at the spawn (2026-12-11)

**What was wrong.** The D. José I statue was a blocky stack. From the air the castle hill read as a
huge pale pavement, with the castle as flat beige slabs on top. Against a low sun Santa Justa
became a black cut-out. At night every landmark went almost black, because the landmark set's
`setNight` was never called, so the miradouro lamps never lit either.

**Fixes.**

- **D. José I** (`src/stubs/lisbon-statue.ts`, rewritten). Moulded pedestal courses with panels on
  all four faces, the oval bronze medallion with a profile relief, and a stockier lofted horse with
  an arched neck and a raised foreleg. The rider has a cloak, tricorne and sceptre, and the two
  allegorical groups (horse and elephant) sit on the flanks. Normal-based ambient occlusion is
  baked into vertex colours. It is still two meshes.
- **Castle hill** (`src/world/terrain/splat.ts`). `landuse=residential` painted calçada over the
  whole polygon, so every open slope looked paved. Residential ground now turns to grass, pine
  litter and earth from 9 m to 24 m past the nearest street kerb. Commercial, port and industrial
  land stay paved. Grass tufts are unchanged, because they still only seed mapped green areas.
- **Castelo** (`footprint-models.ts`). A battered darker plinth where the walls meet the rock, a
  string course under the parapet, and base-to-top weathering baked into the stone colours.
- **Santa Justa backlit** (`kit.ts`, `monuments.ts`). The iron uses its own material with a small
  sky-bounce emissive fill and slightly lighter paint, so the lattice keeps its tracery at dusk.
- **Night floodlights.** `floodlitMaterial` tints the emissive by vertex colour and shades it like
  ground floodlights: vertical faces lit, tops dim, and the south-west faces brighter. It covers
  the castle stone and the statue. The Santa Justa iron uses the same shading with a warm emissive.
  `main.ts` now calls `landmarks.setNight` with the street-lamp ramp, so the miradouro lamps light
  too. The statue follows the same ramp via `floodlightLevel` in `lisbon-landmarks.ts`.

**Verified** in Metal Chromium, before → after:

- [statue rider](../screenshots/r7/c4-statue-rider-before-after.jpg) and
  [side](../screenshots/r7/c4-statue-side-before-after.jpg);
- [castle hill from the air](../screenshots/r7/c4-castle-before-after.jpg) and
  [from the west](../screenshots/r7/c4-castle-west-before-after.jpg);
- [Santa Justa backlit at 18:40](../screenshots/r7/c4-santa-justa-backlit-before-after.jpg);
- [the castle](../screenshots/r7/c4-castle-night-before-after.jpg) and
  [statue](../screenshots/r7/c4-statue-night-before-after.jpg) at 22:00, plus a
  [night grid](../screenshots/r7/c4-night-grid.jpg).

`perf-lisbon.mjs balanced` on M4 gave 60 fps at all four spots: Praça 16.67 ms avg (163 draws),
Baixa 16.67 (243), Alfama 16.67 (186), Belém 16.67 (68).

New tests cover residential open ground against kerbside paving and commercial land
(`splat.test.ts`) and the ring offset on both windings (`footprint-models.test.ts`). Lint, format,
build and 766 unit tests (1 skip) passed. The fixture smoke ran 1055 frames, Lisbon 204 and Bica
397, all with zero browser errors.

**Open.**

- The Arco da Rua Augusta is not floodlit yet; it belongs with C5 lighting (done in C5).
- Seen from the river, the waterfront east of the Praça shows a grass field.

## R7 C5: arcades, façades and light (2026-12-11)

**What was wrong.**

- The arcades were a skin: flat piers and a black panel on the wing's wall, with nothing to walk
  into.
- The arch block either side of the Arco was missing, so its cornice floated in the sky east of the
  arch.
- At night the square was dark: lamps glowed but lit nothing, the arch was unlit, and the landmark
  glow material was never driven.

**Causes and fixes.**

- **A real gallery** (`splitArcadedWing`, `buildPracaArcadeSkins` in `footprint-models.ts`, applied
  in `prepareLandmarkChunk`).
  - OSM maps each yellow wing with the arcade front as its footprint edge.
  - Each wing becomes an upper mass on `min_height` 6.4 m plus a ground-floor block set back 4.6 m
    behind the square-facing edges (`insetEdges`). That leaves an open gallery inside the
    footprint.
  - The skin adds:
    - full-height piers with plinths and imposts, which are also the gallery's colliders;
    - round arches with a limestone archivolt, yellow spandrels and a stone intrados;
    - a ribbed soffit on the lifted mass's resolved base, and pilasters on the back wall;
    - a shopfront in every bay (surround, door, mullioned glazing that lights at night);
    - a lantern in every other bay.
  - `insideBuilding` ignores masses lifted at least 2.5 m, so people, props and spawns can use the
    gallery.
  - The cornice now sits at the eaves, not the hipped roof's ridge.
- **Courtyard edges are not fronts.** `arcadeEdges` drops any square-facing edge that has the wing's
  own front between it and the square.
- **138 missing buildings.** Tile clipping kept every courtyard of a multipolygon on every piece, so
  pieces failed validation with `hole-outside` and were never drawn. That included both halves of
  the arch block (relation/3282309). `repairClippedBuildings` now drops holes that reach the tile
  edge or lie beyond it. Across all 4,232 tiles, `hole-outside` rejections fell from 146 to 8;
  stray holes inside a tile still reject.
- **Night light.**
  - `lisbon-lamp-pools.ts` lays a warm additive pool, tilted to the slope, under every street
    lamp and Praça lamp. It costs one instanced draw per near tile and is hidden by day.
  - The Arco and Torre de Belém stone get the floodlight shading from C4.
  - The arcade lanterns and lit shop windows follow the same lamp ramp.

**Verified** in Metal Chromium:

- [arch block, before → after](../screenshots/r7/c5-arch-block-before-after.jpg);
- [east of the arch, before → after](../screenshots/r7/c5-east-of-arch-before-after.jpg);
- [arcade front](../screenshots/r7/c5-arcade-before-after.jpg) (the after camera is 20 m further
  west);
- at 22:00, [arch](../screenshots/r7/c5-night-arch-before-after.jpg) and
  [arcade](../screenshots/r7/c5-night-arcade-before-after.jpg), before → after;
- [day](../screenshots/r7/c5-day-grid.jpg) and [night](../screenshots/r7/c5-night-grid.jpg) grids.

`perf-lisbon.mjs balanced` on M4 held 60 fps at all four spots by day (Praça 165 draws) and at
22:00 (Praça 182 draws). The night run used the new `LISBOA_PERF_QUERY="&qa=1&hour=22"`.

New tests cover:

- the clipped-courtyard repair (`builder.test.ts`);
- courtyard-edge rejection, the wing split, the edge inset and the arcade skin
  (`footprint-models.test.ts`);
- open ground under a lifted mass (`placement.test.ts`);
- lamp pools (`lisbon-lamp-pools.test.ts`).

Lint, format, build and 773 unit tests (1 skip) passed. The fixture smoke ran 1086 frames, Lisbon
252 and Bica 609, all with zero browser errors.

**Open.**

- The square's interior is still dim between lamps at night.
- Café tables stay outside the gallery; a row under the arches would suit the Martinho-style
  terraces.

## R7 C6: characters and reactions (2026-12-11)

**What was wrong.**

- Pedestrians walked straight through cars: the player's car left on a pavement, the Praça's
  parked cars and stopped traffic.
- Too many red tops: 4 of the 16 shirt colours in the palette were red-family.
- People ignored the horn.
- Found while checking the fix: a traffic car rammed the player's car left across a Baixa street at
  8 m/s, shoved it 12 m and stayed jammed against it.

**Causes and fixes.**

- **Walking round cars** (`src/ai/peds/system.ts`).
  - Each crowd now gets a list of car footprints: moving and stopped traffic, the player's car and
    the Praça's parked cars (`setObstacles`, fed from `lisbon-people.ts` using each car's
    `vehicleSpec` half-extents).
  - After every step, `clearOfObstacles` pushes a walker out of any footprint plus 0.4 m, along
    the axis of least penetration.
  - A walker that makes no progress for 2.2 s drops its route and idles briefly, then picks
    another.
- **Palette** (`PEDESTRIAN_PALETTE` in `batch.ts`). There are now 16 Lisbon street colours: navy,
  charcoal, greys, cream, sand, tan, denim, olive, teal, mustard, sage and brown. Burgundy and
  terracotta are the only red-family tops (2 of 16). A test measures the red share in sRGB.
- **Horn.** `onHorn` also calls `crowd.honk`, which startles walkers within 11 m and the square's
  crowd within 13 m.
- **Traffic sees a car across its lane** (`sweepContact` in `src/ai/traffic/reactions.ts`).
  - The hazard check used to cast a straight ray along the car's heading. It also treated every
    obstacle as long along the lane.
  - Each traffic car now also sweeps its own body along its lane path (`laneAhead`, carried straight
    on past the edge's end).
  - The obstacle's footprint is oriented by its `heading`, which the player's car now reports
    whether driven or parked.
  - A car stopped with a zero target holds its brake, so it no longer rolls back on a slope.

**Verified** in Metal Chromium at 12:00:

- With the player's car stopped in a Baixa street, 3,168 pedestrian samples over 20 s came no
  closer than 3.15 m to the car's centre. None were inside it.
- [Traffic, before → after](../screenshots/r7/c6-traffic-before-after.jpg). Before, traffic-14 hit
  the player's car. After, it stops 3 m short and holds.
- [Crowd at the Praça](../screenshots/r7/c6-crowd.jpg).

`perf-lisbon.mjs balanced` held 60 fps at all four spots (Praça 165 draws).

New tests:

- footprint push-out, and a walker never crossing a car parked across its path
  (`system.test.ts`);
- the palette's red share (`batch.test.ts`);
- traffic braking for a car across a bending lane, ignoring it once the lane bends away, and
  driving off from rear contact (`reactions.test.ts`).

Lint, format, build and 779 unit tests (1 skip) passed. The fixture smoke ran 1338 frames, Lisbon
306 and Bica 638, all with zero browser errors.

**Follow-up fixes** (same day, after the C6 commit `1aa51ec`):

- **Grass on the gallery floor.** The ground under a lifted mass often lies in no landuse polygon.
  The west wing sits in the military Arsenal da Marinha, so its floor fell back to the splat's
  default grass. `createSplatContext` now collects footprints with `min_height` ≥ 2 m, and
  `splatWeightsAt` paves the ground under them with worn calçada.
- **Café chairs in a bin and a bench.** `planTerraces` takes the Praça furniture and keeps every
  table 1.15 m plus the furniture's radius clear of it.
- [West gallery, before → after](../screenshots/r7/c6-gallery-floor-before-after.jpg).
- Lint, format, build and 781 unit tests (1 skip) passed. Smokes ran 1291, 312 and 566 frames with
  zero errors.

## R7 C7: HUD cleanup (2026-12-11)

**What was wrong.**

- The radar drew only the tile-bounded traffic graph as thin lines. At the Praça it showed one
  stroke on an empty disc, with no blocks, river, car or waypoint.
- The top right of the screen stacked a Missions drawer, Enable sound / Radio off and an
  expandable OSM credit on top of the game.
- Several flash messages stayed in English when the game was set to Portuguese.

**Fixes.**

- **Radar** (`src/stubs/lisbon-minimap.ts`, `src/ui/pursuit-hud.ts`).
  - Each streamed tile is painted once into a 1.2 px/m canvas:
    - water, including the tile's `water` polygons;
    - parks and cemeteries, squares and pedestrian areas, railway land;
    - building footprints;
    - streets at their profile width (at least 4 m), cased, coloured by class (motorway, main,
      street, pedestrian).
  - The radar draws the nearby tiles with one `drawImage` each, so it now redraws at 30 Hz
    instead of 7.7 Hz. A 24-tile LRU caches them, and at most one new tile is painted per frame.
  - Zoom eases from 1.4 px/m on foot to 0.75 px/m at speed.
  - Blips:
    - the parked player car;
    - police cars while wanted;
    - the mission objective and the map waypoint, which stay pinned to the rim as wedges when
      off-radar.
  - The route is drawn with a casing. The canvas is 340 px and shown at up to 206 px.
  - A small "© OpenStreetMap" line under the radar replaces the HUD credit drawer. Full sources
    stay in Pause → Credits.
- **Pause menu** (`game-shell.ts`). In player sessions (no `qa`), Missions gets its own pause view
  and sound and radio sit under the pause actions. Starting, retrying or loading a mission resumes
  play. Developer and QA sessions keep the old on-screen panels, which the smokes drive.
- **PT/EN.** The tram bell, miradouro, waypoint, travel and next-stop messages now follow the
  language setting. The pause menu, mission view, radar labels and control hints were checked in
  both languages.

**Verified** in Metal Chromium, player mode:

- [HUD grid](../screenshots/r7/c7-hud-grid.jpg): on foot, Pause, Missions, and driving in Portuguese;
- [radar close-up](../screenshots/r7/c7-radar.jpg), with the mission blip, a police blip and the
  search area.

`perf-lisbon.mjs balanced` held 60 fps at all four spots (Praça 165 draws). Lint, format, build
and 783 unit tests (1 skip) passed. Smokes ran 1156, 289 and 527 frames with zero errors.

**Open, for C8.**

- The player's car starts on the open Praça facing the crowd. Driving straight off hits people,
  and both test drives reached five stars within about 4 s.

## R7 C8: onboarding into the first mission (2026-12-11)

**What was wrong.** A new game taught four lessons and then offered a separate "Start the
delivery" button:

1. walk 2.4 m;
2. get in the car parked beside you on the square;
3. drive on the square, among the crowd;
4. brake.

The mission then told the player to follow the marker on foot. The lessons taught driving where
driving hits people: both C7 test drives reached five stars within about 4 s. The lesson card also
sat on top of the radar.

**Fix: teach inside "Dispatch at Dawn"** (`src/ui/onboarding.ts`, `main.ts`).

- **New game** starts the first mission at once and parks the hatchback at the kerb of the street
  in front of the north arcade, at (−40.9, −61.9) facing west towards Rua do Arsenal and Chiado
  (`parkStarterCarForFirstMission`). Developer and QA starts keep the old spawn, so the smokes are
  unchanged.
- **Five cards follow the mission**, each waiting for the player to do the thing it teaches:
  1. walk across the square to Inês at the arch;
  2. once the envelope is collected, walk to the car and press E;
  3. accelerate and steer, following the yellow radar dot and its rim wedge;
  4. after 3 s of real driving, brake, handbrake and horn;
  5. the map, waypoint travel and the pause menu, shown for 14 s.
- A progress bar shows the five steps. Skip ends the lessons for good, as before, and no card
  outlives the mission.
- The card sits under the HUD card, clear of the radar, in both languages.
- `nextLesson` is pure and unit-tested.

**Verified** in Metal Chromium:

- Title → New game → every lesson in order (QA run, with teleports for the walking legs). Wanted
  level stayed 0 throughout.
- In player mode, the first card and an 80 m walk towards the arch; the car is visible at the kerb.
- [Grid](../screenshots/r7/c8-first-mission-grid.jpg).

Lint, format, build and 787 unit tests (1 skip) passed. Smokes ran 1245, 261 and 550 frames with
zero errors.

**Open.**

- Inês is only a marker; a contact character at the pickup would sell the scene.
- The 220 s delivery timer starts at the pickup and includes the walk back to the car (about 35 m).

## R7 C9: living city systems (2026-12-11)

**What was missing.** The city ran one daylight curve everywhere. Bairro Alto at midnight was as
empty as Monsanto, and the traffic mix was the same round robin in Alfama and on the Avenida. Buses
wandered into any street, and there were no tuk-tuks or delivery riders. Gulls flew only over the
Praça, and nobody played music in the street. A soak also showed **Baixa and Chiado had no traffic
at all** once the player stood on Rua Augusta or Rua Garrett. Spawning searched outwards from the
nearest graph node, which was on a pedestrian street kept for police access, so the search never
reached a carriageway.

**What changed.**

- **Hour-by-hour pavements** (`src/stubs/lisbon-rhythm.ts`):
  - Commuters fill Baixa, the Avenida, Marquês, Rato, Santa Apolónia and Cais do Sodré around
    08:36 and 18:24.
  - Bairro Alto, Bica, Cais do Sodré, Santos and Príncipe Real stay busy until about 03:00.
  - Traffic already followed a rush-hour density curve (`densityForTimeOfDay`).
- **Traffic mix by district and hour** (`src/stubs/lisbon-traffic-mix.ts`):
  - Tuk-tuks work the sightseeing districts from 09:00 to 20:00.
  - Delivery scooters double at lunch and dinner, and 80% of them carry a box at those times.
  - Taxis take over at night.
  - Vans and buses stay out of Alfama, Castelo, Mouraria, Bica and Bairro Alto.
- **Tuk-tuk** (new contract vehicle type `tuktuk`):
  - three wheels, 420 kg, 15 m/s;
  - an original open-sided body with a canopy and fringe (`addTuktukBody` in
    `src/vehicles/visual.ts`).
- **Riders:** scooters and tuk-tuks get a seated rider with a stable jacket and helmet per vehicle.
- **Buses on real routes:**
  - Buses spawn only on streets that real bus lines use. These include Av. 24 de Julho, Av. Infante
    Dom Henrique, Ribeira das Naus, Rua do Arsenal, Rua da Alfândega, Rua da Prata, Rua Áurea, Rua
    dos Fanqueiros, Rossio, Praça da Figueira, Martim Moniz, Rua de São Paulo, Misericórdia, Loreto
    and the Belém riverfront.
  - At junctions, buses take a route street whenever one is open (new `routeWeight` traffic option).
  - The street names were checked against the OSM names in the streamed tiles; Rua do Ouro is mapped
    as Rua Áurea.
- **Spawn seed fix** (`drivableSeed` in `src/ai/traffic/system.ts`): spawning now starts from the
  nearest node a car can leave by.
- **Street musicians** (`src/stubs/lisbon-buskers.ts`):
  - At most one musician per streamed tile in Alfama, Baixa, Chiado, Castelo and Bairro Alto, on the
    tile's longest walking street. They stand a step in from the paving edge, with both the musician
    and the open case at least 1.1 m clear of walls.
  - Each is a guitarist or accordion player with an open case and coins; one vertex-coloured mesh
    each, swaying with the music.
  - They play from 10:00 to 22:30; in Bairro Alto from 18:00 to 01:30.
  - Pedestrians walk round them. The nearest one within 45 m plays the procedural guitar layer of the
    ambience at its real distance, by day too.
- **River gulls** follow the player along the whole Tagus front. Gulls that fall more than 380 m
  behind are recalled to water near the player (`Flock.recall`).
- **28E passengers and ferries** were already in place (G6, G3): people wait at the 28E stops and
  board. This goal did not change them.
- **Soak tool:** `node tools/play/soak-lisbon.mjs [minutes] [dir]` runs the real build through
  eight district-and-hour stops. It fails if:
  - a traffic vehicle stays still for 90 s;
  - a walker is stuck for 60 s;
  - the frame counter stalls;
  - any page error occurs.

**Soak result** (frozen production build, Apple M4, Chromium + Metal, 1280×800, Balanced): 614 s,
**0 failures, 0 page errors**, 61 fps at every stop. Counts are mean/max over each 75 s stop; the
hour is the one the stop sets.

| Stop                  | Hour  | Traffic   | People      | Buskers | Gulls | Longest still car | Longest stuck walker |
| --------------------- | ----- | --------- | ----------- | ------- | ----- | ----------------- | -------------------- |
| Praça rush hour       | 08:36 | 15.6 / 16 | 179 / 183   | 0       | 12    | 10 s              | 2 s                  |
| Baixa morning         | 10:00 | 13.7 / 14 | 248.6 / 258 | 6       | 12    | 24 s              | 2 s                  |
| Alfama afternoon      | 15:00 | 7.3 / 8   | 240.7 / 242 | 6       | 12    | 32 s              | 4 s                  |
| Chiado lunch          | 13:00 | 9.1 / 10  | 266.6 / 271 | 6       | 12    | 36 s              | 2 s                  |
| Cais do Sodré evening | 18:24 | 17.5 / 18 | 212.9 / 220 | 6       | 12    | 18 s              | 6 s                  |
| Bairro Alto night     | 23:36 | 3 / 3     | 194.9 / 199 | 2       | 12    | 36 s              | 2 s                  |
| Cais do Sodré late    | 01:12 | 3 / 3     | 191.3 / 202 | 2       | 12    | 10 s              | 2 s                  |
| Belém morning         | 11:00 | 9.7 / 10  | 155.5 / 156 | 0       | 12    | 6 s               | 2 s                  |

The longest a traffic car stood still was 36 s (a red light plus a queue); the limit is 90 s. The
soak counts walkers within 200 m of the player, because the Praça's square crowd pauses by design
beyond 420 m. The run ends with a viewport screenshot at each stop:

![C9 stops by time of day](../screenshots/r7/c9-time-of-day-grid.jpg)

**Checks.** Lint, format, build, 805 unit tests (one skip) and the three smokes passed.

## R7 C10: deeper crime and police play (2026-12-11)

**What was missing.** Heat rose and fell the same way everywhere: a crash on the Avenida and one
in an Alfama lane cost the same, and the only way out was to stay unseen for six seconds anywhere.
A tram ride gave no cover, walking calmly past a patrol was as visible as sprinting, and there was
nothing to do with money while wanted.

**What changed.**

- **District heat** (`src/gameplay/heat.ts`):
  - Each district has a police presence: Baixa 1.35, Avenida and Marquês 1.3, Belém 1.2, Chiado
    1.15, ordinary 1, Bairro Alto and Bica 0.75, Castelo 0.7, Mouraria 0.65, Alfama 0.6, Monsanto
    0.45.
  - Presence multiplies a reported crime's heat and the cool-off, and divides the decay, so the busy
    centre presses and the old lanes let go.
  - Every crime adds notoriety to its district (0–1, fading over about ten minutes). Notoriety makes
    the next crime there hotter and the heat stickier.
  - Notoriety is saved with the game as `heat:<district>` entries in a new numeric `stats` map in
    the gameplay save (schema and parser updated; bad values are dropped with a warning).
  - The radar's search circle grows with presence.
- **Line-of-sight escapes** (`src/gameplay/police.ts`):
  - The probe already blocked sight through buildings, so Alfama's turns break a chase on their own.
  - Riding inside a 28E tram hides the player from patrols (`hidden`).
  - On foot, a patrol picks out a calm walker only within 40 % of its usual sight radius; running
    is seen at 80 %, driving at full range.
- **Repaint garages** (`src/gameplay/garages.ts`, `src/stubs/lisbon-garages.ts`):
  - Three invented back-street businesses: Oficina do Chafariz (Alfama), Pinturas Martim
    (Mouraria) and Garagem Boa Hora (Santos).
  - When an anchor's tile loads, the door is fitted to the nearest building wall that faces a
    drivable street. The roller door, blue posts, lamp and painted sign go on that façade, and a bay
    is marked on the near lane in front of it.
  - Stop in the bay while wanted and out of every patrol's sight, and the crew repaints the car in
    2.5 s for €150. The heat clears and the car takes a clearly different colour. One job per visit.
  - Notices say why a garage refuses (seen, no money, not stopped, not wanted), in PT and EN.
  - While wanted, the garages show as purple squares pinned to the radar rim.
- **No helicopters or river police** (D097): a helicopter would cancel the lane escape, and the
  river has no pursuit play yet.
- **QA hooks:** `garages`, `districtHeat`, `repaints`, `money`, `addMoney`, and `car.colour`. The QA
  `crime` now goes through district heat. `teleport` rejects non-finite coordinates (a script bug
  sent NaN and blanked the world).

**Pursuit tests** (`src/gameplay/pursuit.test.ts`, six scripted chases against the real police
response and wanted system):

- three witnessed crashes reach four stars in the Baixa; in sight, three units pursue and intercept;
  out of sight in Alfama they switch to search and the heat clears in under 45 s;
- the same heat clears in under 60 % of the time in Alfama compared with the Baixa;
- presence and notoriety scale reported crimes;
- a tram hides the suspect even in a patrol's line of sight;
- a calm walker is not seen at 40 m where a runner is;
- a garage refuses while watched and repaints once sight is lost.

**Scripted chase in the real game** (`node tools/play/chase.mjs [dir]`, dev build, Apple M4,
Chromium + Metal, 1280×800):

```
heat: level 5
response: 3 units (pursuit, blockade, blockade)
hiding on Rua de Santiago
alleys: lost them in 62 s
garages fitted: Oficina do Chafariz, Pinturas Martim
Oficina do Chafariz: repainted and clear
paint: 3043176 → 13218428
```

Over three runs the Alfama escape took 53, 57 and 62 s, counted from leaving the Baixa (about
750 m of driving in short hops, then lying low). The garage run also checks that the job costs
exactly €150 and that the heat reads zero afterwards.

![Scripted chase: five stars, lying low in Alfama, repainted](../screenshots/r7/c10-chase-grid.jpg)

**Known issue seen in shot 1:** at Rua da Prata (−60, −250) a traffic-signal head sits between
the chase camera and the car. This was not changed by C10 and is listed under Known issues.

**Checks.** Lint, format, build, 824 unit tests (one skip) and the three smokes passed.

## R7 C11: more missions and side activities (2026-12-11)

**What was missing.** The game had eight story chapters and five fixture activities. Fares needed a
taxi the player had to find in traffic, and there was no tuk-tuk work, tram trial, miradouro
challenge or azulejo hunt.

**What changed.** Ten new missions: two story chapters and eight jobs, listed under a new "Jobs
around Lisbon" group in the Missions menu (PT: "Trabalhos pela cidade"). All text is in EN and
PT-PT, and every business is invented.

| Mission                              | Kind       | Legs                                                                                  | Reward |
| ------------------------------------ | ---------- | ------------------------------------------------------------------------------------- | ------ |
| A New Coat                           | story      | drive through Martim Moniz (raises the alert), repaint at Pinturas Martim             | €160   |
| Fado at Midnight                     | story      | Chafariz de Dentro, walk calmly to the fado house, lose the watchers at Portas do Sol | €180   |
| Taxi fare: Rossio to Cais do Sodré   | fare       | rank taxi at Rossio, to the ferry in 240 s                                            | €55    |
| Tuk-tuk tour: Sé to Senhora do Monte | fare       | rank tuk-tuk at the Sé, via Portas do Sol                                             | €70    |
| Street race: the Avenida sprint      | race       | Restauradores, round the Marquês, back, 80 s per leg                                  | €90    |
| Tram time trial: Graça to the Sé     | tram trial | board the 28E to Prazeres at Graça, Portas do Sol, Sé, timed                          | €60    |
| Photo challenge: three miradouros    | photo      | Santa Luzia, Senhora do Monte, São Pedro de Alcântara                                 | €75    |
| Azulejo hunt: the lanes of Alfama    | hunt       | four hidden tiles on foot (12 m radius)                                               | €80    |
| Delivery: pastries from Belém        | delivery   | a Belém bakery to the Praça arcade in 420 s                                           | €65    |
| Delivery: market to Bairro Alto      | delivery   | load by car at the Ribeira market, carry it up Rua da Barroca                         | €50    |

- **Hire ranks** (`src/stubs/lisbon-ranks.ts`): a taxi waits at Rossio and a tuk-tuk at the Sé, parked
  at the kerb of the nearest ordinary street once it loads. Fares need that vehicle type on every
  leg (`tuktuk` is a new travel mode; a tuk-tuk also counts as driving).
- **Owned vehicles** in `src/main.ts`: the starter car and the rank vehicles share one list for
  activation, stepping, visuals and traffic avoidance. Traffic now avoids every parked game-owned car,
  not only the last one the player drove.
- **Collectibles:** three more azulejos (Mouraria, Bairro Alto, Cais do Sodré), eight in all.
- **Mission kit** (`src/gameplay/mission-kit.ts`): the stage, chapter, text and position helpers moved
  out of `lisbon-story.ts` so the jobs can share them (`lisbon-jobs.ts`).
- Every objective spot was probed in the browser: points inside a block were moved to the street the
  teleport snaps to (four tiles, the bakery, the market, the kitchen and the fado house).
- **QA hooks:** `ranks` and `enterVehicle(id)`.

**Automated playthroughs.**

- Unit (`src/gameplay/lisbon-story.test.ts`): every story chapter and job is played objective by
  objective with a save/load round trip at each step. The tests also check rewards, that fares
  refuse other vehicles, that a slow sprint times out, and that all eight jobs survive a save.
- Browser (`node tools/play/jobs.mjs [dir]`, dev build, Apple M4, Chromium + Metal): all ten new
  missions are played through the Missions panel in the real game. This includes boarding the real
  28E and getting the repaint at the fitted Pinturas Martim door. The run then saves, reloads the
  page and loads:

```
Completed fare-rossio-cais · €55
Completed fare-tuktuk-graca · €125
Completed race-avenida · €215
Completed trial-28e · €275
Completed photo-miradouros · €350
Completed azulejo-hunt-alfama · €430
Completed delivery-belem-pastries · €495
Completed delivery-market-bairro-alto · €545
Completed a-new-coat · €555      (€150 repaint, €160 reward)
Completed fado-at-midnight · €735
Saved and reloaded: 10 completed, €735
```

![C11 jobs](../screenshots/r7/c11-jobs-grid.jpg)

**Limits.** "Fado at Midnight" does not force the hour. The browser playthrough moves between legs
with QA teleports; it checks rules, vehicles, transit and saves, not driving skill. Timeouts were set
from the leg lengths: the Avenida sprint allows 80 s for about 1.3 km per leg.

**Checks.** Lint, format, build, 837 unit tests (one skip) and the three smokes passed.

## R7 C12: interiors and enterable places (2026-12-11)

**What was missing.** No door in the city opened. The repaint garages worked on the street,
hiding was only about breaking sight, and the only way to save, heal or pick up a job was the
Missions panel.

**What changed.** There are three kinds of enterable place, and each adds play:

| Place                           | Where                                          | Inside                                                                                                                                                                |
| ------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Casa da Inês (safe house)       | below the castle, between Mouraria and Castelo | Lie low: patrols cannot see you and heat decays 3× faster. **1 Sleep** wakes at the next 08:00 or 20:00 at least six hours on, heals fully, clears the heat and saves |
| Café Ribeira Velha              | Baixa, near the Praça arcade                   | **1 Order a bica**: €1.50 for +25 health. **2 Read the jobs board**: starts the next job not yet done                                                                 |
| The three repaint garages (C10) | Alfama, Santos, Mouraria                       | Stopping in the bay drives the car inside for the repaint. It comes back out in the new colour                                                                        |

- **Rules** (`src/gameplay/interiors.ts`, 6 tests): the safe house refuses only a player who is driving
  or being watched by a patrol. A wanted player out of sight may go in, which is the point of a safe
  house. The café refuses anyone who is wanted. Waking time, coffee and the door reach are pure
  functions. The fade switches the view exactly once at full black, and a long frame cannot skip
  that black frame.
- **Doors** (`src/stubs/lisbon-interiors.ts`): invented places with anchors on real streets.
  `fitFacade` (generalised from the C10 garage fitter in `lisbon-garages.ts`) puts each door on the
  nearest wall that faces a street, footways and squares included, once its tile streams in. The
  door is drawn on the façade: a green panelled door with a limestone surround and number plate for
  the safe house, and a glazed door, shop window, striped awning and sign board for the café.
- **Sets** (`src/stubs/lisbon-interior-sets.ts`): closed rooms 320 m below the Praça, built the first
  time they are entered. Each set is one merged mesh with the lamp light baked into vertex colours,
  plus a few tiled panels (canvas azulejos and a chequered floor), all `MeshBasicMaterial`. Entering
  adds no lights. While inside, the camera renders only layer 5: the set, the player's figure or car,
  and the existing lights. The city above costs no draws and no shader is recompiled. The window
  colour follows daylight.
- **Wiring** (`src/main.ts`):
  - F at a door goes in and F leaves onto the pavement in front of the door. 1 and 2 pick an action;
    the gamepad's interact button works as F at a door. Other keys wait indoors, except the radio.
  - Indoors the player is hidden from the police, cannot be detained, and hears no street crowd.
  - The safe house's door shows on the radar while wanted, as a green house blip.
- **Fixed on the way:** the police response kept its old star level when the heat was cleared on foot
  with no unit assigned. The HUD then showed "★★★ Searching" after a night's sleep or a hospital stay.
  The level now drops with the heat; there is a regression test in `pursuit.test.ts`.
- **Missions:** `heal`, `saveGame` (the manual save, as the Save button) and `startNextJob`.
- **QA hooks:** `interior`, `places`, `fading`, `hour` and `player`.

**Enter and exit test.** `node tools/play/interiors.mjs [dir]` ran on the dev build (Apple M4,
Chromium + Metal) with real key presses:

```
Café door at -54.2, -156.8
enter cafe-ribeira-velha: 0.68 s, 39 frames, worst 33.3 ms
Bica: health 60 → 85, €400 → €398.5
Jobs board: fare-rossio-cais
leave cafe-ribeira-velha: 0.66 s, 39 frames, worst 16.8 ms
Café while wanted: refused (F enter Café Ribeira Velha · WASD walk)
Safe house door at 226.2, -744.3
sleep casa-ines: 0.67 s, 40 frames, worst 16.8 ms
Slept: 14.11 h → 8.00 h, health 100, wanted 0, saved true
leave casa-ines: 0.67 s, 39 frames, worst 16.8 ms
repaint oficina-mouraria: 1.91 s, 115 frames, worst 16.8 ms
Repaint: 3043176 → 13218428
Interiors: all enter and exit checks passed
```

The test also checks that the player stays put indoors with W held, and lands within 2 m of the door
on foot after leaving. After sleeping, the HUD's stars must clear. Each run's numbers are in
`docs/screenshots/r7/c12-interiors.json`. The worst frame of a transition was 16.8–50 ms across
three runs on a loaded machine (load average about 14). Any long frame falls inside the black part of
the fade: it is the first visit's set build and texture upload. `tools/play/jobs.mjs` still completes
all ten C11 missions; "A New Coat" now repaints inside Pinturas Martim.

![C12 interiors](../screenshots/r7/c12-interiors-grid.jpg)

**Limits.** The interiors are rooms to stand in, not to walk around: the figure stands at a set
spot under a fixed camera. Only one safe house and one café exist. Sleeping saves but does not
advance mission timers. The garage shows the car in the bay with the crew implied, not animated.

**Checks.** Lint, format, build, 845 unit tests (one skip) and the three smokes passed.

### R8 verification of the C12 carry

R8 started at R7 `728c2ad` with all twelve tracked and seven untracked C12 files already here.
No archive extraction, other worktree edits or older leftovers were needed. The production build,
lint and formatting passed. Vitest passed 845 tests with one skip. Playwright passed four fixture
checks and skipped the gated map and top-down checks. The [interiors run](../screenshots/r8/interiors.json)
verified coffee, a job, refusal while wanted, saving after sleep, cleared HUD stars and a repaint.
The longest measured transition frame was 16.8 ms on this run at Fast in Metal Chromium.

The [title](../screenshots/r8/audit-title.jpg) led to [New game](../screenshots/r8/audit-spawn.jpg).
The hatchback was at the kerb (−41, −62). The [first drive](../screenshots/r8/audit-drive.jpg)
and €75 delivery used key presses plus QA jumps to approach the pickup, car and print shop.
The uninterrupted walk still needs a test. Direct city starts retain the test spawn.
Confirmed the [Rua da Prata signal](../screenshots/r8/audit-prata.jpg) blocks the camera at
(−60, −250) facing south. [Baixa](../screenshots/r8/audit-baixa.jpg) and a
[rainy pursuit](../screenshots/r8/audit-rain-chase.jpg) have nearly black roads.
At [Portas do Sol](../screenshots/r8/audit-alfama.jpg) the car lands between a bench and a tree.
[Belém](../screenshots/r8/audit-belem.jpg) needs a tower foundation and activity on the lawn.
