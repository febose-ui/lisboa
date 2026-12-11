# LISBOA overnight handoff — "GTA, but only Lisbon"

Current branch: `overnight/gta-lisbon-dec11-r8` from R7 `728c2ad`. The overnight work started at `c19e9f2` and
inherits `overnight/gta-lisbon-dec11`, `overnight/gta-lisbon-dec11-r2`,
`overnight/gta-lisbon-dec11-r3`, `overnight/gta-lisbon-dec11-r4`,
`overnight/gta-lisbon-dec11-r5` and `overnight/gta-lisbon-dec11-r6` (r7 started from r6 `885040d`). A later thread should
merge the current branch into its new local branch and use this file to pick up the work.

## How to run the game

```sh
npm ci
npx playwright install chromium
# Generated Lisbon data is gitignored. Clone it from the primary checkout (APFS clone, no copy cost):
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/lisbon public/
cp -cR /Users/ops/.t3/scratch/2026-12-10-role-you-are-the-lead-dd1d9757/public/world public/
npm run dev
```

Open [LISBOA](http://127.0.0.1:5173/) to play. `/?world=lisbon` enters the city directly,
`/?world=lisbon&qa=1` exposes developer controls and `/?world=fixture` opens the test scene.
Dev, `npm run preview` after a build, and the QA tools use `127.0.0.1:5173`. The address stays fixed when Vite encounters a port
conflict. To run smoke while the game is already serving
from this checkout, set `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173`.

Checks (all must pass before a commit): `npm run lint`, `npm run format:check`, `npm run build`,
`npm test`, `npm run smoke`, `npm run smoke -- --lisbon`, `npm run smoke -- --bica`.

### QA tools added on this branch

- `tools/play/shots.mjs <outDir> '<json views>'` — Metal-GPU screenshots of `?world=lisbon` views.
- `tools/play/drive-audit.mjs <outDir> '<json legs>'` — teleports (via `__lisboaQA.teleport`), holds
  keys, traces position/speed, screenshots each leg and reports fps.
- `tools/play/eval.mjs '<json steps>'` — runs JS expressions / waits / key presses in a live page.
- `tools/play/perf-lisbon.mjs [gfx]` — 1080p real-Lisbon GPU probe at Praça, Baixa, Alfama and
  Belém using the W15 overlay (fps, frame times, draws, triangles, heap).
- `node tools/play/coastal-drive.mjs .cache/play/g4 --video` records a continuous real-world
  Baixa → Belém drive, with game-canvas video, snapshots and sampled wheel-contact evidence.
- `node tools/play/polish.mjs [outDir] [--quick]` — the G12 fresh-player playthrough (credits,
  onboarding, first mission, punch → wanted → escape, night rain, fall-through recovery, the full
  Baixa → Belém drive unless `--quick`, and a Tagus sunset).
- `node tools/play/canvas-views.mjs <outDir> '<json [{name, eye, look, time, weather, quality, car:[x,z,heading], wait}]>'`
  — game-canvas captures with time/weather/teleport per view (no page or desktop screenshots).
- `node tools/play/run.mjs <scenario.mjs> [outDir] [--query=?world=lisbon&qa=1] [--size=WxH] [--video]`
  (R7) — runs a scenario module (`export default async ({ page, canvas, shot, wait, hold, log, ready })`)
  in Metal Chromium against the dev server, records page video with `--video`, and prints every console
  error, warning and failed request. Do not edit modules the page imports while a run is going: Vite
  reloads the page and the run fails.
- `__lisboaQA.recoveryLog` (R7) lists why the watchdog recovered the car (`fell`, `missing-ground`,
  `water`, `building`) with the position; `repairCar()` restores integrity between crash runs;
  `areasNear(x, z, r)` lists loaded landuse areas.
- `?world=lisbon&qa=1&hour=8` (R7) starts the clock at that hour. `__lisboaQA.praca` reports the
  square's population by role, how many are seated, `visible` (people in the camera frustum within
  120 m), birds (pigeons, airborne, scatters, gulls), props (terraces, parked, taxis, boats) and the
  parked cars.
- `__lisboaQA.pick(fx, fy)` (R7) raycasts from the camera through a canvas fraction (0–1) and returns
  the first hits' object paths (`mesh < group < Scene`), points, normals and distances. It is how
  the road spike and the flat miradouro below were identified.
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
- `node tools/osm/build-lisbon-lines.mjs` regenerates `src/transit/lisbon/lines.json` (28E loop,
  Glória, ferry terminals, miradouros) from `.cache/osm`.

## Goals

| Goal                       | State | Commit    |
| -------------------------- | ----- | --------- |
| G1 Baseline and play audit | done  | `bf97ec7` |
| G2 Landmarks               | done  | `cdde6f8` |
| G3 Lisbon character        | done  | `324bef4` |
| G4 Driving feel            | done  | `9d63a73` |
| G5 On foot                 | done  | `416513e` |
| G6 Traffic and NPC life    | done  | `3a5a876` |
| G7 Police and wanted       | done  | `d38849f` |
| G8 Missions and story      | done  | `5fc748b` |
| G9 HUD and UI              | done  | `0df7e2b` |
| G10 Audio                  | done  | `cfbd177` |
| G11 Performance            | done  | `a2aacce` |
| G12 Polish                 | done  | `bccd4a4` |

### R7 goals (review fixes C1–C8, then C9–C14)

| Goal                                  | State | Commit    |
| ------------------------------------- | ----- | --------- |
| C1 False "Recovered the car" at Praça | done  | `bff0f6b` |
| C2 Living Praça do Comércio           | done  | `8e25e1f` |
| C3 Ground and calçada readability     | done  | `9a8abb9` |
| C4 Landmarks at the spawn             | done  | `2e08afd` |
| C5 Arcades, façades and light         | done  | `b6961c2` |
| C6 Characters and reactions           | done  | `1aa51ec` |
| C7 HUD cleanup                        | done  | `930c691` |
| C8 Onboarding and first ten minutes   | done  | `7cfe4da` |
| C9 Living city systems                | done  | `76839b7` |
| C10 Deeper crime and police play      | done  | `0d291fe` |
| C11 More missions and side activities | done  | `728c2ad` |
| C12 Interiors and enterable places    | done  | `6de9f64` |
| C13 Laptop performance                | done  | R8        |
| C14 Codebase health                   | open  |           |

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

## G4 Driving feel

- Rapier uses a lower centre of mass, stronger suspension damping, smoothed speed-sensitive
  steering and front-biased service braking. Space brakes all wheels and Shift locks the rear
  wheels with reduced lateral grip. The hill holder maintains brake pressure for up to 0.65 s
  after release until the driver accelerates. Wheel traces use the streamed carriageway and
  terrain material classification, with wetness from the weather system. Wet sett paving gives
  less grip than wet asphalt. The coefficient is a game tuning value.
- Press E beside a traffic vehicle to take its existing chassis out of AI control. Keep its
  damage and momentum. Exit and re-enter the same parked vehicle. Traffic includes hatchbacks,
  Lisbon taxis, vans, scooters, police cars and buses. Press Q when riding the 28E for the cab
  view; the tram remains on its automatic service.
- Physical impacts lower integrity and deform the damaged side of the outer body. At low
  integrity the engine loses power and smoke trails from the bonnet. A wreck cannot drive
  and the player can leave it. B can right a chassis while retaining its damage.

Verification on Apple M4 Chromium with Metal. The 6.55 km Baixa → Cais do Sodré → Alcântara →
Belém drive took 7 min 49 s using the in-game controls via the QA autopilot. Traffic stayed
enabled. The car finished 11 m from the Praça do Império route endpoint with 15% integrity.
Across 1,379 samples, 1,374 had four tyre contacts and five had two. Minimum chassis clearance
over sampled terrain was 0.48 m. The car needed zero recoveries and the page reported zero
errors. The run is stored locally under `.cache/play/g4/` as `baixa-belem.webm`,
`coastal-drive.json`, and the Baixa, Alcântara and Belém screenshots. The separate `wreck.png`
shows bonnet smoke from a physical strike, and `tram-cab.png` shows the 28E camera. Chromium
also verified entering, exiting and re-entering the same moving traffic van.

Lint, format and build passed. Vitest passed 670 tests with one skipped across 83 files.
Playwright passed four fixture end-to-end checks with the two optional map captures skipped.
The fixture, Lisbon and Bica smokes passed with 216, 142 and 129 frames respectively and no
console or page errors. The isolated Rapier tests cover dry and wet asphalt versus wet
calçada stops from 50 km/h, holding and starting on a 10° ramp, scooter balance, wall impact
damage, engine disable on wreck and traffic takeover retaining the same chassis.

## G5 On foot

- The instanced crowd has original human figures with faces, jackets, trousers and bags.
  Body proportions, colours and gait vary by pedestrian. Idle, walk, run and stagger poses
  run in the same instanced draw. Two lines of walkers on the mapped Rua Augusta pedestrian
  route add activity in Baixa.
- The player sprints with Shift and jumps with Space. Walking into a low obstacle vaults
  it when the streamed collision geometry leaves room to land. X enters cover beside a
  wall or bench and leaves it again. In cover, movement follows the wall. Q punches.
  A strike staggers the closest pedestrian in reach and makes nearby people react.
- A moving traffic chassis can knock the player off their feet. The character takes the
  impact's momentum, tumbles, and gets back up. The motion uses the same fixed-step player
  simulation that handles jumping and ledges.

Chromium on the M4 verified the Rua Augusta crowd and a punch that staggered a pedestrian,
cover and a vault at the Miradouro de Santa Catarina bench collider, and a knockdown and
recovery after a hit from live traffic on Avenida da Ribeira das Naus. Canvas captures are
under `.cache/play/g5/`: `rua-augusta.png`, `punch.png`, `cover.png`, `vault.png`, and
`knockdown.png`.

Lint, format and build passed. Vitest passed 676 tests with one skipped across 83 files.
Playwright passed four checks with two optional captures skipped. The fixture, Lisbon
and Bica smokes passed with 417, 77 and 108 frames respectively and no console or page
errors. The smoke harness now waits for movement and the minimum vehicle speed before
releasing the drive input, so it remains valid at low software-rendering frame rates.

## G6 Traffic and NPC life

- Signal heads use the live traffic controller. Mapped posts face their inferred approach.
  Opposing approaches share a green, perpendicular approaches wait, and an all-red interval
  opens pedestrian crossings. Phase durations are authored.
- Drivers slow for people in the road, parked cars and 28E trams. Drivers yield or steer
  around a player in the lane, accelerate away from fast tailgating and honk when held up.
  Traffic demand follows time of day and district.
- Crowds use tile-local pavement and crossing links built from streamed streets and open
  pedestrian areas. Nearby traffic makes walkers move away from danger. Up to three
  pedestrians can board each 28E tram and alight into the crowd at a subsequent streamed stop.
  Where a platform meets the local walk network, commuters wait for a tram.

The fixed-step headless district simulation passed 600 simulated seconds at 60 Hz with
11 active vehicles at peak and 686 edge changes. All traffic stopped together for at most
one second, and the longest individual stop was 22 seconds. Vitest passed 681 tests with
one skipped across 86 files. Playwright passed four checks with two optional captures
skipped. Lint, formatting and build passed.

Chromium with Metal showed the same mapped head switching from green to amber near Praça do
Comércio. The local canvas captures are `.cache/play/g6/r4-signal-green.png` and
`.cache/play/g6/r4-signal-amber.png`. At Calhariz a waiting commuter boarded 28E car 6.
The passenger unit test verified alighting after an intervening unloaded stop.

The fixture and Bica smokes passed with 591 and 181 frames in their 30-second samples.
The Lisbon smoke passed with 128 frames before the platform queues were added. The queues
were then verified in the Calhariz browser check. All three passing smokes reported zero
console or page errors.

## G7 Police and wanted

- A patrol with a clear view can report speeding. Civilian and police witnesses can
  report assaults, car theft and pedestrian collisions. Buildings interrupt sight.
- Police patrol the streamed road graph, take the route toward the last reported
  position and pursue when they see the player. A following unit can ram a car it
  has caught. Intercept units drive ahead and slow to box the player in. Four stars
  bring up to two stationary roadblocks on the approach.
- The wanted minimap shows the last known search area. Break sight for nine seconds
  to start losing heat. Police return to ordinary patrols once the search ends.
  The chase cars have original blue flashes and blue-and-white bodywork.

With the preview running, run `node tools/play/pursuit.mjs`. The Playwright script
stages a punch and a traffic takeover near witnesses, then drives and escapes on
foot using keyboard controls. When traffic blocks the escape route, the script can
stage the final sight check at a nearby sheltered pavement within the search area.
It checks three stars, active pursuit and the return to zero stars. Canvas captures
and the run trace go to `.cache/play/g7/`.

The Chromium/Metal run reached three stars with two pursuit units and an intercept
unit in Baixa. Speeding raised the level to four and dispatched two roadblocks. The
test used the sheltered-pavement fallback and the search cleared with no browser
errors. An earlier browser run escaped to Praça do Comércio using driving and
on-foot inputs after the two staged encounters.

Lint, formatting and build passed. Vitest passed 685 tests with one skipped across
87 files. The fixture, Lisbon and Bica Chromium smokes passed at 671, 132 and
169 frames respectively in their 30-second samples. All three reported zero
console or page errors.

## G8 Missions and story

Inês and the dock manifest connect eight original missions. Start them from **Missions**.

| Mission           | Route and objective                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| Dispatch at Dawn  | Collect the envelope at Praça do Comércio and deliver it in Chiado.                                 |
| The Baixa Getaway | Bring a car to Conceição, lose the police and reach Santa Catarina.                                 |
| The Yellow Line   | Take the 28E towards Martim Moniz from Calhariz, then alight at the Sé.                             |
| April Crossing    | Pass five timed gates southbound on the 25 de Abril deck.                                           |
| Proof in Belém    | Take the requested photographs with **C** at the tower and Padrão.                                  |
| A Quiet Delivery  | Take cover at Santa Luzia and walk the photographs to São Vicente.                                  |
| The Last Ferry    | Board the ferry at Cais do Sodré and disembark in Cacilhas after the search clears.                 |
| The Open Ledger   | Collect the manifest at Cais do Sodré, drive through Rossio, and meet Inês in Graça after escaping. |

- Objective markers, time limits, the current instruction and bank balance reflect the
  active mission. A vehicle hit can fail a mission when health reaches zero. **Retry
  checkpoint** restores the last street position and earlier mission state. When a
  mission advances aboard transit, retry starts from the previous street checkpoint.
- Taxi fares require a taxi. The Monsanto race and five hidden azulejo tiles provide
  side activities. Press **F** beside a tile. Rewards and collected tiles share the
  versioned gameplay save. Existing saves load with an empty tile collection.
- Bridge gates require tyre contact with the deck. Checkpoint restore loads landmark
  colliders before placing the car. The chase camera follows the chassis height on
  elevated roads.

Run `node tools/play/story.mjs` with the Lisbon preview running. It uses the real mission
menu, checkpoint retry, boarding and camera inputs. It stages positions along the routes
and advances the transit clock between stops. All eight missions complete in the same
session, then the script reloads the browser and verifies completion, money and an azulejo
in the save. Canvas captures and the run trace are stored under `.cache/play/g8/`.

The Metal Chromium run verified the 28E and Cacilhas rides, checkpoint retry and all
eight completions. The final bridge checkpoint had three tyres on the deck. The
reloaded save contained €1,265, including the first azulejo reward, and the browser
reported zero errors.

Lint, formatting and build passed. Vitest passed 695 tests with one skipped across
88 files. The fixture and real Lisbon smokes rendered 396 and 165 frames in their
30-second samples with zero console or page errors.

## G9 HUD and UI

- The bare URL now loads Lisbon with a progress indicator and opens the title menu
  over Praça do Comércio. Choose New game or Continue. Pause with **Esc** or
  **Start** on a standard controller. The settings menu works before and during play.
- The persistent heading-up minimap draws the streamed roads, route, objectives
  and police search area. The HUD shows health, money, speed while driving, wanted
  stars, active objectives and notices. The full map names districts and limits
  labels where they would overlap.
- Choose English or Portuguese. Graphics, master volume, look sensitivity, inversion
  and controller dead zone persist in this browser. The settings panel lists the
  keyboard and controller mappings. **Y** opens the map on a standard controller.

Run `node tools/play/hud.mjs` against the dev preview to check and capture the loading,
title, pause, settings, map and HUD screens. The test drives menu navigation and
movement through a standard Gamepad API snapshot and verifies stored settings on reload.
Captures are in `.cache/play/g9/`.

The Metal Chromium run verified the Portuguese map, GPS line and settings persistence
with zero browser errors. Lint, formatting and build passed. Vitest passed 698 tests
with one skipped across 89 files. The fixture smoke rendered 307 frames in 30 seconds
with zero browser errors. The fixture Playwright suite passed both boot checks and
the walking check. The driving check passed on an isolated rerun after the first
run recorded 133 of the required 201 samples under concurrent load. Two optional
captures were skipped.

## G10 Audio

Select **Enable sound** in the street HUD. Press **H** while driving to honk.
Turn on the radio and press **R** or **Next station** to cycle Rádio Vaga 98.6
(synth), Rádio Mirante 91.3 (fado-inspired guitar) and Linha Noite 104.2 (club).
Tuning fades between stations and displays the current programme. Music and
effects are generated by the browser.

The engine follows load and gear changes. Hard braking and lateral slip change
the tyre sound, and collisions have a spatial impact cue. The closest active
police siren and passing 28E have spatial voices. Street-car horns and tram bells
come from live simulation events. Footsteps follow grounded movement and select
calçada, asphalt or soft ground from the same streamed paving data used for tyre
grip. The OSM shoreline shapes the Tagus wash and gull mix. The outdoor bed
follows time, rain and pedestrian demand.

Run `node tools/play/audio.mjs` against the dev preview to verify gesture gating,
radio controls, pause and mute. Chromium also renders the three stations and
isolated footsteps, skid, siren, tram and impact graphs offline. Results are in
`.cache/play/g10/audio.json`.

The live audio browser check passed with zero autoplay, console or page errors.
It observed a single context after enabling sound, all three stations, audio
pausing on the menu, and mute and unmute on the same context. Lint, formatting
and build passed. Vitest passed 700 tests with one skipped across 89 files. A
heightmap check that timed out on the first run now finds the first null sample
with a single assertion over the complete grid.

The fixture and real-city SwiftShader smokes passed at 73 and 122 frames in
30 seconds. The Bica SwiftShader run timed out waiting for outbound movement.
It passed boarding, riding and alighting with `npm run smoke -- --bica --gpu`
on Apple Metal at 1,787 frames in 30 seconds. All three passing runs had zero
console or page errors.

## G11 Performance

The Lisbon preview fetches and decodes binary map tiles in a worker. Cancelled
tile requests release their worker jobs, and a browser without workers uses the
same decoder on the main thread.

The inner ring keeps detailed walls, pitched roofs, paving and lighting. The
outer ring uses instanced blocks for rectangular buildings, lighter massing for
complex footprints and simpler tree crowns. A frustum test and a conservative
terrain horizon can hide distant building tiles from the render. The roads and
collision data stay available to traffic and the player. The four azulejo
motifs share a small mipmapped texture, and the district palette is assigned
once per building. Road materials and tree models are reused across tiles.

Fast renders directly. Balanced uses grading and SMAA, with bloom during wet
weather and low light. Cinematic adds ambient occlusion and daytime bloom.
The browser loads the post-processing pipeline and ambient occlusion when
their presets require them.

Balanced at 1920×1080 on Apple M4 Metal Chromium, using the same four driving
probes before and after the changes.

| District | FPS before | FPS after | Draws before | Draws after | Triangles before | Triangles after |
| -------- | ---------- | --------- | ------------ | ----------- | ---------------- | --------------- |
| Praça    | 59         | 60        | 170          | 149         | 249,926          | 224,103         |
| Baixa    | 58         | 55        | 240          | 203         | 216,824          | 208,561         |
| Alfama   | 56         | 60        | 208          | 212         | 295,042          | 292,190         |
| Belém    | 60         | 60        | 82           | 68          | 74,608           | 74,451          |

The four after-run p95 frame times were 16.7, 16.8, 16.7 and 16.7 ms. Baixa
recorded one long task and an 83 ms maximum frame. The other three districts
stayed within 16.8 ms. The Alfama probe culled a distant building tile behind
terrain. Ready time was 7,015 ms before and 6,833 ms after on the dev server.
The captures and counters are in `.cache/play/g11/after/final-metal/`.

The production entry went from 41.53 kB to 40.15 kB (16.24 kB gzip).
The worker is a separate 4.57 kB file. The Balanced post pipeline is 81.40 kB
and the Cinematic ambient occlusion pass is a separate 29.89 kB chunk.

The 1024×1024 Baixa road mask matched its pre-change capture pixel for pixel.
`perf:topdown` reported edge IoU 1.000, luma correlation 1.000 and mean luma
difference 0.0. The independent synthetic comparison self-test reported
1.000, 0.990 and 0.4 both times. This checks road rendering against the prior
build. A separately rendered OSM reference remains outside this run.

Lint, formatting and build passed. Vitest passed 703 tests with one skipped
across 90 files, including terrain occlusion and shared tree disposal.
Chromium also booted with workers disabled and switched among Fast,
Cinematic and Balanced with zero browser errors.

The strict fixture budget passed on Apple Metal before and after. Ready time
improved from 3,268 ms to 1,459 ms. Both runs measured 60 fps, nine draws,
828 triangles and 1.33 MB of initial transfer. SwiftShader improved from
4,465 ms and 2 fps to 2,725 ms and 3 fps. Both software runs missed the tool's
5 fps floor under the shared machine load.

The 30-second fixture smoke rose from 73 to 213 frames. Chromium with Metal
rendered 1,797 frames in the full Lisbon smoke and 1,787 at Bica. All three
smokes passed with zero browser errors. Bica also measured 1,787 frames in G10
on Metal. The G10 full Lisbon smoke used SwiftShader.

## G12 Polish

- **Onboarding.** A new game opens a "First drive" coach (`src/ui/onboarding.ts`): walk, get
  into the turquoise hatchback (E / controller X), accelerate, brake, then "Start the delivery"
  launches Dispatch at Dawn. Skip dismisses it; `localStorage lisboa:first-drive` remembers it.
  English and Portuguese. Hidden under menus and the full map.
- **Credits.** Title and pause menus have a Credits screen listing the original work and the map
  and elevation sources (OpenStreetMap, Copernicus, …) with links and licences.
- **Wet streets.** `src/stubs/lisbon-wet-streets.ts` patches the road and terrain materials:
  wetness darkens and smooths paving in puddle-shaped patches, reflects the same sky gradient and
  sun as the Tagus, ripples in rain and, at night, smears lit-window light into warm streaks that
  follow the viewer's azimuth.
- **Night balance.** The night street-glow fill was a near-daylight orange; it is now 0.5× (was
  1.1×) with a less saturated bounce colour, night exposure lift 0.24 (was 0.42) and night bloom
  0.46 (was 0.71). Narrow Baixa streets now read as night with lit windows instead of sunset.
  The grade no longer lifts near-black (contrast fades in above luminance 0.015–0.3).
- **Camera.** The driving camera sits lower and closer at rest and pulls back and widens its FOV
  (54° → 59°) with speed. The smoothed eye is clamped in front of walls and terrain each frame
  (`constrainCameraBoom`, also used by the on-foot camera), so it no longer swings through facades.
- **Fall-through and stuck fixes.** The watchdog remembers the last safe pose (including bridge
  deck poses), recovers a car that sank into the Tagus or dropped below an unloaded map, and if no
  nearby ground road is loaded it streams the spawn area before placing the car or player there.
  Entering a car is blocked during a recovery. Belém Tower now has a foundation so the bastion no
  longer floats over low water.

Verification (Apple M4, Chromium + Metal, port 5194):

- `node tools/play/polish.mjs .cache/play/g12` (full run, before the final night-light tuning):
  credits links present, the four onboarding lessons advanced from real key input, the coach
  started Dispatch at Dawn and it completed (€75). A punch near witnesses gave 1 star; the player
  escaped on foot and the level returned to 0. Night rain reached wetness > 0.39, `sinkCar()`
  recovered with tyre contact, and the 6,548 m Baixa → Belém autopilot drive finished with 1,317
  samples, 0 recoveries, min 2 wheel contacts, min clearance 0.51 m, 45 % integrity. 0 errors.
- The `--quick` run was repeated after the lighting changes: all stages passed, escape without
  the staged fallback, 0 errors.
- Screenshots (committed, 1280 px JPEG): `docs/screenshots/g12/` — `credits`, `first-drive`,
  `dispatch-pickup`, `wanted`, `escaped`, `wet-baixa`, `night-rain-chase`, `night-praca`,
  `arrived-belem`, `tagus-sunset`.

Checks: lint, format and build passed. Vitest 704 passed, 1 skipped (90 files). Smokes against
the 5194 server: fixture 758 frames (SwiftShader), Lisbon 1,800 frames (Metal), Bica 1,800 frames
(Metal), all with zero console or page errors.

## After G12 — police consequences and foot officers (R6, `45842a7`)

- **Foot officers.** Stopped patrol cars within 48 m now deploy up to two uniformed officers each
  (squad cap four). Officers run at 4.6 m/s, hold outside the suspect's car door instead of clipping
  through the chassis, can be punched or knocked down by a vehicle, slide with the blow and recover.
  Their building avoidance keeps one wall-following side until the line to the suspect clears and
  slides along obstacle faces rather than vibrating in place (`src/gameplay/officers.ts`,
  `src/stubs/lisbon-officers.ts`).
- **Pursuit behaviour.** Police traffic can turn from the node nearest a suspect onto the street the
  suspect is actually using when the routable network ends, and a patrol car behind a slow suspect
  pulls up rather than driving through them. Lane projections now expose whether a point lies beyond
  the lane end, so a suspect around a corner no longer brakes a patrol car on the wrong street.
- **Consequences.** `src/gameplay/consequences.ts` has real OSM-derived PSP stations and hospitals,
  an arrest meter, crash injuries and quiet-period health regeneration. Detention fails the active
  mission, clears the wanted level, charges a capped fine, exits the car and releases the player on
  foot outside the nearest police station. Hospitalisation similarly charges a capped bill and
  discharges the player at hospital with health restored. Stopped cars hold their brakes on hills.
- **QA.** `window.__lisboaQA` exposes officers, enriched police-unit positions, `crime`, `injure` and
  `health`; `tools/play/consequences.mjs` performs the live browser acceptance run.

Verification on this worktree (Apple M4, Chromium + Metal for the live consequences run):

- `LISBOA_ORIGIN=http://127.0.0.1:5196 node tools/play/consequences.mjs .cache/play/consequences-r6`:
  officers deployed, minimum officer distance 2.7 m, detention completed, release was on foot at
  wanted level 0 outside 2.ª Esquadra – Baixa Pombalina; a 150-point injury produced the hospital
  outcome and discharge at health 100. Browser errors: none. Screenshots: `boxed-in.png`,
  `detained.png`, `hospital.png` under `.cache/play/consequences-r6/`.
- `npm run lint`, `npm run format:check` and `npm run build` passed.
- `npm test`: 725 passed, 1 skipped across 93 files.
- Smokes: fixture 1,174 frames, Lisbon 187 frames and Bica 276 frames over 30 s each, all with zero
  console or page errors. These Lisbon/Bica runs used the smoke tool's software renderer on a loaded
  machine, so their frame counts are not GPU performance measurements.

### Police emergency street access (R6 follow-up, `554e770`)

- Pedestrian streets are part of the streamed traffic navigation graph, but only dispatched police
  (or a police car already leaving one) may use them. Civilian spawning and routing still reject
  them. Emergency speed there is capped at about walking pace.
- Dispatched police may contraflow a one-way street cautiously when the legal one-way network cannot
  reach the suspect. This is limited to active police orders and capped at 5.6 m/s; normal traffic
  still follows serialized directions.
- Unmarked single-lane and pedestrian streets now centre the vehicle path instead of offsetting it
  half a lane into the facade. This was a general lane-geometry bug affecting narrow Lisbon streets.

Verification: the new fixture tests cover pedestrian-street access, civilian exclusion and emergency
contraflow. The live consequences run still completed detention and hospital discharge with zero
browser errors (`.cache/play/consequences-centred/`). `npm run lint`, `npm run format:check`,
`npm run build` and `npm test` passed (727 passed, 1 skipped, 93 files). Smokes passed: fixture
1,149 frames, Lisbon 174 frames and Bica 229 frames over 30 s each.

Baixa's pedestrian core can still leave patrol cars tens of metres from the suspect at physical
access boundaries; foot officers are the intended final approach there.

### Traffic intersection handoff (R6 follow-up, `5fcbb22`)

- Traffic now hands a vehicle to its next edge when its centre is within 1.2 m of the lane end
  instead of requiring an exact projected endpoint. Physical cars no longer orbit or stall a few
  decimetres before a node, which was especially visible on narrow pedestrian streets and dense
  junction queues.
- A regression test places a car 0.9 m before the node and verifies the handoff. The ten-minute
  headless city-life simulation remains healthy: 747 junction crossings, longest gridlock 1 s and
  longest stopped vehicle 8 s.
- Verification: build, lint and format passed; 728 tests passed and 1 skipped across 93 files.
  Smokes passed: fixture 1,080 frames, Lisbon 157 frames and Bica 248 frames over 30 s each. The
  live consequences run again completed detention and hospital discharge with zero browser errors
  (`.cache/play/consequences-nodehandoff/`).

### Foot officers route along streets (R6 follow-up, `2a20cdd`)

- New `src/gameplay/footpath.ts` builds a pedestrian network from the streamed OSM road polylines
  (all ground-level walkable classes, either direction, no bridges/tunnels/motorways) and runs A*
  from any point to any point, snapping both ends to the nearest street. `createStreamedFootRouter`
  caches the network until the set of loaded chunk objects changes.
- Foot officers keep the straight run when the line is clear. When a building is in the way they
  request a street route (replanned every 1.6 s or when the suspect drifts 7 m), pull the string to
  the furthest visible waypoint and only then fall back to wall-following. Previously a concave
  block (courtyard open towards the patrol car) trapped them; the regression test shows wall
  following alone stalls 18.5 m away while routed officers arrive.
- Verification: 736 tests passed and 1 skipped across 94 files; lint, format and build passed. The
  live consequences run reached detention in 34 samples instead of 72-80 in the previous three runs,
  with zero browser errors (`.cache/play/consequences-footpath/`). Smokes passed: fixture 908 frames,
  Lisbon 135 frames, Bica 141 frames over 30 s under a load average near 19; an immediate rerun gave
  Lisbon 173 and fixture 1,124 frames, matching earlier baselines, so the dip was machine load.

### R6 visual and performance pass (`ceceb97`)

- The player uses one skinned draw with continuous sleeves and trousers, sculpted features and
  the existing gameplay poses. Indexed pedestrians retain their simulation when outside the view
  and upload instance data for visible agents only. Officers use the same revised crowd geometry.
- Limestone grout and irregular stone courses use mipmapped material detail. Praça do Comércio
  keeps the mapped fine-gravel centre, with a dark mosaic border and continuous plaza paving over
  mapped footpaths. Window reveals, glass and curtains add variation to the facades.
- Street markings evaluate on the road ribbon itself so they follow the road grades and bends.
  Balanced combines display conversion and grading, uses FXAA and draws bloom at reduced
  resolution. Cinematic loads ambient occlusion and SMAA on demand. Balanced limits the 3D
  framebuffer to 4 MP and Fast limits it to 1080p. The HTML interface stays at the device resolution.
- The title uses a new Praça do Comércio composition. The Bica start frames the detailed cabin
  and the downhill street from inside boarding range. Dev, production preview and browser QA use
  port 5173 under [one shared configuration](../tools/local-preview.json).

The production captures were taken at 1440 × 900. [Title](screenshots/r6-visual/title.jpg) ·
[Praça do Comércio](screenshots/r6-visual/praca-on-foot.jpg) ·
[Player close-up](screenshots/r6-visual/character-front.jpg) · [Bica](screenshots/r6-visual/bica.jpg)

Chromium checked the portrait title layout and live graphics preset changes at 2× device pixel ratio.
A production preview launch while dev owned 5173 reported the conflict. Owned smoke and performance
servers wait for their own startup announcement. The smoke check rejected a second launch while
Playwright held the port.

The matched Apple M4 Metal Chromium run used Balanced at 1920 × 1080. The final samples reached
60 fps at all four locations with a 16.7–16.8 ms p95. The frame rate is limited by the test display
refresh. Submitted triangles fell about 12% across the samples. The JS heap snapshot rose from
73 MB to 78 MB. Baixa recorded 243 draw calls versus 226 before, while the other routes improved.

| Route             | Triangles before → after | Draw calls before → after |
| ----------------- | -----------------------: | ------------------------: |
| Praça do Comércio |        265,006 → 244,346 |                 155 → 149 |
| Baixa             |        261,680 → 223,438 |                 226 → 243 |
| Alfama            |        292,721 → 259,637 |                 195 → 187 |
| Belém             |          84,463 → 65,486 |                   69 → 66 |

The default post bundle fell from 45.17 to 6.70 kB gzip after moving SMAA to Cinematic. The
production entry bundle is 46.01 kB before compression and 18.44 kB gzip. The production fixture
passed the strict budget on both runs at 362–683 ms ready, 1.34 MB cold transfer and 60 fps. Benchmarks and
browser logs are under `.cache/visual-pass/`.

The live playthrough started a new game, completed the first-drive coach and Dispatch at Dawn,
received €75, triggered and escaped a police response, and recovered from a staged fall-through.
The run exercised rain and wet paving and recorded zero console or page errors. Lint, formatting,
build, 739 unit tests and the synthetic top-down check passed. The unit suite had one skip.
Playwright passed four scaffold tests with two gated skips. The 30-second smokes recorded 778
fixture frames on SwiftShader, 1,802 Lisbon frames on Metal and 1,789 Bica frames on Metal.
All three recorded zero console or page errors. The hardware measurements cover the Apple M4.
Extended gameplay sessions and the M5 hardware target are open.

### R6 frame pacing and Tagus rendering (`629f3ef`)

- The river, clouds and mist share an original mipmapped texture. Crossed swells, rain chop and
  cloud reflections use a filtered wave normal. Fine waves fade toward the horizon and the sky
  draws behind the opaque pass. A warmer sky bounce and surface-aligned shadows anchor the player
  and active car.
- The terrain builder classifies and sorts the mapped landuse polygons once per tile. The hardware
  stream installs ready meshes and colliders across frame intervals after startup. A 24 m LOD band
  keeps tiles from being rebuilt when adjacent frames put the player on opposite sides of a cutoff.
- Walking and the chase camera interpolate between the fixed physics poses. Balanced and Fast
  lower the 3D framebuffer only after sustained pressure on hardware, then recover resolution
  when frames stabilise. Cinematic stays at its selected resolution.
  The game-canvas captures show the new atmosphere and contact shadows. [Belém at sunset](screenshots/r6-frame-pacing/padrao-sunset.jpg) · [Rain over the Tagus](screenshots/r6-frame-pacing/tagus-rain.jpg) · [Praça do Comércio](screenshots/r6-frame-pacing/praca-contact.jpg)

The matched Tagus viewpoint rendered 66,070 triangles on the M4 with Balanced at 1920 × 1080.
Its 99th-percentile frame interval went from 33.2 ms to 16.8 ms. The final five-second sample
had zero intervals over 25 ms and stayed at full resolution. With SwiftShader at the same
1080 × 675 framebuffer used in the baseline, the same view went from 6.4 to 7.6 fps and from
233.3 to 183.4 ms at the 95th percentile. Software-rendered street scenes are still slow.

Chromium observed Balanced reducing and then restoring its scale after an induced slowdown.
Cinematic rendered both the sunset and rain. The live first-drive check completed Dispatch at
Dawn, escaped a police response and recovered from a staged fall-through, with zero browser
errors. Measurements and scripts for this pass are under `.cache/render-pacing/`.
Lint, formatting, build and 745 unit tests passed, with one unit skip. Playwright passed four
scaffold cases with two gated skips. The 30-second smokes recorded 1,063 fixture frames on
SwiftShader, 1,795 Lisbon frames on Metal and 1,800 Bica frames on Metal. All three reported
zero console or page errors. The hardware measurements cover the Apple M4.
A separate moving 1080p run covered 370 m on the Cais do Sodré waterfront in 27 seconds as
49–53 tiles streamed. It averaged 59.9 fps at full scale, with a 16.8 ms p99, two intervals
over 25 ms and zero recoveries. The first scripted run stalled near Praça do Comércio and
was excluded from the moving sample. The strict production fixture budget passed at 338 ms
ready, 1.34 MB cold transfer and 60 fps. The next GPU benchmark target is a 2020-class laptop.

### R6 street materials and façade detail (`c9f332a`)

- The near building material uses viewer-dependent recessed glazing, timber doors and shutters,
  stone reveals, grouted azulejos and weathered barrel tiles aligned with roof slopes. True
  cornices, sills and short iron balconies come from two shared instanced batches. The modelled
  detail follows the wall layout, has no physics bodies and fades into the surface material with
  distance. Complex footprints that the roof planner cannot resolve retain flat caps.
- Terrain, road ribbons and masonry share an original mipmapped detail texture. Pavement has
  smaller limestone setts with irregular edges, darker joints and lighting relief. The road
  surface finish is independent of lane paint. Praça do Comércio retains the central fine gravel.
- Hardware views show short wind-animated grass in mapped parks, lawns and woodland. Stable
  world-space placement avoids roads, buildings and water. One instance batch follows the camera,
  and the turf shading spans the whole visible landscape. Software rendering uses the surface
  material without the close grass and façade geometry.

Canvas captures. [Bica façades](screenshots/r6-materials/bica-houses.jpg) ·
[Bica rooftops](screenshots/r6-materials/bica-rooftops.jpg) ·
[Calçada close-up](screenshots/r6-materials/limestone-close.jpg) ·
[Belém lawn](screenshots/r6-materials/belem-lawn.jpg)

The same five Balanced views ran in Chromium on Apple M4 Metal at 1920 × 1080 and full render
scale. All samples were between 59.8 and 60.0 fps with a 16.8 ms 99th-percentile frame interval.
The final geometry added 2,696–21,751 submitted triangles and one or two draw calls in these
views. Measurements and scripts are under `.cache/material-fidelity/`.

| View          | Triangles before → after | Draw calls before → after |
| ------------- | -----------------------: | ------------------------: |
| Bica          |        165,819 → 183,379 |                 173 → 175 |
| Portas do Sol |        276,204 → 278,900 |                 169 → 170 |
| Praça paving  |        135,431 → 141,827 |                   74 → 76 |
| Monsanto      |        119,260 → 135,475 |                   80 → 81 |
| Belém lawn    |        120,964 → 142,715 |                   92 → 93 |

A 371 m Cais do Sodré drive averaged 59.7 fps with a 16.8 ms p99 while 49–53 tiles streamed.
It recorded four frame intervals above 25 ms and zero recoveries. Cinematic rendered the Bica
materials in rain at sunset. The live first-drive check completed Dispatch at Dawn for €75,
escaped police and recovered from a staged fall-through. These Chromium runs recorded zero
console or page errors.

Lint, formatting, build and 746 unit tests passed, with one unit skip. Playwright passed four
scaffold tests with two gated skips. The 30-second smokes recorded 997 fixture frames on
SwiftShader, 1,801 Lisbon frames on Metal and 1,800 Bica frames on Metal. All three reported
zero console or page errors. The strict production fixture budget passed twice at 649–766 ms
ready, 1.34 MB cold transfer and 36–39 fps. SwiftShader rendered the real Bica scene in Fast
at 960 × 540 and about 4.4 fps with zero reported errors. The hardware measurements cover the
Apple M4.

Run `npm run dev` and open [LISBOA](http://127.0.0.1:5173/). The
[Bica start](http://127.0.0.1:5173/?world=lisbon&spot=bica) uses the same port.

### R6 walkable decks, trees and software rendering (`abfa0b9`)

- Walking and jumping now use a short downward query against the existing Rapier drive-deck
  collision. The query uses the player's feet elevation so someone on the street below an
  overpass stays on that street. Vehicle exits try the other side if the first exit misses the
  deck. The shoreline watchdog also returns a wading player from shallow mapped water.
- The Monsanto and street trees have tapered trunks joined to the branches, textured bark and
  foliage, gaps between cutout leaf clusters, and separate pine, eucalyptus,
  broadleaf and jacaranda shapes. All tiers keep one instance batch per species in each tile,
  with indexed geometry and lower detail away from the camera.
- Software rendering uses cheaper diffuse façades and a smaller streaming radius. Its 3D
  framebuffer is capped at 518,400 pixels. Balanced and Cinematic continue to smooth edges
  in their post passes. The software renderer in dense streets remains slow.

[Stone pines at Monsanto](screenshots/r6-street-audit/monsanto.jpg) ·
[Street trees in Chiado](screenshots/r6-street-audit/carmo.jpg) ·
[On foot on the 25 de Abril bridge](screenshots/r6-street-audit/bridge-on-foot.jpg)

The same four Balanced views in Chromium on Apple M4 Metal held 59.7–60 fps at 1920 × 1080.
All four had a 16.8 ms 99th-percentile frame interval.

| Fixed view        | Triangles before → after | Draw calls before → after |
| ----------------- | -----------------------: | ------------------------: |
| Bica              |        184,695 → 184,928 |                 185 → 180 |
| Monsanto hillside |        135,475 → 117,693 |                   81 → 81 |
| Monsanto woodland |        131,698 → 113,916 |                   81 → 81 |
| Chiado            |        235,137 → 237,352 |                 147 → 129 |

The 960 × 540 software-rendered samples went from 2.0 to 3.8 fps in Bica and from 7.4 to
13.2 fps in Monsanto. Bica still had a 517 ms 99th-percentile interval. These are short
samples on SwiftShader. The browser bridge check started with the car supported by deck contacts,
then exited, walked about 6 m, jumped and landed at about 61 m with zero recoveries. Before the
fix, exiting at the same point put the player at sea level. The unit regression also checks
street level under two stacked decks and removes one deck during play.

A 343 m waterfront drive averaged 59.8 fps with a 16.8 ms p99 and zero recoveries. The
live playthrough completed Dispatch at Dawn, escaped police, tested wet paving and recovered
from a staged fall-through. The rerun reported zero console or page errors. The first run
lost the existing dev server after the recovery check, so the rerun owned a fresh server on 5173.

Lint, formatting, build and 747 unit tests passed, with one unit skip. Playwright passed four
scaffold cases with two gated skips. The 30-second smokes recorded 979 fixture frames,
1,800 Lisbon frames and 1,800 Bica frames with zero browser errors. The strict production
fixture budget passed twice at 743–883 ms ready and 1.34 MB cold transfer. The software
fixture samples ran at 15 and 26 fps with the same nine draw calls and 828 triangles.

Run `npm run dev` if needed and open [LISBOA](http://127.0.0.1:5173/). The
[Monsanto start](http://127.0.0.1:5173/?world=lisbon&spot=monsanto) uses the same port.
Matched run reports are in `.cache/street-audit/`.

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
([trace](screenshots/r7/c1-praca-loop-trace.json)). Before/after:
[arch](screenshots/r7/c1-arch-before.jpg) → [arch](screenshots/r7/c1-arch-after.jpg),
[west wing from above](screenshots/r7/c1-west-wing-before.jpg) →
[west wing](screenshots/r7/c1-west-wing-after.jpg).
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
- Before/after: [spawn camera at 08:00, 15:00, 23:00](screenshots/r7/c2-spawn-before-after.jpg),
  [from above](screenshots/r7/c2-high-before-after.jpg). Also [15:00 overview](screenshots/r7/c2-high-1500.jpg),
  [terraces](screenshots/r7/c2-terraces.jpg), [parked cars from above](screenshots/r7/c2-parked.jpg)
  and [boats](screenshots/r7/c2-boats.jpg).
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

- [Praça from the spawn camera](screenshots/r7/c3-praca-eye-before-after.jpg) and
  [mid-square](screenshots/r7/c3-praca-mid-before-after.jpg), before → after;
- [the grid from above](screenshots/r7/c3-praca-grid.jpg);
- [Portas do Sol terrace](screenshots/r7/c3-miradouro-before-after.jpg);
- [the seam spike](screenshots/r7/c3-seam-spike-before-after.jpg).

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

- [statue rider](screenshots/r7/c4-statue-rider-before-after.jpg) and
  [side](screenshots/r7/c4-statue-side-before-after.jpg);
- [castle hill from the air](screenshots/r7/c4-castle-before-after.jpg) and
  [from the west](screenshots/r7/c4-castle-west-before-after.jpg);
- [Santa Justa backlit at 18:40](screenshots/r7/c4-santa-justa-backlit-before-after.jpg);
- [the castle](screenshots/r7/c4-castle-night-before-after.jpg) and
  [statue](screenshots/r7/c4-statue-night-before-after.jpg) at 22:00, plus a
  [night grid](screenshots/r7/c4-night-grid.jpg).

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

- [arch block, before → after](screenshots/r7/c5-arch-block-before-after.jpg);
- [east of the arch, before → after](screenshots/r7/c5-east-of-arch-before-after.jpg);
- [arcade front](screenshots/r7/c5-arcade-before-after.jpg) (the after camera is 20 m further
  west);
- at 22:00, [arch](screenshots/r7/c5-night-arch-before-after.jpg) and
  [arcade](screenshots/r7/c5-night-arcade-before-after.jpg), before → after;
- [day](screenshots/r7/c5-day-grid.jpg) and [night](screenshots/r7/c5-night-grid.jpg) grids.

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
- [Traffic, before → after](screenshots/r7/c6-traffic-before-after.jpg). Before, traffic-14 hit
  the player's car. After, it stops 3 m short and holds.
- [Crowd at the Praça](screenshots/r7/c6-crowd.jpg).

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
- [West gallery, before → after](screenshots/r7/c6-gallery-floor-before-after.jpg).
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

- [HUD grid](screenshots/r7/c7-hud-grid.jpg): on foot, Pause, Missions, and driving in Portuguese;
- [radar close-up](screenshots/r7/c7-radar.jpg), with the mission blip, a police blip and the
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
- [Grid](screenshots/r7/c8-first-mission-grid.jpg).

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

![C9 stops by time of day](screenshots/r7/c9-time-of-day-grid.jpg)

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

![Scripted chase: five stars, lying low in Alfama, repainted](screenshots/r7/c10-chase-grid.jpg)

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

![C11 jobs](screenshots/r7/c11-jobs-grid.jpg)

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

![C12 interiors](screenshots/r7/c12-interiors-grid.jpg)

**Limits.** The interiors are rooms to stand in, not to walk around: the figure stands at a set
spot under a fixed camera. Only one safe house and one café exist. Sleeping saves but does not
advance mission timers. The garage shows the car in the bay with the crew implied, not animated.

**Checks.** Lint, format, build, 845 unit tests (one skip) and the three smokes passed.

### R8 verification of the C12 carry

R8 started at R7 `728c2ad` with all twelve tracked and seven untracked C12 files already here.
No archive extraction, other worktree edits or older leftovers were needed. The production build,
lint and formatting passed. Vitest passed 845 tests with one skip. Playwright passed four fixture
checks and skipped the gated map and top-down checks. The [interiors run](screenshots/r8/interiors.json)
verified coffee, a job, refusal while wanted, saving after sleep, cleared HUD stars and a repaint.
The longest measured transition frame was 16.8 ms on this run at Fast in Metal Chromium.

The [title](screenshots/r8/audit-title.jpg) led to [New game](screenshots/r8/audit-spawn.jpg).
The hatchback was at the kerb (−41, −62). The [first drive](screenshots/r8/audit-drive.jpg)
and €75 delivery used key presses plus QA jumps to approach the pickup, car and print shop.
The uninterrupted walk still needs a test. Direct city starts retain the test spawn.
Confirmed the [Rua da Prata signal](screenshots/r8/audit-prata.jpg) blocks the camera at
(−60, −250) facing south. [Baixa](screenshots/r8/audit-baixa.jpg) and a
[rainy pursuit](screenshots/r8/audit-rain-chase.jpg) have nearly black roads.
At [Portas do Sol](screenshots/r8/audit-alfama.jpg) the car lands between a bench and a tree.
[Belém](screenshots/r8/audit-belem.jpg) needs a tower foundation and activity on the lawn.

## R8 C13 performance

Measured in headless Chromium on Apple M4 with ANGLE Metal. The second profile uses Chromium
3× CPU throttling starting at 1440 × 810 in the same 1920 × 1080 viewport. Reducing the
render scale relieves fill pressure. Neither profile measures a 2020 GPU. M5 stays open.

- The automatic preset for a fresh hardware session is Balanced. If scaling down to 80% or
  below still leaves sustained misses, the current tab recommends Fast. Software starts at Fast.
  Manual settings and explicit graphics URLs take precedence. The browser test induces stalls
  to check fallback, menu sync, switching to Cinematic and back, and reload behavior.
- Balanced keeps HDR for the scene and bloom. The graded output going into FXAA uses RGBA8
  without depth. Fast releases post targets. At 1080p the display texture alone saves 7.91 MiB.
- Terrain and road surfaces are culled against their actual bounds. Near façades can hide a
  distant box only when the rays to all eight corners cross one opaque wall. Lamp batches
  retire past 265 m. Daytime traffic beyond 56 m uses a single diffuse mesh per car with
  simple tyres. Full rigs return inside 48 m, at night and when taking the wheel.
- Traffic indexes a 464 m neighbourhood, with room for travel and routing beyond the 280 m
  retirement radius. A distant tile swap no longer rebuilds the entire graph. Scooter and
  tuk-tuk paints are released even if they had no visible mesh. Unloading the Praça releases
  parked instance buffers as well as geometry.

### Reproduce on the dev server

```sh
node tools/play/quality.mjs
node tools/play/laptop.mjs .cache/play/native
LISBOA_CPU=3 node tools/play/laptop.mjs .cache/play/throttle
LISBOA_DRIVE_SPEED=21 node tools/play/coastal-drive.mjs .cache/play/drive --benchmark --closed-road --video
LISBOA_GFX=fast node tools/play/laptop.mjs .cache/play/fast
LISBOA_MINUTES=40 LISBOA_HEAPS=1 node tools/play/laptop.mjs .cache/play/memory
```

The four probes use live traffic and fixed car poses at 15:00. They sample after three seconds
of settling. FPS is the last second of animation callbacks, rounded by frame count. Draws and
triangles are the last 60 frames. Traffic can vary between runs. Full-size captures and raw
measurements are in [the C13 evidence directory](screenshots/r8/c13/).

| Pose   | Balanced draws before → after | Triangles before → after | Native FPS | 3× CPU FPS before → after |
| ------ | ----------------------------: | -----------------------: | ---------: | ------------------------: |
| Praça  |                     175 → 164 |        463,208 → 453,654 |    60 → 60 |                   59 → 59 |
| Baixa  |                     290 → 198 |        396,927 → 372,717 |    60 → 60 |                   60 → 45 |
| Alfama |                     193 → 158 |        309,226 → 290,809 |    60 → 60 |                   60 → 60 |
| Belém  |                       67 → 65 |          97,798 → 97,728 |    60 → 60 |                   60 → 60 |

The worst native interval in the four sampling windows was 16.8 ms before and after.
Estimated 2D textures at the Praça fell from 65.52 to 57.61 MiB. The throttled profile
uses a 0.75 device scale. The first after run dropped to 1296 × 729 in Baixa with a worst
interval of 49.9 ms, then to 1152 × 648 in Alfama. All four before samples kept 1440 × 810.
A second throttled run reached 58/54/55/59 fps, with a 50.1 ms spike in Baixa. There
is still a gap to 60 fps under CPU load. These measurements include WebGL allocation probes
and can be sensitive to machine load. The drive uses a separate plain frame timer.

Fast at native 1080p reached 60/60/60/59 fps. At the Praça it used 33.88 MiB of tracked
textures, 46 GL programs and 162 draws, down from 57.61 MiB, 81 programs and 164 draws
on Balanced. The daytime scene skips bloom, so Fast saves the display and FXAA passes.
The picker test also checks that changing volume cannot save a transient Fast recommendation
as the player's permanent preference.

### Coastal drive

The live-traffic pilot ran into a standing queue and ended in arrest. For the matched runs
I used the QA-only closed road switch to suppress civilian spawning and police dispatch.
The real road graph, pedestrians, transit, streaming, dynamics and world renderer stayed
active. This measures a 6,548 m streaming run at up to 75.5 km/h with 1440 × 900 Balanced
and canvas recording. It cannot certify live pursuit performance.

| Recorded run | Seconds | Frames | p99 ms | Worst ms | Over 50 ms | Recoveries |
| ------------ | ------: | -----: | -----: | -------: | ---------: | ---------: |
| Before       |  324.49 | 19,449 |   16.8 |    133.3 |          3 |          0 |
| After        |  324.62 | 19,474 |   16.8 |     49.9 |          0 |          0 |

All three original stalls were in the first 17 seconds near (-142, 133), (-246, 165) and
(-324, 189). The first optimisation pass still had three misses. Switching DEM detail on
the four tiles of the Praça rebuilt 5,769 walkable cells and reset the crowd each time.
Both detail levels carry the same road and building masks. The grid now survives height
changes and rebuilds when furniture changes. The regression test changes detail under a
live crowd. Across the final 939 samples, three isolated samples had no tyres touching down.
There were no browser errors. See [the 12× canvas replay](screenshots/r8/c13/drive-12x.webm)
and [frame summary](screenshots/r8/c13/after-closed.json) for locations. Real-time files
remain local under `.cache/r8/{before-closed,final-closed}/baixa-belem.webm`.

### Memory

Repeated five-minute circuits revisit each of the four poses with live traffic. The probe forces
a V8 garbage collection before sampling JS heap and backing storage at each stop. A WeakMap
tracks GL objects without retaining them. The estimates count 2D texture and vertex/index
buffer allocation less explicit deletion. They exclude driver copies, back buffers, depth
renderbuffers and cube maps. Direct GPU residency is unavailable.

The [first 30 minutes](screenshots/r8/c13/memory-before.json) failed the retention guard.
At Belém the count climbed 414 → 428 → 442 → 456 → 470 → 484, adding exactly 10,112
buffer bytes per circuit. The shared mesh cleanup released geometry and materials but missed
the instance transforms of Praça benches, lamps and kiosks. Disposing instanced meshes on
unload fixes this path. The unit test counted no disposal events before the change.
Average JS heap rose from 46.16 MiB on lap two to 48.55 MiB on lap six.

The [40-minute repeat](screenshots/r8/c13/memory-furniture.json) held exactly 400 buffers
and 4,774,997 buffer bytes in Belém. Mean JS heap still grew from 46.63 to 49.08 MiB over
laps two through eight and tripped the guard. [V8 categories](screenshots/r8/c13/heap-furniture.json)
include 1,014,304 extra bytes of code. The same snapshots also counted 111 → 270 live
LocalPedestrian objects at the identical Belém pose. A rider on a distant 28E tram kept
its origin crowd and walking graph alive. A ticket now carries identity, heading and station
across eviction and gives up its reference to the source as soon as the crowd leaves range.
The regression test failed before this change. It clears the origin while the tram is away
and checks that the same rider still gets off with the original heading.

The 3× CPU profile also highlighted surface classification and pedestrian snapshots. Each
chunk can now cache up to 64 local lists of roads and areas for tyre and foot probes. The
final weights are evaluated at the exact contact point. A unit grid checks the result at
2,010 points including cell edges and the longer distance to kerbs used inside residential
blocks. Each walker takes a single position snapshot before checking nearby hazards.

The [final 30-minute soak](screenshots/r8/c13/memory.json) passed with zero browser errors
over 106,946 frames. V8 snapshots at minutes 10 and 30 both held **52** LocalPedestrian
instances at Belém. Each visit held the same 400 buffers and 4,774,997 buffer bytes.
The [heap breakdown](screenshots/r8/c13/heap-categories.json) includes a 0.76 MiB increase
in V8 code. The mean JS heap rose 0.81 MiB between laps two and six and showed
no sustained growth over the last three laps. The totals fluctuated within a 0.15 MiB range over those three laps. Live traffic affects memory between circuits. The guard flags monotonic
growth above 5% after warm-up. Absolute driver VRAM remains unknown.

| Circuit ending at | Mean JS heap MiB | Mean backing storage MiB | Estimated GL MiB |
| ----------------- | ---------------: | -----------------------: | ---------------: |
| 5 min             |            41.28 |                    51.99 |            77.80 |
| 10 min            |            45.67 |                    52.56 |            78.57 |
| 15 min            |            46.10 |                    52.28 |            77.78 |
| 20 min            |            46.53 |                    52.48 |            78.05 |
| 25 min            |            46.38 |                    52.50 |            78.06 |
| 30 min            |            46.48 |                    52.15 |            77.90 |

The drive was recorded after the streaming fix, before the final resource cleanup and CPU
changes. The soak and subsequent district samples include the cleanup. Adjust
`LISBOA_MINUTES` to 30 for the last run. Heap snapshots are opt-in local files.

### Final checks

After the CPU changes, [native](screenshots/r8/c13/final-native.json) and
[3× CPU](screenshots/r8/c13/final-throttle.json) both recorded 60 fps and a 16.8 ms worst
sample in each window. Native draws were 164/198/159/65 with 453,891/372,577/292,633/97,728
triangles. Throttled buffers stayed at 1440 × 810. Machine load was lower for these runs,
so the earlier misses above are still relevant. The comparisons are directional.

Lint, format, strict build, 858 unit passes (one skipped), four E2E passes (two gated), the quality test, the five-star
chase and repaint (86 seconds to lose pursuit) and the fixture/Lisbon/Bica smokes passed
(308/351/700 frames, zero browser errors). SwiftShader timed out twice with other tests
running, once on boot and once loading Monsanto. Both passed in isolation without changing
timeouts. See also the play audit under R8 verification of C12.

## Performance baselines

Fixture budget (`npm run perf:budget -- --skip-build`, SwiftShader, before any G11 work): ready
491 ms, 1.32 MB transfer, 47 fps, 9 draws, 828 tris.

Build (early overnight baseline): entry `index` 24.0 kB (10.1 kB gzip); largest JS `three.module` 352 kB,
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
- Trams on single-track sections can overlap a tram running the other way (both directions use
  their own mapped track where OSM has two). Transit retains its slow fallback when a traffic car obstructs a shared track.
- Elevador da Glória is shown in service; OSM marks it out of use since the 3 Sep 2025 accident.
  It is presented as everyday heritage transport only — no mission or destruction involves it.
- A traffic-signal head can sit between the chase camera and the car on Rua da Prata near
  (−60, −250) (seen in the R7 C10 chase); camera collision ignores signal geometry.
- Lisbon smoke frame counts vary 130–260 on SwiftShader depending on machine load; G11 measures
  on the GPU instead.

## Next

G1–G12 and C1–C13 are implemented. Next are C14 codebase health and D1 camera clearance. The physical laptop benchmark remains open.
