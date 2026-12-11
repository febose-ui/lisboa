# LISBOA overnight handoff — "GTA, but only Lisbon"

Branch: `overnight/gta-lisbon-dec11` (branched from `main` at `c19e9f2`). No remote; commits are
local only. Never commit on or merge into `main` from this branch. A later thread on a new branch
should first `git merge overnight/gta-lisbon-dec11`, then continue from this file.

## How to run the game

```sh
npm ci
npx playwright install chromium
# Generated Lisbon data is gitignored. Clone it from the primary checkout (APFS clone, no copy cost):
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/lisbon public/
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/world public/
npx vite --host 127.0.0.1 --port 5181 --strictPort
open "http://127.0.0.1:5181/?world=lisbon"
```

Port 5173 is used by the primary checkout's own dev server; use 5181 for this worktree. Vite's
command lock refuses a second dev server for the same project, so stop the 5181 server before
`npm run smoke` (the smoke starts its own on 4173).

Checks (all must pass before a commit): `npm run lint`, `npm run format:check`, `npm run build`,
`npm test`, `npm run smoke`, `npm run smoke -- --lisbon`, `npm run smoke -- --bica`.

### QA tools added on this branch

- `tools/play/shots.mjs <outDir> '<json views>'` — Metal-GPU screenshots of `?world=lisbon` views.
- `tools/play/drive-audit.mjs <outDir> '<json legs>'` — teleports (via `__lisboaQA.teleport`), holds
  keys, traces position/speed, screenshots each leg and reports fps.
- `tools/play/eval.mjs '<json steps>'` — runs JS expressions / waits / key presses in a live page.
- `tools/play/perf-lisbon.mjs [gfx]` — 1080p real-Lisbon GPU probe at Praça, Baixa, Alfama and
  Belém using the W15 overlay (fps, frame times, draws, triangles, heap).
- `tools/play/geo.mjs name=lat,lon …` — WGS84 → game X/Z (mirrors `src/world/geo.ts`).
- `window.__lisboaQA.teleport(x, z, heading, drive)` streams the destination first, refuses building
  interiors (snaps to the nearest ground road) and returns where it landed. `sinkCar()` and
  `recoveries` exercise the fall-through watchdog.
- `__lisboaQA.view(eye, look)` pins the camera (streaming and landmarks follow the eye);
  `view(null)` releases it. `tools/play/views.mjs <outDir> '<[{name,eye,look}]>'` shoots a list.
- `__lisboaQA.autopilot(path, speed, offset)` drives the player's car along an X/Z polyline (pure
  pursuit); `bridgePath()` returns the 25 de Abril deck centreline; `car` reports chassis position,
  speed, wheel contacts and wheels on a deck collider.
- `__lisboaQA.transit` lists the 28E cars (distance, speed, station, blocked, blocker, bells), the
  current ride and the boarding offer; `tramPoint(distance, side)` gives a spot beside the track.
- `tools/play/route-drive.mjs <outDir> <fromX,fromZ> <toX,toZ> [speed] [summary.json]` — plans
  the in-game GPS route, drives it on the autopilot (bend slowing, brakes for cars and trams,
  overtakes a stopped car after 4 s), samples the car every 2 s, records a video and fails on
  fall-through.
- `__lisboaQA.routeTo(x, z)` plans the GPS route; `trafficNear(r)`, `interact()` (E: enter/exit or
  take the nearest car), `damageCar(n)`, `repairCar()`, `setRain(p)`; `car` now also reports type,
  integrity, impacts, dents, wrecked, grip, surface, wetness, slip and parked cars.
- `tools/play/on-foot.mjs <outDir>` — G5 check on a Metal browser: Rua Augusta crowd shots (street,
  eye level, above), walk/run clips, punching the nearest person, a car knock-down and getting up,
  and taking cover against the nearest wall; writes `summary.json` and fails nothing silently.
- `__lisboaQA.onFoot` (action, health, fall angle, punch, cover, punches landed, knock-downs, crimes,
  clip, climbing), `knockPlayer(speed)`, `crowdNear(r)`, `faceNearestPerson(r)`, `faceHeading(h)`,
  `wallNear(reach)` and `groundAt(x, z)`.
- `node tools/osm/build-lisbon-surfaces.mjs` regenerates `src/vehicles/lisbon/surfaces.json` (stone
  vs asphalt grip grid) from `.cache/osm`.
- `node tools/osm/build-lisbon-lines.mjs` regenerates `src/transit/lisbon/lines.json` (28E loop,
  Glória, ferry terminals, miradouros) from `.cache/osm`.

## Goals

| Goal                       | State | Commit              |
| -------------------------- | ----- | ------------------- |
| G1 Baseline and play audit | done  | see git log (`G1:`) |
| G2 Landmarks               | done  | see git log (`G2:`) |
| G3 Lisbon character        | done  | see git log (`G3:`) |
| G4 Driving feel            | done  | see git log (`G4:`) |
| G5 On foot                 | done  | see git log (`G5:`) |
| G6 Traffic and NPC life    | next  |                     |

## G1 play audit (2026-12-10, Apple M4, Chromium + Metal, 1280×720 and 1920×1080)

Route: Praça do Comércio → north through the arch into Baixa → Sé → Alfama/Portas do Sol → castle
hill → Cais do Sodré/Ribeira → Alcântara (25 de Abril approach) → Belém. Driven with real key
input; long hops by `__lisboaQA.teleport`. Frame rate was a flat 60 fps (vsync) everywhere at
Cinematic on the M4; 146–464 draw calls and 123k–612k triangles per frame (see G11 baseline).

The 15 worst problems, worst first:

1. **It is not a game yet.** The page opens on a developer panel (City view / Map / Time / Weather /
   Graphics selects) instead of a HUD; there is no title screen, objective, money, health or reason to
   drive anywhere. The bare URL `/` opens a grey test fixture, not Lisbon.
2. **Fall-through / void (blocker, fixed in G1).** A teleport or fast travel while the car was still
   rolling raced the frame loop's streamer update: the old area was re-requested, the destination
   tiles were unloaded, and the car landed in an unloaded void (no ground, grey screen, traffic 0).
   Placing the car on a building footprint (e.g. Jerónimos) sank it through the terrain trimesh.
3. **Stuck inside buildings (blocker, fixed in G1).** Resets inside a footprint (Rua Áurea block)
   left the car frozen in the building's collider with zero speed; B reset re-placed it in the same
   spot.
4. **Crashes are dead stops.** Hitting a facade at 45 km/h stops the car instantly with no bounce,
   sound, damage, smoke or consequence. No damage model at all.
5. **Vehicle camera clips into buildings** in narrow Baixa/Alfama streets and after collisions, showing
   facade interiors; no camera collision when driving.
6. **No police, no wanted level, no consequences.** Hitting pedestrians or driving on the pavement does
   nothing. `src/gameplay/wanted.ts` is unused by the live game.
7. **Missions are five fixture briefs in a `<details>` dropdown** with no world markers, no story, no
   fail states or rewards that the player can see.
8. **Landmarks missing.** Castle hill is an empty paved plaza; no 25 de Abril bridge (the A2 approach
   shows grey piers with an invisible deck), no Cristo Rei, Padrão, Jerónimos, Santa Justa lift. Only
   the arch, Belém Tower and the D. José statue exist.
9. **Pedestrians are dark box figures**, ~25–35 nearby, that do not react to the car.
10. **Traffic is thin and dumb:** exactly 7 cars wherever you are, no signals, no reaction to the
    player, cannot be entered or stolen.
11. **Location label never changes** — it says "Praça do Comércio" in Belém. No district names, no
    speedometer, no minimap on screen while driving.
12. **Driving feel is floaty-arcade:** steady acceleration to ~27 m/s, little weight transfer, handbrake
    is the same as the brake, no surface grip differences, only one drivable car.
13. **Lisbon identity is generic at street level:** facades read as Central European blocks; no
    azulejos except odd tiles, no calçada pattern visible at speed, no trams on the streets (only the
    Bica preview), no ferries on the Tagus.
14. **Audio is opt-in and thin:** silent until "Enable sound"; no sirens, tyres, crash sounds, trams or
    seagulls; one radio station.
15. **Robustness/perf debt:** a recurring WebGL warning (`glTexSubImage2D: Offset overflows texture
dimensions`, fixed in G1), the Lisbon smoke on SwiftShader can drop below its 30-frame floor when
    the machine is loaded, and frame-rate on a 2020 laptop GPU is still unmeasured.

### Fixed in G1

- Streaming race: the frame loop no longer re-streams while a teleport/fast travel is in flight, and
  self-heals if the ground under the actor is missing for more than 1 s (`src/main.ts`).
- Safe placement: `src/game/placement.ts` (`nearestRoad`, `insideBuilding`, `safeGroundPoint`) with
  tests. B reset, fast-travel parking and QA teleport use it.
- Watchdog (every 0.5 s): car below terrain by >5 m (not in a tunnel) or inside a footprint → back on
  the nearest ground road; same for the walking player.
- `src/world/env/shore-field.ts` disposes the shore-distance texture when its size changes (immutable
  WebGL2 storage), removing the texSubImage2D warning.
- Runtime projection `src/world/geo.ts` (`geoToLocal`) cross-checked against the pipeline projection.

Verified: lint, format, build, 633 tests, fixture smoke (863 frames), Lisbon smoke (257 frames on
rerun; first run in the batch hit the SwiftShader starvation flake), Bica smoke (335 frames). In
Chromium/Metal: teleport into the Rua Áurea block snapped to the road and drove off at 12 m/s;
Baixa → Jerónimos teleport while rolling loaded Belém and drove; `sinkCar()` recovered once.

## G2 landmarks (2026-12-10)

All models are original procedural geometry (`src/world/landmarks/lisbon/`), one or two draws each,
built when the player or camera comes within range and disposed beyond it (`registry.ts`). They
replace the OSM extrusions of the same objects (`prepareLandmarkChunk` in the streamed loader).

- **Ponte 25 de Abril** (`bridge.ts`): centreline averaged from both OSM carriageways
  (way/10073105, way/22286596), towers placed on the mapped piers (within 3 m), red towers with
  portal X-bracing, main cables and hangers, truss under the suspension span, approach viaduct
  piers, anchorage blocks. Deck profile 46.4 m at Alcântara → 64 m at the towers → 68 m mid-span →
  66 m at the south anchorage → 69.4 m where it meets the Almada hillside. The bbox ends at
  z = 3090, so the deck stops at z ≈ 3078 in a toll-plaza canopy with a closed barrier. The OSM pier
  and pylon footprints (`bridge:support`) are removed so they no longer extrude as 190 m towers.
- **Castelo de São Jorge**: crenellated walls and towers extruded from the mapped castle parts,
  keep flag. **Jerónimos**: limestone massing from relations 11318401/11318402, window rows,
  pinnacles, domed bell tower, south portal. **Praça do Comércio**: arcade skins on the yellow
  wings that face the square. **Padrão dos Descobrimentos**: slab, sword relief, stepped prow
  with figures pointing at the river, compass-rose pavement inland. **Cristo Rei**: Almada
  headland, portico pedestal (+82 m) and statue (outside the bbox; visible across the river).
  **Elevador de Santa Justa**: lattice tower, crown, walkway to Carmo, animated cabins.

Verified in Chromium/Metal (`views.mjs`): every landmark visible from a sensible viewpoint
(screenshots `g2-*.png` in the session scratchpad: bridge, tower close-up, Almada end, castle,
Jerónimos, Padrão from the river, Praça, Cristo Rei across the Tagus, Santa Justa). Bridge drive
(autopilot at 22 m/s from the Alcântara approach): all 4 wheels on the deck collider for every
sample from z = −40 to z = 2994 (3.0 km), deck height 47 → 68.6 → 55 m, 0 recoveries, ending
against the toll barrier at z ≈ 3077. Tests: `monuments.test.ts` checks each anchor against the
OSM footprint centroid (Padrão < 15 m, Santa Justa < 5 m, castle < 60 m, Jerónimos < 80 m, Cristo
Rei < 5 m), real-scale heights and the Padrão orientation; `bridge.test.ts` checks tower siting,
span length, grades < 7 %, cable clearance and the deck collider.

Fixed on the way: the fall-through watchdog treated a car on the bridge deck as "inside" the
warehouses below it and dropped it to the street. The building check now only applies within 4 m
of the terrain and never while a wheel touches a deck collider.

Checks: lint, format, build, 652 tests (80 files), fixture smoke 532 frames, Lisbon smoke 130
frames, Bica smoke 231 frames, all with zero console errors.

## G3 Lisbon character (2026-12-11)

- **Tram 28E** (`src/transit/lisbon/`): the route is derived from the 144 mapped tram tracks by a
  directed graph search through the 13 mapped 28E stops in each direction (oneway tracks preferred,
  reverse running penalised ×5), giving a 14.95 km loop (7.8 km east, 7.1 km west, 24 stops) on the
  real tracks through Estrela, Calhariz, Chiado, Baixa, Sé, Portas do Sol, Graça and Martim Moniz.
  Six original yellow-and-cream trams run it (`line-service.ts`: stops, dwell, terminal dwell,
  braking for obstacles, bell). Rails are drawn on the street around the player. Trams are solid
  (kinematic Rapier boxes near the player). **Board/alight with F** at any stop; the ride is
  continuous round the loop. **Blockable**: a car or the player on the track stops the tram 6.7 m
  short with a "tlim-tlim" bell every 3 s. AI traffic only holds a tram for 3 s, after which it
  creeps through at 1.4 m/s (traffic does not yield to trams yet — G6).
- **Elevador da Glória**: two counterbalanced cars on the mapped way (way/1378927509), Restauradores
  ↔ São Pedro de Alcântara, boardable. Bica keeps its existing implementation.
- **Tagus ferries**: Cais do Sodré ↔ Cacilhas (two boats, boardable, landing in Almada),
  Terreiro do Paço → Barreiro and Belém → Trafaria (run to open water at the bbox edge).
- **Miradouros**: Santa Luzia (pergola, bougainvillea, azulejo panel), Senhora do Monte, São Pedro
  de Alcântara and Santa Catarina (kiosks), Portas do Sol: balustrade, benches, lamps on the
  mapped viewpoint nodes facing their real view bearings. **F at a miradouro** starts a slow
  panorama; discoveries are remembered (`localStorage lisboa:miradouros`, n of 5).
- **District character** (`src/world/districts.ts`): 26 bairros. The facade shader now tiles
  azulejos by district (Alfama 24 %, Mouraria 20 %, Baixa 4 %…) in four original motifs and
  whitewashes Alfama/Belém plaster; terracotta tile roofs were already in the shader. The HUD
  location line now follows the player: nearest landmark within 120 m, miradouro within 45 m,
  else the district ("Alfama, Lisboa"), or the ride.

Verified in Chromium/Metal: boarded a 28E at Calhariz (offer "Tram 28E to Martim Moniz"), rode to
Praça Luís de Camões and got off; a parked car on the track held a tram 6.7 m short with 6 bells
in 15 s; rode Glória up in ~90 s; crossed Cais do Sodré → Cacilhas by ferry (~3.5 min) and landed
in Almada; panoramas at Santa Luzia, São Pedro de Alcântara and Senhora do Monte show Alfama roofs
and the river, and the castle. Screenshots `g3-*.png` (tram stop/ride/blocked, Glória, ferry,
docks, miradouro views, Alfama/Baixa/Belém streets). Tests: `line-service.test.ts` (7: stops and
reversal, obstacle braking and bell, beside-track, spacing and opposite lanes, determinism, loop
with repeated stop names and terminal dwell, traffic creep vs hard obstacles),
`miradouros.test.ts` (4), `districts.test.ts` (3).

Checks: lint, format, build, 666 tests (83 files), fixture smoke 700 frames, Lisbon smoke 195,
Bica smoke 304, zero console errors.

## G4 Driving feel (2026-12-11)

- **Grip by surface and weather** (`src/vehicles/surface.ts`): 1,784 OSM ways tagged
  `surface=sett/cobblestone/paving_stones` on drivable roads (Rua Augusta, Alfama, Chiado…) are
  rasterised to an 8 m grid (37,094 cells, 62 kB, lazy-loaded). Grip: dry asphalt 1, wet asphalt
  0.8, dry stone 0.8, wet stone 0.55. Roads wet within ~30 s of rain and dry over minutes.
- **Braking** is grip-limited: 20 m/s → 0 in 26 m dry (7.6 m/s²), 33 m wet asphalt, 47 m wet stone.
- **Weight transfer**: braking loads the front tyres and lightens the rear (up to 27 % of grip);
  the nose dips under hard braking.
- **Handbrake turns**: Space is now the handbrake (rear side grip ×0.3); S brakes then reverses.
  From 14 m/s with full lock the car swings round > 90° in a second without rolling.
- **Steering at speed**: a driver's steering winds on progressively (4.2/s, faster to centre,
  slower at speed) and the lock narrows from 0.52 to 0.14 rad. AI cars steer directly.
- **Hill starts**: hill hold keeps a stopped car still on a 10° slope (0.09 m creep, 0 m rollback
  pulling away).
- **Damage**: impacts are detected from the velocity change per step; integrity loss scales with
  speed and mass (10 m/s wall hit −0.28, 18 m/s −0.57, kerbs 0). Each hit dents the body where it
  struck (vertex deformation of the sculpted body; headlamps sink into a crushed nose). Below 40 %
  the engine loses power and smokes grey; at 0 it is a wreck: dead engine, charred paint, black
  smoke and flames. A synthesised crash thump/crunch/clank plays with strength.
- **Vehicle types**: hatchback, black-and-green taxi, delivery van, police car, the restyled
  step-through **scooter** (was "motorbike") and the **tram cab**: press **G** while riding a 28E
  to take the controls (W power, S brake, H bell, G hand back). A safety interlock still stops it
  for anything on the track; handing back resumes the timetable.
- **Taking cars**: walk up to a stopped or slow traffic car and press **E** ("E take the taxi").
  Traffic releases it (`release(id)`), the driver runs off, and your previous car stays parked
  (physical, damage kept) until you are 400 m away (at most three). Police cars warn that it will
  be noticed (wanted level is G7).

Tests: `handling.test.ts` (12: braking distance dry and wet, understeer on wet stone, handbrake
turn, progressive steering and narrowing lock, nose dip, hill hold and clean start, damage vs speed
with front dent, kerbs score no impact, wreck after repeated crashes with a dead engine and repair,
AI steering, determinism of a wet handbrake turn), `surface.test.ts` (4: run-length decoding, real
Lisbon streets stone/asphalt, grip order, wetting/drying), `line-service.test.ts` +3 (cab throttle
and doors, interlock, handing back).

Verified in Chromium/Metal: took a stopped van on Avenida da Liberdade; crashed in the Baixa
(one impact, integrity 0.28, stone grip 0.8) and saw the dented nose, then smoke and the wreck.
Recorded Baixa→Belém drive (`node tools/play/route-drive.mjs`, summary in
`docs/qa/g4-baixa-belem-drive.json`): 6,546 m GPS route from (−60, −250) to (−5990, 1060) driven by
the QA autopilot in 540 s and arrived 50 m from the goal. 259 samples, 0 below the ground, never fewer
than 2 wheel contacts, max 15.8 m/s, 17 % of samples on stone setts, 4 impacts (integrity 0.54). The
two recoveries were the script's own B unsticks behind stopped traffic (Rua do Alecrim and Av. 24 de
Julho); the fall-through watchdog never fired. Two fixes came out of the drive: building footprints
that cross a through road for 8 m or more are no longer extruded (`src/game/road-clearance.ts`;
way/708571908 sat across Rua do Alecrim), and the Almada and Alcântara district radii no longer label
the Santos waterfront "Almada" (`src/world/districts.ts`). The summary JSON predates the district fix.

Checks at the G4 commit: lint, format and build ok; 86 files / 689 tests pass; smokes 615, 55 and 118
frames over 30 s (fixture, Lisbon, Bica); `npm run test:e2e` 4 passed. The Lisbon smoke now waits up
to 15 s for the car to pass 0.5 m/s instead of reading after a fixed 500 ms: under SwiftShader it
renders about two frames a second, so one cold run had sampled before the car moved.

## G5 On foot (2026-12-11)

Controls on foot: WASD walk, Shift run, Space jump — and climb: jumping into a wall up to 1.7 m tall
vaults it and lands clear on the far side — Q punch (press again late in a punch for the other
hand), Ctrl cover against the nearest wall (A/D slide along it, Ctrl, Space or pulling away leaves).

- **Crowd figure** (`src/ai/peds/figure.ts`): an original jointed low-poly person (563 triangles:
  hips, knees, shoulders, elbows, head) posed in the vertex shader from a per-instance gait (phase,
  amplitude, run blend, fall), so walk, run, idle breathing and lying down cost no extra draws — the
  whole crowd is still one instanced draw. Outfits come deterministically from the agent id: 14 top
  colours, 8 trouser colours, 6 skin tones, 6 hair colours (grey for elders), and skirt, long coat,
  long hair, cap, shoulder bag and backpack variants, height 0.9–1.06 and build 0.9–1.18; stride
  follows height (elders shorter). Fleeing people run with bent elbows and lean.
- **Density**: pedestrian ways are subdivided every 6 m (paths 12 m, squares a 12 m grid) so long
  pedestrian streets such as Rua Augusta get people along their length; busy tiles hold up to 120.
  Measured 282 pedestrians around Rua Augusta at 58.5 fps (Metal, 1280×720, Cinematic).
- **Actions** (`src/player/actions.ts`, pure, 11 tests): free → punch (strike event at 0.13 s,
  0.36 s, combo to the other hand) / cover (wall within 1.05 m; movement projected on the wall
  tangent at 0.45) / stagger (landing 11–14 m/s: (v − 11) × 7 damage) / down (landing over 14 m/s
  or a car; topples as a rigid body θ'' = (3g/2L) sin θ with a small bounce, lies 1.5 s) → getup
  (0.8 s). Health 100, regenerates 2/s after 8 s; at 0 the player stays down and comes round 3.5 s
  later at the nearest street.
- **Climbing** (`src/player/physics.ts`, `src/stubs/lisbon-motion.ts`, controller): moves blocked
  while jumping ask the physics for a vault target. The AABB solver uses the box; the Rapier adapter
  rays the wall (low face hit, clear above 1.95 m, top from a down ray), then walks beyond it for a
  spot where the capsule fits, under open sky and no more than 3 m lower. The climb arcs over the
  top. Tested in both solvers (1.1–1.2 m walls cleared, 2.4–2.6 m walls refused, no vault without a
  jump).
- **Hits**: a punch knocks the nearest person in a 100° cone within 1.3 m down (they fall away
  from the player, lie 2.6 s, get up and run); everyone within 16 m flees and the crime is logged
  with its witness count for G7. A moving car (≥ 3 m/s) whose footprint touches the walking player
  knocks them down, shoves them along the car's travel against walls and costs 3.5 × (v − 2).
- **Rig** (`applyActionPose`): guard and straight punches with torso twist, cover crouch with the
  back to the wall, and the fall pivoting about the feet with loose arms.

Verified in Chromium/Metal with `node tools/play/on-foot.mjs` (summary in `docs/qa/g5-on-foot.json`):
34 people within 60 m on Rua Augusta; walk and run clips; one punch landed (person down 1.0, then
fleeing; 4 witnesses); car knock-down reached π/2 and got up at 75.5 health; cover taken 0.5 m from
a Baixa facade and slid along it; zero console errors. Screenshots checked: Rua Augusta at eye level
and from above towards the arch, the punched person lying in the street, the player knocked down,
and the player crouched in cover.

## Performance baselines

Fixture budget (`npm run perf:budget -- --skip-build`, SwiftShader, before any G11 work): ready
491 ms, 1.32 MB transfer, 47 fps, 9 draws, 828 tris.

Build (before G11): entry `index` 24.0 kB (10.1 kB gzip); largest JS `three.module` 352 kB,
`rapier` 296 kB, `three.core` 232 kB, `streamed-scene` 150 kB; Rapier WASM 3.08 MB; total gzip of
`dist/assets` 1.57 MB. (The 544 kB entry chunk quoted in STATUS.md is stale: the entry was already
split.)

Real Lisbon (`node tools/play/perf-lisbon.mjs cinematic`, 1920×1080, Apple M4 Metal, driving):

| Spot   | fps | avg ms | p95 ms | draws | triangles |
| ------ | --- | ------ | ------ | ----- | --------- |
| Praça  | 60  | 16.67  | 16.7   | 290   | 425,262   |
| Baixa  | 60  | 16.74  | 16.7   | 409   | 342,239   |
| Alfama | 59  | 16.67  | 16.7   | 464   | 611,508   |
| Belém  | 60  | 16.67  | 16.7   | 146   | 123,152   |

Ready in 0.78 s from a warm dev server. The M4 hits vsync everywhere; draw calls and triangles are the
numbers to drive down for a 2020-class laptop GPU.

## Known issues

- Lisbon smoke on SwiftShader is CPU-starved when run right after another smoke; rerun passes.
- Bbox south edge is z = 3090 (38.68° N): the bridge's south end (z ≈ 3118) and Cristo Rei
  (z ≈ 3212) are just outside the streamed terrain. The bridge is bounded by a closed toll barrier
  at z ≈ 3078; Cristo Rei stands on an authored headland block.
- Crowds walk the OSM pedestrian centre lines and square grids, not yet the pavements of ordinary
  streets, so Rua Augusta is busy but most streets are empty on foot (G6).
- Low walls in Lisbon are only those in the collision set (landmark walls, kiosks…); OSM
  `barrier=wall` is not imported yet, so most vaults happen at landmarks and props.
- The player on foot follows the terrain sampler only, so they cannot walk on bridge decks (cars
  can). Santa Justa reads as a dark silhouette when backlit; it is cast iron in reality too.
- Trams on single-track sections can overlap a tram running the other way (both directions use
  their own mapped track where OSM has two). Traffic does not yet yield to trams.
- AI traffic collides at junctions (front/side hits of 3–9 m/s seen in a minute on Avenida da
  Liberdade) and can stall in narrow streets; with damage on, such cars dent and smoke. Give-way and
  junction conflict handling is G6 work.
- Elevador da Glória is shown in service; OSM marks it out of use since the 3 Sep 2025 accident.
  It is presented as everyday heritage transport only — no mission or destruction involves it.
- Lisbon smoke frame counts vary 130–260 on SwiftShader depending on machine load; G11 measures
  on the GPU instead.

## Next

G6: traffic and NPC life — live signals, lanes, give way, honking, reacting to the player;
pedestrians on pavements and crossings who react (and get knocked down by cars) and ride trams;
density by time and district; sim tests; a 10-minute headless sim with no deadlocks.
