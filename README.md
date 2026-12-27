# LISBOA

An original driving and on-foot adventure set in Lisbon. Start in Praça do Comércio,
take Inês’s envelope to Chiado and unlock the next delivery. The A2 now continues
from the 25 de Abril bridge onto the Almada approach with the extended world pack.

## Quick start

Use Node 24 and the pinned dependencies. The generated city is not in Git. For a fresh
checkout, copy the existing `public/lisbon` and `public/world` packs or follow the
[world build](#build-the-real-lisbon-map) below first. Older packs can add the south bank
with `npm run world:almada && npm run world:roadworks` while online.

```sh
npm ci
npm run build:lisbon  # first checkout without generated packs
export LISBOA_PORT=5291
npm run dev
```

Open [LISBOA](http://127.0.0.1:5291/) and press **Enter** for New game. Choose the recommended
quality on first launch or use Settings to select Low, Medium, High or Ultra. For offline
play, build once with the generated packs in place. Stop the development server before
using the production preview. Both use the same fixed loopback address.

```sh
npm run build
npm run preview
```

The static files are in `dist/`. Serve them over HTTP for workers, modules and WebAssembly.
Save data and settings stay in this browser profile and origin.

## Playing

- **WASD** moves or drives. Drag to look. **Shift** sprints or applies the handbrake.
  **Space** jumps or brakes. **E** enters or exits a nearby vehicle. **B** rights it.
- **F** opens a door, boards transit or collects an azulejo. **C** takes a job photo.
  **O** opens cinematic photo mode: fly with WASD/E/Q, drag to look, adjust time, weather,
  focus, depth of field and lens. Choose a lighting preset or filter, hide the interface
  with **H**, save a PNG with **C** and exit with **O** or **Esc**. The time and weather
  return to their previous settings.
  Board from the quay at Cais do Sodré or Cacilhas to cross the Tagus. The ferries from
  Terreiro do Paço and Belém make scenic round trips with no intermediate landing.
  On foot **Q** punches and **X** takes cover. On a tram or ferry **Q** toggles the cab or bow view.
  Use **F** at the Lavra, Glória and Bica stops, on the 28E, by Santa Justa's lift
  and at the Jerónimos and São Jorge entrances. Return to a room's door to leave.
- Tap **Tab** to cycle Rui, Amélia and Inês, or hold it and choose with the arrows.
  **1** and **2** draw the pistol and carbine. Right mouse aims, left fires, **R**
  reloads and **Q** puts the weapon away. With free hands **G** brings out a practice
  ball, **Q** kicks it and **X** recalls it. Press **G** again to put it away.
- On a standard controller, use the left stick to walk and right stick to look.
  On foot, D-pad left/right select weapons. When armed, **LT** aims, **RT** fires,
  **X** reloads and **LB** holsters. Dedicated bindings in Controls take priority.
- On touch screens, move with the left stick and drag the street to look around.
  Tap the noticeboard prompt to open it. **•••** opens the phone, camera and other tools.
- **Esc** opens missions, saves, sound, controls and accessibility. **J** opens a nearby job
  marker. Returning to a completed chapter lets you replay without earning its reward twice.
- **P** opens the phone for contacts, location pins, jobs, car registration, paint and delivery.
  Visit a shop and use the numbered actions. The mechanic sells and tunes cars.
- **M** opens the map. Click a street and use **T** to travel. **V** switches to the city view.
  GPS covers the Lisbon graph and the A2 corridor in the Almada extension.
- Enable sound and radio in the menu. With the weapon stowed **R** cycles seven original stations, **H** honks and **L** cycles
  the headlights. Weather and daylight change automatically. Manual presets last this session.

Balanced and Fast can adjust the 3D resolution after sustained frame pressure on a hardware GPU.
They restore detail once frames settle. If Balanced still misses frames at reduced resolution,
a fresh session switches to Fast and remembers that recommendation for the tab. A saved graphics
choice or an explicit `?gfx=balanced`, `?gfx=fast` or `?gfx=cinematic` takes precedence. Cinematic holds the selected resolution and adds ambient
occlusion and higher-quality antialiasing. The menus and HUD render at the browser’s native scale.

## Build the real Lisbon map

After `npm ci`, run `npm run build:lisbon` with the dev server stopped. This builds
both the real city and the streamed fixture. The first run needs internet access.
If a download fails, rerun the command: it reuses cached responses in `.cache/`
and regenerates the outputs. It refreshes the original elevation backup after
building the base chunks, then grades the streets **after** extending to Almada.

For individual steps on a clean checkout:

```sh
node tools/osm/cli.mjs world --out .cache/lisbon/normalized-world.json
node tools/osm/road-fidelity-capture-cli.mjs
node tools/osm/road-fidelity-cli.mjs \
  --osm-cache .cache/osm \
  --input .cache/osm/supplemental/controls.json \
  --out .cache/lisbon/road-fidelity.json
node tools/chunks/run.mjs --input .cache/lisbon/normalized-world.json --bridge-clearance 0 --output public/lisbon
node scripts/build-lisbon-bare-earth.mjs   # GLO-30 surface → bare-earth estimate; --restore undoes it
node scripts/build-lisbon-transit.mjs
node scripts/build-lisbon-plaza.mjs
node scripts/build-lisbon-street-inventory.mjs
node scripts/compress-lisbon-map.mjs \
  public/lisbon/road-graph.json \
  .cache/lisbon/normalized-world.json \
  .cache/lisbon/road-fidelity.json
npm run world:almada
npm run world:roadworks   # roadworks.bin for tools, roadworks/ for the game
npm run chunks:build -- --fixture
npm run dev
```

Open `http://127.0.0.1:5291/?world=lisbon` to enter the city directly. Run `npm run smoke -- --lisbon` with the dev server stopped, or point the smoke test at a running local preview via `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5291`. Generated files under `public/lisbon` are local data products. The map uses OpenStreetMap roads and footprints and Copernicus GLO-30 elevation. The facades, roof finishes, sky and river shading are original procedural previews. See [geodata sources and terms](tools/osm/README.md).

Open `http://127.0.0.1:5291/?world=lisbon&spot=bica` to start at Largo do Calhariz. Press F beside the funicular to board and F at the next open stop to get off. The simulated ride uses the mapped outdoor track to the lower station portal and samples city terrain for height. `npm run smoke -- --bica` exercises boarding, the ride and arrival at the lower stop. [OpenStreetMap track](https://www.openstreetmap.org/way/1378977865)

Visit the landmarks and forest with `?world=lisbon&spot=arch`, `?world=lisbon&spot=alfama`, `?world=lisbon&spot=belem` or `?world=lisbon&spot=monsanto`. The Rua Augusta model has a walk-through arch. Praça do Comércio uses its mapped paving boundary. Building facades and window lighting are original procedural details over OSM geometry.

Select **City view** at Portas do Sol or Rua Augusta to see the pitched roofs. Supported OSM roof tags set shape, height and orientation where available. Simple buildings with missing roof tags get a procedural profile. Courtyards, seam-clipped buildings and unsupported shapes retain flat caps. [Buildings guide](src/world/buildings/README.md)

The street inventory builder caches the original municipal responses and writes matching 250 m tiles. Use `--offline` to rebuild from the cache. Trees and supported freestanding lamps retain their mapped coordinates. The renderer uses simplified species models, lamp heights and orientations, and limits the number of instances per tile by distance. [Lisbon tree inventory](https://dados.cm-lisboa.pt/en/dataset/arvoredo) · [Lisbon lamp inventory](https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica)

## Real road preview

Open `/?world=lisbon&spot=alfragide` and choose **Map** to see a driving route to Rossio via the A5. The map loads the compressed graph when opened. `/?world=lisbon&spot=a5-bridge` starts near a tested eastbound overpass. Press E to enter the hatchback and W to drive across.

Run the capture command with `--offline --json` to verify the cached snapshot and print its checksum and OSM timestamp. Use `--import path/to/controls.json` to register a saved Overpass response before rebuilding from it. The preview uses mapped dimensions, directional lane tags, traffic-signal locations and supported single-node turn rules. Bridge grades use estimated profiles. Mapped signal heads use authored alternating phases shared with the traffic and pedestrian crossing simulations. Multi-way and conditional turn restrictions and tunnels remain open. [Capture guide](tools/osm/road-fidelity-capture.md) · [Road-fidelity source guide](tools/osm/road-fidelity.md)

Run `node scripts/check-lisbon-roads.mjs` against the running preview to verify routing and a physical A5 crossing. `node scripts/audit-lisbon-road-centre-lines.mjs --normalized path/to/normalized-world.json` checks the generated graph against the raw OSM cache and your matching normalized dataset.

## Blender models

Cars, the player's head and hands, café tables and the Praça pavilions are authored in
Blender and committed as mesh data. `node tools/blender/build.mjs --preview` rebuilds them.
See [tools/blender/README.md](tools/blender/README.md).

## Project checks

Local checks on this branch use `LISBOA_PORT=5291`. Export it in each new shell.
Stop any running preview before the browser tests, smokes or audio check: each
starts its own server. Generate the city and road grading before testing Lisbon.

```sh
npm run lint
npm run format:check
npm run build
npm test
npx playwright install chromium
npm run smoke
npm run smoke -- --lisbon
npm run smoke -- --bica
npm run test:e2e
node scripts/verify-audio.mjs .cache/audio.json
```

The smoke check starts its own Vite server on port 5291 and runs Chromium headlessly for 30 seconds. Stop any running preview before checks that start their own server. See [SPEC.md](SPEC.md) for milestones, [STATUS.md](STATUS.md) for the current build state, [DECISIONS.md](DECISIONS.md) for shared decisions and [ASSETS.md](ASSETS.md) for source credits.

## Streamed terrain preview

```sh
npm run chunks:build -- --fixture
npm run dev
```

Open `http://127.0.0.1:5291/?world=streamed` to walk or drive over the streamed fixture. The preview draws each loaded tile's terrain, marked roads and grey building masses. Use `npm run smoke -- --streamed` with the dev server stopped to verify streamed mode. To check a running preview, set `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5291` on the smoke command.

To try a normalized geodata export, replace `--fixture` with `--input path/to/normalized-world.json`. The output under `public/world` is generated locally.

With Vite running, open `http://127.0.0.1:5291/demo/terrain.html` to view the Monsanto and Alfama elevation fixtures and switch terrain LOD.

## QA and performance

Install Chromium with `npx playwright install chromium`. From a checkout with the two
generated world packs, run `npm run playthrough`. It reuses the shared local server or
starts and closes Vite itself. Each stage gets a fresh browser. The report, logs and images
are in `test-results/playthrough/`. The starter uses real controls and map travel. Later
checks use QA staging, a scheduled ferry advance, a closed-road autopilot drive and a
ten-minute real-time city tour. Any failed stage sets a failing exit status.

`npm run capture -- test-results/lisboa.webm` records a 60-second pass over the Praça
from the game canvas, with no desktop or page overlay. With the preview port free it uses
the latest production build. FFmpeg, when installed, adds seeking and attribution
metadata without re-encoding. The fallback is Chromium’s live WebM stream.

`node tools/play/offline.mjs` checks the production preview with external network
requests blocked. Run it with the port free after `npm run build` or against an existing
production preview. `npm run perf:budget -- --strict --skip-build --gpu` runs the fixture
budget on a free port. The result is a smoke measurement, separate from city benchmarks.

Run `npm run test:e2e` for boot, walk and drive checks. Run `npm run perf:budget` for the cold-start and fixture drive report or `npm run perf:topdown -- --self-test` to check the offline comparison pipeline. See [the performance tools guide](tools/perf/README.md) for report locations and real-world inputs.
