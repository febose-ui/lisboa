# LISBOA performance report

Date: 2026-12-23. Host: cloud VM, **4 vCPU / 15.6 GB RAM**, no GPU; headless Chromium 159
via Playwright 1.65.2 with SwiftShader (CPU rasterizer). Real Lisbon data was built locally with
`npm run build:lisbon` under `public/lisbon` (gitignored, not committed; the Overpass cache was
unavailable, so OSM came from the canonical Geofabrik Portugal extract normalised into the same
cache format, DEM from Copernicus S3; 2,116 chunks, `public/lisbon` 380.4 MiB).

All fps figures below are **software-rendering numbers at 1280×720**. They are not comparable to the
M5 2020-laptop-GPU 1080p 60 fps target. During this session host throughput drifted by up to ~15%
between identical runs, so multi-run ranges/medians are reported; compare rows measured on the same
host and scenario.

## Method

```sh
npm run build:lisbon
node tools/perf/budget.mjs --world lisbon --skip-build --seconds 20 --out test-results/perf-lisbon
node tools/perf/budget.mjs --world fixture --skip-build --seconds 20 --out test-results/perf-fixture
node tools/perf/check.mjs --input test-results/perf-lisbon/budget.json
node tools/perf/check.mjs --input test-results/perf-fixture/budget.json
```

`budget.mjs` boots the production preview in headless Chromium and records Resource Timing transfer
bytes and the page-reported ready time (`#game[data-state=ready]`), samples the overlay for 2 s after
boot, then measures rendered frames with `requestAnimationFrame` timestamps over the requested 20 s.

- **`praca-fixed-v1` (default real-city reference)** seats the player in the parked hatchback at
  Praça do Comércio (`__lisboaQA.teleport(-20, -80, 3.438, true)`) and pins an elevated camera at
  `(-25, ground+4, -88)` looking at `(-15, ground+2, -35)`. It sends no driving input, so the camera
  and player do not depend on traffic collisions; traffic and pedestrians stay live. The visible draw
  set stayed at **57 calls** across all runs. `pathM` is `null` for this fixed view.
- **`--drive` (legacy comparison)** presses **E** and holds **W** for 20 s from the Rua Augusta spawn.
  It records `pathM` and `metresPerSecond` so runs can be compared by distance; traffic collisions
  still change the scene and distance, which is why it is no longer the default gate.
- The fixture profile remains the Phase 0 `W + D` circle on a 250 m tile.
- CDP `Performance.getMetrics` (`ScriptDuration`, `TaskDuration`) is sampled over the measured
  segment as a CPU cross-check. Draw calls and triangles are wrapped WebGL command counts from
  `tools/perf/overlay.js`, not GPU work; JS heap is Chromium's coarse `performance.memory`; long
  tasks come from the `longtask` PerformanceObserver and are reset with the route timer.
- After the route, the harness presses **M** and times the first map open to `#game[data-map=ready]`
  (lazy road-graph fetch, worker decode and main-thread unpack) as `map.unpackMs`.

## Recorded baselines (4 vCPU)

`tools/perf/baseline.json` now holds two 4-vCPU profiles recorded on the final LISB-27 build. The
previous 2-vCPU profiles were replaced: on 4 vCPUs they failed the long-task count check while long
task duration was already better.

### Lisbon — `praca-fixed-v1`

| Metric                           | Baseline (main `8b77b29`, 3 runs) | Final LISB-27 (3 runs)            | Baseline profile (median run) |
| -------------------------------- | --------------------------------- | --------------------------------- | ----------------------------- |
| Route average fps                | 15.13 (17.32 / 15.03 / 15.13)     | **16.60** (15.44 / 16.60 / 16.91) | 16.60                         |
| Route minimum sampled fps        | 13.00–15.26                       | 13.33–15.25                       | 13.77                         |
| Baseline fps (2 s post-boot)     | 13.0–15.0                         | 15.0–16.0                         | 16.0                          |
| Draw calls per frame             | 57                                | 57                                | 57                            |
| Triangles per frame              | 141,112–144,028                   | 141,112–142,570                   | 142,570                       |
| JS heap                          | 92.9–103.9 MB                     | 82.4–103.9 MB                     | 82.4 MB                       |
| Long tasks (count / total)       | 294–300 / 17.4–19.8 s             | 293–309 / 17.8–19.9 s             | 306 / 18.6 s                  |
| Cold start to `data-state=ready` | 2,523–2,607 ms                    | 937–2,811 ms                      | 1,129 ms                      |
| Initial transfer                 | 5.29 MB (5,289,664 bytes)         | 5.29 MB (5,290,057 bytes)         | 5.29 MB                       |
| Map unpack (first open)          | 2,130–2,365 ms (median 2,198)     | **1,919–1,993 ms (median 1,968)** | 1,919 ms                      |
| Route frames / duration          | 301–347 / 20.03 s                 | 309–339 / 20.02–20.07 s           | 333 / 20.07 s                 |
| Main-thread script time (CDP)    | 1,228–1,239 ms                    | 1,206–1,222 ms                    | 1,210 ms                      |
| Main-thread task time (CDP)      | 20.13–20.15 s                     | 20.14–20.17 s                     | 20.17 s                       |

The fixed-view fps difference is small and within the observed host drift (base run 1 was faster
than the final median); the repeatable engine win is map unpack (~230 ms / -10.5% median) and a
slightly lower script time. Draws, triangles, long-task total and transfer are unchanged.

### Fixture — `scaffold-circle`

| Metric                           | Baseline main (1 run) | Final LISB-27 (1 run) | Baseline profile |
| -------------------------------- | --------------------- | --------------------- | ---------------- |
| Route average fps (20 s circle)  | 32.15                 | 35.92                 | 35.92            |
| Baseline fps (2 s post-boot)     | 24.0                  | 28.0                  | 28.0             |
| Draw calls per frame             | 104                   | 103                   | 103              |
| Triangles per frame              | 7,692                 | 7,643                 | 7,643            |
| JS heap                          | 11.3 MB               | 11.3 MB               | 11.3 MB          |
| Long tasks (count / total)       | 2 / 120 ms            | 2 / 136 ms            | 2 / 136 ms       |
| Cold start to `data-state=ready` | 621 ms                | 473 ms                | 473 ms           |
| Initial transfer                 | 1.41 MB               | 1.41 MB               | 1.41 MB          |
| Map unpack                       | skipped (no lazy map) | skipped               | skipped          |

The fixture fps rise is host drift: CDP script time is unchanged (534 vs 533 ms).

## Legacy Rua Augusta drive (`--drive`, 20 s)

| Build          | Route avg fps | Min fps | Path   | Speed    | Draws | Triangles | Heap     | Map unpack |
| -------------- | ------------- | ------- | ------ | -------- | ----- | --------- | -------- | ---------- |
| Base `8b77b29` | 9.39          | 7.87    | 95.0 m | 4.75 m/s | 55    | 137,894   | 110.6 MB | 2,621 ms   |
| Final LISB-27  | 10.13         | 8.71    | 95.3 m | 4.76 m/s | 55    | 139,036   | 68.9 MB  | 2,232 ms   |

Both runs hit the wall near the end of the straight street; they are kept for historical comparison
only. Earlier runs with the same harness recorded paths of 57.5–179.7 m and 8.2–13.0 fps, which is
why the default benchmark is now fixed-camera.

## Before/after rows from #16–#20 (historical, original route harness)

These rows were measured before the benchmark stabilisation, on the 2-vCPU LISB-24 host unless noted
(`budget.mjs --world lisbon --skip-build --seconds 20`). Keep them as history; they are not
comparable to the 4-vCPU fixed-view numbers above.

| Change                                              | PR / commit       | Host   | Route avg fps                               | Draws | Triangles    | Heap MB | Long tasks            | Cold start ms | Transfer MB   | Map unpack ms   |
| --------------------------------------------------- | ----------------- | ------ | ------------------------------------------- | ----- | ------------ | ------- | --------------------- | ------------- | ------------- | --------------- |
| Baseline main `df0aa64`                             | harness `89374a6` | 2 vCPU | 6.05                                        | 63    | 185,446      | 141.1   | 171 / 28,431 ms       | 3,312         | 5.70          | 4,920           |
| Perf geometry: LODs, merged arcade, culling         | #17 `98d4c0f`     | 4 vCPU | 12.79 (median; range 10.3–13.0)             | 55    | 138.8–144.6k | 82–111  | ~26 s total           | 1.1–2.9 s     | 5.70          | —               |
| Perf CPU: allocation-free traffic/peds/vehicles     | #18 `a42b340`     | 4 vCPU | 8.23–10.54 (path 57.5–180 m; noise)         | 55    | 139–145k     | 78–133  | 25.7–26.9 s           | 1.1–2.4 s     | 5.70          | —               |
| Perf load: compact/binary assets, range roadworks   | #19 `7b25a8c`     | 4 vCPU | 11.8–12.9                                   | 55    | 139.4–140.2k | 98–104  | 24.9 s total          | 1,011–1,238   | 5.06          | 1,883–2,054     |
| Polish gaps (same app perf as #19 + lighting fixes) | #20 `8b77b29`     | 4 vCPU | 12.7                                        | 55    | 139,036      | 98      | ~26 s                 | 1,249         | 5.48 (report) | 3,715           |
| LISB-27 engine cuts + fixed benchmark               | this PR           | 4 vCPU | **16.60** (fixed Praça; legacy drive 10.13) | 57    | 142,570      | 82–104  | 293–309 / 17.8–19.9 s | 937–2,811     | 5.29          | **1,919–1,993** |

### LISB-27 engine changes measured above

- Streaming: cached chunk centres with squared-radius broad phase, pending-queue reorder on focus
  change, lost-wakeup fix in the drain loop; worker requests drop `navData`, `water`, terrain mesh
  and neighbour payloads for building-free tiles.
- Tile build: row-major terrain indices (no per-vertex string map), preclassified landuse and
  squared-distance helpers in the splat pass, preallocated tile-decode arrays, roadworks decoded
  lattice cached by tile ID across LOD reloads.
- Map open: binary graph decode/unpack skips per-node index and edge-list maps until routing actually
  calls `outgoing`, and parses id text without intermediate arrays; Node decode+unpack 611 → 349 ms.
- Simulation: traffic reuses one post-step vehicle state read instead of 2–5; pedestrian ground
  sampling actually runs every fourth frame for every seed phase, and car collision checks reject
  far cars before trig/OBB work.
- Benchmark: fixed Praça camera (constant 57 draws), `--drive` retained with pathM/mps reporting,
  scenario IDs guard against comparing incompatible baselines, CDP CPU counters, strict 4-vCPU
  baseline refresh.

## Regression check

`tools/perf/check.mjs` compares a budget report against `tools/perf/baseline.json` and exits
non-zero on a regression. Future PRs can run:

```sh
node tools/perf/check.mjs --run --world lisbon --skip-build --seconds 20
node tools/perf/check.mjs --run --world fixture --skip-build --seconds 20
```

Limits (from `tools/perf/regression.mjs`): route average and baseline fps may drop at most 15% and
route average must stay at or above 5 fps; draw calls and triangles may grow at most 10% (+2 calls /
+1,000 triangles); JS heap at most 20% (+10 MB); long tasks at most 50% (+10 tasks / +2 s); cold
start at most 50% (+500 ms); transfer at most 5% (+50 KB) and never above the 6 MB floor; map unpack
at most 50% (+500 ms). Unavailable metrics are reported as SKIP. `--update` rewrites the profile's
baseline metrics and scenario ID after an intentional improvement or deliberate host refresh.
`check.mjs` refuses to compare a report whose `route.name` differs from the recorded `scenario`.

## Open items and caveats

- **Hardware GPU 1080p 60 fps (M5)** remains unmeasured: this host has no GPU and SwiftShader is a
  CPU rasterizer. Software route fps is still far from the 30 fps goal (16.6 fixed Praça; 10.1
  legacy straight drive).
- **Benchmark scenario changed**: `praca-fixed-v1` is a fixed camera over Praça do Comércio, not the
  20 s Rua Augusta drive; absolute fps is not directly comparable with the pre-LISB-27 rows.
- **Host drift**: identical runs varied by up to ~15% fps during the session (even with constant 57
  draws/triangles); compare medians or paired back-to-back runs.
- **Map unpack** is measured on the first **M** open after the route; it includes the lazy fetch,
  worker decode and main-thread graph construction, but not minimap drawing after the ready flag.
- **Transfer** is Resource Timing in a fresh browser context; compare like-for-like preview runs.
- **JS heap** is Chromium's coarse `performance.memory`, not total process memory.
- **Long-task count** is effectively one entry per software-rendered frame over 50 ms; reducing it
  needs frame time under 50 ms (render seam), not JS micro-cuts.

## Unavailable / not run

- Hardware 1080p 60 fps on a 2020 laptop GPU / M5: no hardware GPU on this cloud host.
- In-game `renderer.info` is not used for draw/triangle metrics; the overlay wraps WebGL commands.
- Earlier 2-vCPU baseline values remain in git history and the #16–#20 rows above only.
