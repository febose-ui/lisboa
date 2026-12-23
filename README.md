# LISBOA

An original open-world game set in a real-data recreation of Lisbon, Monsanto and Alfragide. With local city data installed, the game opens on Rua Augusta looking towards the arch. Use `/?world=lisbon&spot=plaza` for Praça do Comércio or `/?world=fixture` for the training ground. Without a local build the root URL falls back to the training ground. Walk with WASD or the arrow keys, hold Shift to run, press Space to jump and drag the view to look around. Press E beside the hatchback to enter; press E beside any slow car, bus or motorbike to take it. Drive with WASD, brake with Space and press E again to exit. Open **Missions** to choose a mission, start it, save or load progress in this browser, or abandon it. The gold flag on the minimap points to the objective, and C takes a photograph when the HUD offers it. A turquoise car marks your parked hatchback when you move away. Press V or **City view** to switch between street and city view. Open **Settings** for Time of day, Weather, Graphics and Hide HUD (F2). Choose **Enable sound** for street and river ambience; choose **Radio off** to turn on Rádio Vaga 98.6, then **Next station** to cycle to Rádio Fanal 104.2 and Rádio Tasca 91.3. In Alfama at night the ambience adds fado. Sound includes original procedural cues for missions, doors, lifts, UI, photos, reloads, surface footsteps and a ride hum, and pauses with the game. While driving, press H for the horn, L to cycle the headlights (auto, on, off), hold X to look behind and press B to right the car. Press M or click the minimap to open the road map, pick a destination or click a street, then press T to travel with your car; zoom with + and − and recentre with 0. Press P for the phone (GPS, messages, about) and Esc to pause (Resume, Map, Settings, Controls, Credits, How to play, Reset save); Settings include language (pt-PT/EN), minimap orientation, map style, speed units and map toggles; saved time of day and weather are restored on reload, and the road map follows the saved language and map style. On first run an onboarding card explains the controls; dismiss it with **Got it** or any input, and reopen it from **How to play**. On a phone or tablet, walk or steer with the stick on the left, drag the scene to look and tap the action hints on the right. Use **Graphics** to choose Cinematic (ambient occlusion, bloom, grading), Balanced or Fast. Software renderers start on Fast. On foot, press Q to draw or stow a weapon, left-click to fire, right-click to aim, R to reload and 1/2 to switch between the Brisa P-9 sidearm and the Nortada C-4 carbine; firing in public raises wanted heat and alerts pedestrians. Hold Tab to open the character wheel (←/→ or A/D to highlight, 1–3 to pick, release to switch; a quick tap cycles to the next character), and press F at Jerónimos, the São Jorge keep or the Santa Justa lift to enter or ride, or at a transit stop or quay to board a tram, funicular or ferry. Press F9 or the HUD **Photo mode** button to freeze the game and frame a shot: drag to orbit, wheel or pinch to zoom, WASD or arrows to move, Q/E down and up, Shift for speed, Z/X or [ ] for FOV, Home to reset, filters (none, vivid, sepia, noir), time-of-day and weather presets, and **Capture** saves a clean PNG; F9 or Esc exits and restores the game. Press J to open the Missions panel; while a HUD control has keyboard focus, Tab cycles the HUD controls, and dialogs trap Tab and restore focus on close; the character wheel also traps focus and restores it on close, and held touch stick/hint inputs survive pause menus and dialogs.

```sh
npm ci
npm run dev
```

## Build the real Lisbon map

```sh
npm ci
npm run build:lisbon
npm run dev
```

`npm run build:lisbon` (`node scripts/build-lisbon-world.mjs`) builds the whole real Lisbon world from a clean checkout: it fetches OpenStreetMap over Overpass and the Copernicus GLO-30 DEM into `.cache/`, normalizes the world, captures the road-fidelity controls and sidecar, builds the 250 m chunks into `public/lisbon`, then runs the terrain, roadworks, cut-building, cut-street, tile-margin, transit, plaza, street-inventory, road-map compression and map-water passes in the required order. It prints a progress line per step, stops with a non-zero exit code on the first failure, and prints the elapsed time and output sizes at the end. Cached Overpass and DEM downloads are reused on later runs; delete `.cache/` or pass `--refresh` to `tools/osm/cli.mjs world` to fetch fresh data. Public Overpass hosts require a descriptive `User-Agent` and can return 502/504 at capacity, so the fetch tries several endpoints with retry and fallback.

The equivalent manual steps, in order:

```sh
node tools/osm/cli.mjs world --out .cache/lisbon/normalized-world.json
# Optional: mapped controls, widths and turn rules (needs reachable capture mirrors;
# without it the build has 0 mapped signals and 0 turn rules)
node tools/osm/road-fidelity-capture-cli.mjs
node tools/osm/road-fidelity-cli.mjs \
  --osm-cache .cache/osm \
  --input .cache/osm/supplemental/controls.json \
  --out .cache/lisbon/road-fidelity.json
node tools/chunks/run.mjs --input .cache/lisbon/normalized-world.json --bridge-clearance 0 --output public/lisbon
node scripts/compress-lisbon-map.mjs \
  public/lisbon/road-graph.json \
  .cache/lisbon/normalized-world.json \
  .cache/lisbon/road-fidelity.json   # writes road-metadata.json, needed by roadworks and cut-streets; omit the last argument without a fidelity snapshot
node scripts/build-lisbon-bare-earth.mjs   # GLO-30 surface → bare-earth estimate; --restore undoes it
node scripts/build-lisbon-roadworks.mjs    # grades ground to roads; writes roadworks.bin for cut-streets
node scripts/build-lisbon-cut-buildings.mjs   # whole outlines of buildings cut by tile lines
node scripts/build-lisbon-cut-streets.mjs   # street pieces for junctions on tile lines; needs roadworks.bin
node scripts/build-lisbon-tile-margins.mjs   # what stands just outside each tile, for the ground colour
node scripts/build-lisbon-transit.mjs
node scripts/build-lisbon-plaza.mjs
node scripts/build-lisbon-street-inventory.mjs
node tools/chunks/map-water.mjs   # refresh the river drawn on the road map (writes src/assets/map-water.json)
npm run dev
```

Open `http://localhost:5173/?world=lisbon`. Run `npm run smoke -- --lisbon` to start a separate test server, or point the smoke test at a running local preview via `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173`. Generated files under `public/lisbon` and `.cache/` are local data products and are not committed. The OSM fetch caches each layer under `.cache/osm` and sends a User-Agent header; rerun with `--refresh` to update, and point `tools/osm/fetch.ts` at a working Overpass instance if the default mirrors are unavailable. When public Overpass hosts are down, the OSM layers can be extracted from the Geofabrik Portugal PBF into the same `.cache/osm` Overpass-JSON cache format and the pipeline rerun from cache. The pipeline writes a compact manifest, a binary-packed `road-graph.json.gz` (plain `road-graph.json` is kept for the map tests), range-coded `roadworks.bin` and gzip/binary cut-building, cut-street, tile-margin and street-inventory supplements with plain-JSON fallbacks. The final step rewrites tracked `src/assets/map-water.json`; restore the committed file if a fresh OSM snapshot changes it. The map uses OpenStreetMap roads and footprints and Copernicus GLO-30 elevation. The facades, roof finishes, sky and river shading are original procedural previews. See [geodata sources and terms](tools/osm/README.md).

Open `http://localhost:5173/?world=lisbon&spot=bica` to start at Largo do Calhariz. Press F beside the funicular to board and F at the next open stop to get off. The simulated ride uses the mapped outdoor track to the lower stop at Rua de São Paulo and samples city terrain for height. `npm run smoke -- --bica` exercises boarding, the ride and arrival at the lower stop. [OpenStreetMap track](https://www.openstreetmap.org/way/1378977865)

Trams, funiculars and ferries use the same boarding path: press F at a stop or quay to board the next car or boat (the HUD shows `F board <line> to <stop> · WASD walk`) and F again to step off when the doors are open at a stop. The 28E follows the two mapped route relations with all 69 mapped stops in running order; the Glória and Lavra funiculars and the Cacilhas, Barreiro and Trafaria ferries use their mapped tracks, bearings and landings. The Elevador do Lavra (52E) climbs 176.4 m from Largo da Anunciada to Rua Câmara Pestana with two cars (`src/assets/models/lavra.glb`); `tests/e2e/lavra.spec.ts` boards, rides and alights it in both directions. Open-water stops (Barreiro, Trafaria) cannot be boarded or alighted; the ferry rides back to the Lisbon quay. Regenerate `src/transit/lisbon/lines.json` from the OSM cache with `node tools/osm/build-lisbon-lines.mjs`.

Visit the landmarks and forest with `?world=lisbon&spot=arch`, `?world=lisbon&spot=alfama`, `?world=lisbon&spot=belem` or `?world=lisbon&spot=monsanto`. The Rua Augusta model has a walk-through arch. Praça do Comércio uses its mapped paving boundary. In software and fallback modes the D. José I equestrian statue and seven column and pedestal monuments are original procedural models with colliders; the castle and Jerónimos wait for all their occupied tiles and the museum ships for their basin tiles. Building facades and window lighting are original procedural details over OSM geometry.

Select **City view** at Portas do Sol or Rua Augusta to see the pitched roofs. Supported OSM roof tags set shape, height and orientation where available. Buildings with missing roof tags get a procedural profile: gables or hips on rectangles, hipped roofs on courtyard blocks and other irregular plans. Large halls, tall irregular blocks and domes stay flat. [Buildings guide](src/world/buildings/README.md)

The street inventory builder caches the original municipal responses and writes matching 250 m tiles. Use `--offline` to rebuild from the cache. Trees and supported freestanding lamps retain their mapped coordinates. The renderer uses simplified species models, lamp heights and orientations, and limits the number of instances per tile by distance. [Lisbon tree inventory](https://dados.cm-lisboa.pt/en/dataset/arvoredo) · [Lisbon lamp inventory](https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica)

## Real road preview

Open `/?world=lisbon&spot=alfragide` and choose **Map** to see a driving route to Rossio via the A5. The map loads the compressed graph when opened. `/?world=lisbon&spot=a5-bridge` starts near a tested eastbound overpass. Press E to enter the hatchback and W to drive across.

Run the capture command with `--offline --json` to verify the cached snapshot and print its checksum and OSM timestamp. Use `--import path/to/controls.json` to register a saved Overpass response before rebuilding from it. The preview uses mapped dimensions, directional lane tags, traffic-signal locations and supported single-node turn rules from the road-fidelity snapshot; without that snapshot the build has 0 mapped signals and 0 turn rules. Bridge grades use estimated profiles. Signals run estimated phases that traffic obeys. Multi-way and conditional turn restrictions, and tunnels remain open. [Capture guide](tools/osm/road-fidelity-capture.md) · [Road-fidelity source guide](tools/osm/road-fidelity.md)

Run `node scripts/check-lisbon-roads.mjs` against the running preview to verify routing and a physical A5 crossing. `node scripts/audit-lisbon-road-centre-lines.mjs --normalized path/to/normalized-world.json` checks the generated graph against the raw OSM cache and your matching normalized dataset.

## Project checks

```sh
npm run lint
npm run format:check
npm run build
npm test
npx playwright install chromium
npm run smoke
npm run test:e2e
```

The smoke check starts an isolated Vite server on an available port and runs Chromium headlessly for 30 seconds. On macOS it requests Metal. Add `-- --software` to use the software renderer. `npm run smoke -- --lisbon` and `npm run smoke -- --bica` exercise the real city once `public/lisbon` is built. See [SPEC.md](SPEC.md) for milestones, [STATUS.md](STATUS.md) for the current build state, [DECISIONS.md](DECISIONS.md) for shared decisions and [ASSETS.md](ASSETS.md) for source credits.

## Streamed terrain preview

```sh
npm run chunks:build -- --fixture
npm run dev
```

Open `http://localhost:5173/?world=streamed` to walk or drive over the streamed fixture. The preview draws each loaded tile's terrain, marked roads and grey building masses. Use `npm run smoke -- --streamed` with the dev server stopped to verify streamed mode. To check a running preview, set `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173` on the smoke command.

To try a normalized geodata export, replace `--fixture` with `--input path/to/normalized-world.json`. The output under `public/world` is generated locally.

With Vite running, open `http://localhost:5173/demo/terrain.html` to view the Monsanto and Alfama elevation fixtures and switch terrain LOD.

## QA and performance

Run `npm run test:e2e` for the browser specs (boot, walk, drive, look, leash, play, map, top-down capture, HUD, Lisbon, chase, UI, weapons, interiors, characters, missions, settings, Lisbon flows, Lavra, audio, photo mode, UX/accessibility, soak and UI leftovers and the fixture/city checks; the city specs skip until `public/lisbon` exists; the suite has 53 tests in 24 spec files; the 5-minute mixed-play soak checks frames advancing, finite state and flat heap). Run `npm run perf:budget` for the cold-start and fixture drive report, or `npm run perf:budget -- --world lisbon` for the real city. `node tools/perf/check.mjs --run --world lisbon --skip-build` compares a fresh budget run against the recorded `praca-fixed-v1` baseline in `tools/perf/baseline.json` and exits non-zero on a regression (scenario IDs are enforced; `--drive` selects the legacy Rua Augusta route). `npm run perf:topdown -- --self-test` checks the offline comparison pipeline; `node tools/perf/osm-reference.mjs` renders a local OSM reference PNG from the normalized world and `npm run perf:topdown -- --world lisbon --reference <png> --bounds <minX,minZ,maxX,maxZ> --require-capture` compares the game's top-down capture against it. Headless Chromium uses SwiftShader (CPU), so fps numbers from these runs are software-rendering numbers. The default real-city benchmark is the fixed-camera `praca-fixed-v1` view (57 draws); `tools/perf/baseline.json` records the 4-vCPU SwiftShader baseline (35.17 fps median with the software render path, 6.11 MB transfer including `lavra.glb`, map unpack 1,777–2,322 ms) and the fixture baseline (56.41 fps). The legacy `--drive` Rua Augusta route measured 33.68 fps median in software Fast mode (adaptive 0.38–0.5 pixel ratio, Lambert/Basic materials, vertex-baked lighting), up from a host-local 9.727 fps baseline. On a MacBook Air M4 with Metal at native 1080p/720p (DPR 1, Cinematic), nine named spots held 60 fps day and night; Retina 1.5× (2880×1620) measured 36–47 fps, and the M5/2020 laptop GPU target is still unverified. Hardware GPUs keep the Cinematic/Balanced pipeline. See [the performance tools guide](tools/perf/README.md) for report locations and real-world inputs, [the perf report](docs/qa/perf-report.md) for the baseline and before/after table, and [the QA report](docs/qa/perfect-app-report.md) for the latest measurements.

### Cars and police

Press **E** beside any car, bus or motorbike going under 14 km/h to take it. Stand in front of one to make it stop. Taking an occupied vehicle, ramming others, hitting a pedestrian or firing a weapon in public earns wanted stars and brings patrol cars and, once a patrol stops nearby, officers on foot; police cars and officers show on the minimap. Stay out of their sight to lose them. Stopping beside a patrol car or being caught by an officer means arrest and a fine. Fast travel is off while you are wanted.

### Weapons, characters and interiors

Press **Q** to draw or stow a weapon, left-click to fire, right-click to aim, **R** to reload and **1**/**2** to switch between the Brisa P-9 sidearm and the Nortada C-4 carbine. Touch devices get a weapon dock. Hold **Tab** for the character wheel to switch between Rui, Amélia and Inês; each keeps their own position and vehicle, and switching is blocked while wanted, in transit, travelling or inside an interior. Press **F** at Jerónimos Monastery, the São Jorge castle keep or the Santa Justa lift to enter the nave and cloister, the keep room or ride the lift to the upper walkway.

### Leash ball

On foot, press **G** to bring out the ball or stow it. Face the direction you want to send it and press **K** to kick. The meter fills as the cord extends and turns orange near its four-metre limit. Pressing **K** while the ball is returning reels it within reach before the next kick. The ball rebounds and follows you. Press **R** to reel it back early. Entering the car, boarding Bica or travelling to a waypoint stows the ball.
