# LISBOA browser tools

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
