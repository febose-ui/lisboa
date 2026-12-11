# LISBOA

An original open-world game set in a real-data recreation of Lisbon, Monsanto and Alfragide. The Lisbon preview starts at Praça do Comércio with pedestrians on nearby walkways. Walk with WASD, hold Shift to sprint, press Space to jump and drag to look around. Walk into a low obstacle to vault it. Press Q to punch or X near a wall or bench to take cover. Press E beside a parked vehicle or a traffic vehicle to take the wheel. Drive with WASD, use Space for the service brake and hold Shift for the rear handbrake. Press E again to exit. Press F at a 28E stop to board and Q to switch between the cab and exterior camera. Open **Missions** to choose a story mission, taxi fare or race. Follow the world marker, press C at photo objectives and F beside a collectible azulejo. Use **Retry checkpoint** after a failed mission and **Save** or **Load** to keep progress in this browser. Witnessed offences attract police. Break sight and watch the search area on the wanted minimap until the pursuit clears. Press V to switch between street and city view. Open Settings from the title or pause menu to change language, graphics, sound and camera controls. The City section changes time and weather. Press Esc or controller Start to pause, and M or controller Y for the map. Choose **Enable sound** for street and river ambience. Choose **Radio off** to start the radio. Press R or **Next station** to cycle Rádio Vaga 98.6, Rádio Mirante 91.3 and Linha Noite 104.2. While driving, press H for the horn, L to cycle the headlights (auto, on, off), hold X to look behind and press B to right the car. Press M for the map, click a street to set a waypoint, then press T to travel there with your vehicle. Use **Graphics** to choose Cinematic (ambient occlusion, bloom, grading), Balanced or Fast. Software renderers start on Fast.

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:5173/** for the title screen. All city starts, the fixture and the production
preview share this address. For a production build, stop the dev server and run `npm run build`
followed by `npm run preview`. If port 5173 is occupied, Vite reports the conflict so the address
stays consistent. Keep the server running while you play.

Balanced and Fast can adjust the 3D resolution after sustained frame pressure on a hardware GPU.
They restore detail once frames settle. If Balanced still misses frames at reduced resolution,
a fresh session switches to Fast and remembers that recommendation for the tab. A saved graphics
choice or an explicit `?gfx=balanced`, `?gfx=fast` or `?gfx=cinematic` takes precedence. Cinematic holds the selected resolution and adds ambient
occlusion and higher-quality antialiasing. The menus and HUD render at the browser’s native scale.

## Build the real Lisbon map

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
npm run dev
```

Open `http://127.0.0.1:5173/?world=lisbon` to enter the city directly. Run `npm run smoke -- --lisbon` with the dev server stopped, or point the smoke test at a running local preview via `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173`. Generated files under `public/lisbon` are local data products. The map uses OpenStreetMap roads and footprints and Copernicus GLO-30 elevation. The facades, roof finishes, sky and river shading are original procedural previews. See [geodata sources and terms](tools/osm/README.md).

Open `http://127.0.0.1:5173/?world=lisbon&spot=bica` to start at Largo do Calhariz. Press F beside the funicular to board and F at the next open stop to get off. The simulated ride uses the mapped outdoor track to the lower station portal and samples city terrain for height. `npm run smoke -- --bica` exercises boarding, the ride and arrival at the lower stop. [OpenStreetMap track](https://www.openstreetmap.org/way/1378977865)

Visit the landmarks and forest with `?world=lisbon&spot=arch`, `?world=lisbon&spot=alfama`, `?world=lisbon&spot=belem` or `?world=lisbon&spot=monsanto`. The Rua Augusta model has a walk-through arch. Praça do Comércio uses its mapped paving boundary. Building facades and window lighting are original procedural details over OSM geometry.

Select **City view** at Portas do Sol or Rua Augusta to see the pitched roofs. Supported OSM roof tags set shape, height and orientation where available. Simple buildings with missing roof tags get a procedural profile. Courtyards, seam-clipped buildings and unsupported shapes retain flat caps. [Buildings guide](src/world/buildings/README.md)

The street inventory builder caches the original municipal responses and writes matching 250 m tiles. Use `--offline` to rebuild from the cache. Trees and supported freestanding lamps retain their mapped coordinates. The renderer uses simplified species models, lamp heights and orientations, and limits the number of instances per tile by distance. [Lisbon tree inventory](https://dados.cm-lisboa.pt/en/dataset/arvoredo) · [Lisbon lamp inventory](https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica)

## Real road preview

Open `/?world=lisbon&spot=alfragide` and choose **Map** to see a driving route to Rossio via the A5. The map loads the compressed graph when opened. `/?world=lisbon&spot=a5-bridge` starts near a tested eastbound overpass. Press E to enter the hatchback and W to drive across.

Run the capture command with `--offline --json` to verify the cached snapshot and print its checksum and OSM timestamp. Use `--import path/to/controls.json` to register a saved Overpass response before rebuilding from it. The preview uses mapped dimensions, directional lane tags, traffic-signal locations and supported single-node turn rules. Bridge grades use estimated profiles. Mapped signal heads use authored alternating phases shared with the traffic and pedestrian crossing simulations. Multi-way and conditional turn restrictions and tunnels remain open. [Capture guide](tools/osm/road-fidelity-capture.md) · [Road-fidelity source guide](tools/osm/road-fidelity.md)

Run `node scripts/check-lisbon-roads.mjs` against the running preview to verify routing and a physical A5 crossing. `node scripts/audit-lisbon-road-centre-lines.mjs --normalized path/to/normalized-world.json` checks the generated graph against the raw OSM cache and your matching normalized dataset.

## Project checks

```sh
npm run lint
npm run format:check
npm run build
npm test
npx playwright install chromium
npm run smoke
```

The smoke check starts its own Vite server on port 5173 and runs Chromium headlessly for 30 seconds. Stop any running preview before checks that start their own server. See [SPEC.md](SPEC.md) for milestones, [STATUS.md](STATUS.md) for the current build state, [DECISIONS.md](DECISIONS.md) for shared decisions and [ASSETS.md](ASSETS.md) for source credits.

## Streamed terrain preview

```sh
npm run chunks:build -- --fixture
npm run dev
```

Open `http://127.0.0.1:5173/?world=streamed` to walk or drive over the streamed fixture. The preview draws each loaded tile's terrain, marked roads and grey building masses. Use `npm run smoke -- --streamed` with the dev server stopped to verify streamed mode. To check a running preview, set `LISBOA_SMOKE_ORIGIN=http://127.0.0.1:5173` on the smoke command.

To try a normalized geodata export, replace `--fixture` with `--input path/to/normalized-world.json`. The output under `public/world` is generated locally.

With Vite running, open `http://127.0.0.1:5173/demo/terrain.html` to view the Monsanto and Alfama elevation fixtures and switch terrain LOD.

## QA and performance

Run `npm run test:e2e` for boot, walk and drive checks. Run `npm run perf:budget` for the cold-start and fixture drive report or `npm run perf:topdown -- --self-test` to check the offline comparison pipeline. See [the performance tools guide](tools/perf/README.md) for report locations and real-world inputs.
