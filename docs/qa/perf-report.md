# LISBOA performance report

Date: 2026-12-23. Base: `main` at `df0aa64` (app source unchanged; the benchmark harness changes
land in the perf-bench PR). Host: cloud VM, **2 vCPU / 7.8 GB RAM**, no GPU; headless Chromium 159
via Playwright 1.65.2 with SwiftShader (CPU rasterizer). Real Lisbon data was built locally with
`npm run build:lisbon` under `public/lisbon` (gitignored, not committed).

All fps figures below are **software-rendering numbers at 1280×720**. They are not comparable to the
M5 2020-laptop-GPU 1080p 60 fps target, and the 2-vCPU host is slower than the 4-vCPU host used for
the earlier 9.63 fps baseline (see [Host note](#host-note)). Use the before/after rows on the same
host for optimisation signal.

## Method

```sh
npm run build:lisbon
node tools/perf/budget.mjs --world lisbon --skip-build --seconds 20 --out test-results/perf-lisbon --label baseline
node tools/perf/budget.mjs --world fixture --skip-build --seconds 20 --out test-results/perf-fixture --label baseline
node tools/perf/check.mjs --input test-results/perf-lisbon/budget.json
node tools/perf/check.mjs --input test-results/perf-fixture/budget.json
```

`budget.mjs` boots the production preview in headless Chromium at 1280×720, records Resource Timing
transfer bytes and the page-reported ready time (`#game[data-state=ready]`), samples the overlay for
2 s after boot, then presses **E** to enter the hatchback and holds **W** for 20 s while sampling
once per second. After the route it presses **M** and times the first map open to
`#game[data-map=ready]` (lazy road-graph fetch, worker parse and main-thread unpack). Draw calls and
triangles are wrapped WebGL command counts from `tools/perf/overlay.js`, not `renderer.info` and not
GPU work. JS heap is Chromium's coarse `performance.memory` value. Long tasks come from the
`longtask` PerformanceObserver.

The real-Lisbon route is the spawn at Rua Augusta driving straight down the street for 20 s; it is
not the full M1 Alfragide → A5 → Monsanto → Baixa route. The fixture route is the Phase 0 `W + D`
circle on the 250 m tile.

## Baseline on main `df0aa64` — real Lisbon

Report: `test-results/perf-lisbon/budget.json` (gitignored). Harness commit `89374a6`; app source
identical to `main` `df0aa64`.

| Metric                             | Baseline                                    |
| ---------------------------------- | ------------------------------------------- |
| Route average fps (20 s drive)     | 6.05                                        |
| Baseline fps (2 s post-boot)       | 5.0                                         |
| Route minimum sampled fps          | 4                                           |
| Draw calls per frame               | 63                                          |
| Triangles per frame                | 185,446                                     |
| JS heap                            | 141.1 MB                                    |
| Long tasks (count / total)         | 171 / 28,431 ms                             |
| Cold start to `data-state=ready`   | 3,312 ms                                    |
| Initial transfer (Resource Timing) | 5.70 MB (5,978,507 bytes; decoded 13.45 MB) |
| Map unpack (first open)            | 4,920 ms (road graph 254,854 nodes)         |
| Route frames / path                | 154 frames / 93.0 m in 25 s                 |
| Renderer                           | SwiftShader (CPU)                           |

### Host note

The optimisation goal `lisboa-optimised` is defined on a 4-vCPU cloud SwiftShader host, where the
earlier LISB-17 baseline was **9.63 fps route average** (10.0 baseline fps, 83 draw calls, 211,807
triangles, 133 MB heap, 211 long tasks / 27 s, 5.69 MB transfer). This thread ran on the 2-vCPU
medium machine allocated to LISB-24 (a `workspace_replace` to large was refused because the
organisation memory budget was full). SwiftShader is CPU-bound, so absolute fps here is lower than
the 4-vCPU baseline; draw calls, triangles, heap, transfer and map unpack are comparable, and fps
before/after rows on this host are directly comparable to each other. Re-run `budget.mjs` and
`check.mjs --update` on a 4-vCPU host if the leaderboard needs that host's absolute baseline.

## Fixture world baseline

Report: `test-results/perf-fixture/budget.json`. Production preview, 1280×720, SwiftShader.

| Metric                           | Fixture                                      |
| -------------------------------- | -------------------------------------------- |
| Route average fps (20 s circle)  | 27.42                                        |
| Baseline fps (2 s post-boot)     | 20.0                                         |
| Route minimum sampled fps        | 24                                           |
| Draw calls per frame             | 47                                           |
| Triangles per frame              | 3,597                                        |
| JS heap                          | 12.1 MB                                      |
| Long tasks (count / total)       | 9 / 520 ms                                   |
| Cold start to `data-state=ready` | 449 ms                                       |
| Initial transfer                 | 1.41 MB (1,478,223 bytes; decoded 4.25 MB)   |
| Map unpack                       | skipped (fixture has no lazy road-graph map) |
| Route frames / path              | 585 frames / 323.9 m                         |

## Smoke frame counts (reference)

Each smoke runs for 30 s and counts `#game[data-frame]` deltas; they are liveness checks, not
benchmarks.

| Smoke                       | Frames / 30 s | Console/page errors |
| --------------------------- | ------------- | ------------------- |
| `npm run smoke` (fixture)   | 634           | 0                   |
| `npm run smoke -- --lisbon` | 151           | 0                   |
| `npm run smoke -- --bica`   | 315           | 0                   |

## Before/after rows

Add a row for each optimisation PR measured on this host with the same command and `--seconds 20`.
Keep the baseline row and record the PR number, seam and commit.

| Change                            | Commit    | Route avg fps | Baseline fps | Draws | Triangles | Heap MB | Long tasks      | Cold start ms | Transfer MB | Map unpack ms |
| --------------------------------- | --------- | ------------- | ------------ | ----- | --------- | ------- | --------------- | ------------- | ----------- | ------------- |
| Baseline (main `df0aa64`, 2 vCPU) | `89374a6` | 6.05          | 5.0          | 63    | 185,446   | 141.1   | 171 / 28,431 ms | 3,312         | 5.70        | 4,920         |
| _perf-render PR_                  |           |               |              |       |           |         |                 |               |             |               |
| _perf-geometry PR_                |           |               |              |       |           |         |                 |               |             |               |
| _perf-cpu PR_                     |           |               |              |       |           |         |                 |               |             |               |
| _perf-load PR_                    |           |               |              |       |           |         |                 |               |             |               |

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
baseline metrics after an intentional improvement or a deliberate host refresh.

## Open items and caveats

- **Hardware GPU 1080p 60 fps (M5)** remains unmeasured: this host has no GPU and SwiftShader is a
  CPU rasterizer.
- **Host size**: this baseline is on 2 vCPU / 7.8 GB, not the 4-vCPU goal host; see the host note.
- **Route**: the benchmark drives straight from the Rua Augusta spawn for 20 s, not the full M1
  route; the mission playthrough report covers the full route.
- **Map unpack** is measured on the first **M** open after the route segment; it includes the lazy
  road-graph fetch, worker parse and main-thread unpack, and does not affect the fps samples.
- **Transfer** is Resource Timing in a fresh browser context; compare like-for-like preview runs.
- **JS heap** is Chromium's coarse `performance.memory`, not total process memory.
