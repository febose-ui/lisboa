# LISBOA performance report

Date: 2026-12-23. Base: `main` at `4422943` (PRs #1–#25 merged). Hosts: cloud VMs, no GPU;
headless Chromium 159 via Playwright 1.65.2 with SwiftShader (CPU rasterizer) at 1280×720; hardware
GPU measurements on a MacBook Air M4 are from LISB-34 (no committed code). Real Lisbon data was
built locally with `npm run build:lisbon` under `public/lisbon` (gitignored, not committed; 2,116
chunks, `public/lisbon` 380.4 MiB, 578 map-water areas; OSM from Overpass with retries or the
canonical Geofabrik Portugal extract normalised into the same cache format, DEM from Copernicus S3).

All fps figures below are **software-rendering numbers at 1280×720**. They are not comparable to the
M5 2020-laptop-GPU 1080p 60 fps target. During this session host throughput drifted by up to ~15%
between identical runs, so multi-run ranges/medians are reported; compare rows measured on the same
host and scenario.

The engine-cut comparison was measured on branch base `8b77b29`. After rebasing onto `main`
`9ab355f`, the branch also includes #22 (Lavra funicular, adding `lavra.glb`, 812 KB transfer) and
#24 (software render-perf), so the recorded baseline was refreshed on the rebased branch. Rebased
fps reflects both changes and is not directly comparable with the pre-rebase engine-cut rows. #25 (audio polish) merged after #21 and does not change the benchmark numbers.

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

`tools/perf/baseline.json` holds two 4-vCPU profiles recorded on the rebased final branch (`main`
`9ab355f` plus the LISB-27 engine cuts, measured at `e1f5447`). Each profile uses the median-fps run
of three: `test-results/perf-rebased-lisbon2/budget.json` and
`test-results/perf-rebased-fixture2/budget.json`. The previous 2-vCPU profiles were replaced because
on 4 vCPUs they failed the long-task count check while long-task duration was already better.

### Lisbon — `praca-fixed-v1`

| Metric                           | Rebased final, 3 runs (`9ab355f` + LISB-27) | Baseline profile (median-fps run) |
| -------------------------------- | ------------------------------------------- | --------------------------------- |
| Route average fps                | **35.17** median (36.14 / 35.17 / 30.70)    | 35.17                             |
| Route minimum sampled fps        | 23.00–30.97                                 | 29.51                             |
| Baseline fps (2 s post-boot)     | 28–34                                       | 28.0                              |
| Draw calls per frame             | 57 (all runs)                               | 57                                |
| Triangles per frame              | 140,400–141,858                             | 141,858                           |
| JS heap                          | 98.2–104.0 MB                               | 104.0 MB                          |
| Long tasks (count / total)       | 0–7 / 0–568 ms                              | 2 / 113 ms                        |
| Cold start to `data-state=ready` | 1,259–2,200 ms                              | 2,200 ms                          |
| Initial transfer                 | 6.11 MB (6,109,446 bytes, all runs)         | 6.11 MB                           |
| Map unpack (first open)          | 1,777–2,322 ms (median 1,819)               | 1,777 ms                          |
| Route frames / duration          | 615–724 / 20.02–20.03 s                     | 704 / 20.02 s                     |
| Main-thread script time (CDP)    | 2,071–2,116 ms                              | 2,116 ms                          |
| Main-thread task time (CDP)      | 20.02–20.04 s                               | 20.02 s                           |

Draws and triangles are unchanged across runs. Main's #22 added `lavra.glb` (812,168 bytes), which
takes the initial transfer from the 5.29 MB measured before rebase to 6.11 MB; the absolute transfer
cap and scaffold budget were raised from 6.00 MB to 6.25 MB (6,250,000 bytes) for the rebased main.
The regression unit test at 6.5 MB still rejects bloat.

### Fixture — `scaffold-circle`

| Metric                           | Rebased final, 3 runs (`9ab355f` + LISB-27) | Baseline profile (median-fps run) |
| -------------------------------- | ------------------------------------------- | --------------------------------- |
| Route average fps (20 s circle)  | **56.41** median (60.00 / 56.41 / 56.01)    | 56.41                             |
| Route minimum sampled fps        | 44.75–60.00                                 | 46.23                             |
| Baseline fps (2 s post-boot)     | 30–57                                       | 30.0                              |
| Draw calls per frame             | 113.7–119.9                                 | 113.7                             |
| Triangles per frame              | 8,455–8,896                                 | 8,455                             |
| JS heap                          | 12.1–12.8 MB                                | 12.1 MB                           |
| Long tasks (count / total)       | 0–1 / 0–56 ms                               | 1 / 56 ms                         |
| Cold start to `data-state=ready` | 502–646 ms                                  | 646 ms                            |
| Initial transfer                 | 1.41 MB (1,479,635 bytes, all runs)         | 1.41 MB                           |
| Route frames / path              | 1,121–1,201 / 312.7–314.3 m                 | 1,129 / 314.3 m                   |
| Map unpack                       | skipped (no lazy map)                       | skipped                           |

## LISB-27 engine cuts vs base `8b77b29` (pre-rebase, 4 vCPU)

These runs were recorded before rebasing onto `main` `9ab355f`, against branch base `8b77b29` and
the LISB-27 engine-only build (`a642164`).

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

## Legacy Rua Augusta drive (`--drive`, 20 s, pre-rebase)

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

### LISB-27 engine changes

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
- After rebasing onto `main` `9ab355f`: main's #24 software render-perf lifts the fixed Praça median
  from 16.60 to 35.17 fps, and main's #22 Lavra model raises initial transfer from 5.29 to 6.11 MB.
  The 4-vCPU baseline was refreshed on the rebased branch (`e1f5447`) for the final profile above.

## Merged wave after LISB-27 (#22–#32)

- **#22 LISB-30 (transit/Lavra)** — no budget run reported. Adds `lavra.glb` (812,168 bytes), which
  raises initial transfer from 5.29 MB to 6.11 MB; the absolute transfer cap and scaffold budget
  were raised 6.00→6.25 MB in #21 (the 6.5 MB bloat test still passes). 28E rebuilt from mapped
  route relations (69 stops, 14,404.8 m loop), Elevador do Lavra 176.4 m / 23% grade. Verified 145
  test files / 1058 tests, e2e 29 passed (18.7 min), smokes 392 / 144 / 199.
- **#23 LISB-33 (tests coverage)** — no production code; 13 `*-coverage.test.ts` files (+88 tests),
  `settings.spec.ts`, `lisbon-flows.spec.ts`, diagnostic-based waits. Verified 157 files / 1136
  tests (branch base), e2e 36/36 (19.5 min), smokes 427 / 145 / 200.
- **#24 LISB-26 (software render-perf)** — legacy `--drive` Rua Augusta route, 4-vCPU SwiftShader,
  3 runs each: baseline `main` `8b77b29` median **9.727 fps** (9.476 / 9.727 / 12.542; pathM 92.7;
  55 draws; 139,493 tris; 104 MB heap) → final median **33.68 fps** (32.145 / 33.680 / 34.263;
  pathM 91.1; 60 draws; 139,320 tris; 87.5 MB heap, range 82.4–110.6 MB). Verified 145 files / 1053
  tests (branch base), e2e 28 passed (8.3 min), smokes 1786 / 1092 / 1211. Pass table:

| State                                                                | Route fps (3 runs)         | Median     | pathM     | Draws  | Triangles    | JS heap     |
| -------------------------------------------------------------------- | -------------------------- | ---------- | --------- | ------ | ------------ | ----------- |
| Baseline `main` `8b77b29`                                            | 9.476, 9.727, 12.542       | 9.727      | 92.7      | 55     | 139,493      | 104 MB      |
| Pass 1 (Lambert conversion, sky last, vertex blend, linear)          | 13.437, 15.894, 13.974     | 13.96      | 91.9      | 55–58  | 137.6–142.0k | 98–111 MB   |
| Pass 2 (cheap lighting/sRGB/fog chunks)                              | 18.998, 16.065, 18.687     | 18.69      | 91.9      | 55–60  | 139.0–140.8k | 92–111 MB   |
| Half-res 0.5                                                         | 23.879, 28.625, 26.988     | 26.99      | 91.2–93.9 | 55–60  | 139.3–143.4k | 82–104 MB   |
| Adaptive 0.45/min 0.38 before crowd + flat roads                     | 26.064, 29.591, 27.384     | 27.38      | 91.1–91.7 | 58–60  | 137.9–139.3k | 69–98 MB    |
| **Final (crowd Basic + polynomial gait, flat roads, front-to-back)** | **32.145, 33.680, 34.263** | **33.680** | **91.1**  | **60** | **139,320**  | **87.5 MB** |

Route fps is volatile on SwiftShader: identical builds ranged 13–31 fps in short fixed-camera
windows, and a near-final build measured 34.174 / 36.731 / 37.007 (median 36.73) in an earlier
batch. The adaptive software backing resolution settled at 486×273 (Rua Augusta), 531×298 (Bica)
and 640×360 (Belém), with the HUD at full resolution. #21's rebased fixed-view 35.17 fps includes
#24's render changes; #24's 33.68 fps was measured on the legacy drive harness before #21's
fixed-camera default.

- **#25 LISB-31 (audio polish)** — no budget run reported; audio-only changes. Verified 160 test
  files / 1176 tests, e2e 37 passed / 1 failed (38 tests, 17.7 min; pre-existing 28E cab-alight
  failure), smokes 1073 / 448 / 539, `node scripts/verify-audio.mjs` exit 0.
- **#26 LISB-37 (photo mode)** — no budget run reported; UI-only feature that freezes simulation
  while active. Verified 160 test files / 1163 tests, e2e 39 passed / 1 failed (40 tests, 16.3 min;
  pre-existing 28E cab-alight failure), smokes 1411 / 633 / 545.
- **#27 LISB-32 (UX/i18n/a11y)** — no budget run reported; UI/CSS/i18n changes only. Verified 160
- **#28 LISB-28 (gameplay robustness)** — no budget run reported; gameplay/state-machine changes
  only. Verified 161 test files / 1194 tests, e2e 39 passed / 1 failed (23.5 min; pre-existing 28E
  cab-alight failure), smokes 1457 / 759 / 902; 5-minute mixed-play soak 362 iterations /
  14,444 frames, min delta 9 ms, heap 272.8→272.8 MB.
- **#29 LISB-36 (seam bug hunt)** — no budget run reported; vehicle/traffic AI/animation/transit
  correctness fixes. Verified 165 test files / 1246 tests, smokes 1516 / 771 / 921, e2e 47 passed /
  1 failed of 48 (`soak.spec.ts:247` Tab-after-map on clean `08fd72d`); fixed the 28E cab e2e spec.
- **#30 LISB-29 (world fidelity)** — no budget run reported (route perf pending); 49 files.
  World/landmark fixes shift software-default per-spot counts slightly: praca 368→370 calls /
  185,357→187,772 tris, arcade 341→361 / 182,400→186,407, marques 23→25 / 51,496→55,150, rossio
  28→32 / 80,916→83,717, castelo 21→23 / 71,046→78,583, jeronimos 22→23 / 52,479→71,309, ships
  243→261 / 55,317→58,687; `models=on` bridge-north 138 calls / 307,311 tris. Verified 168 test
  files / 1249 tests, smokes 1005 / 410 / 448, e2e 46 passed / 2 failed of 48 on its branch
  (28E fixed on main by #29; `soak.spec.ts:183` being fixed by LISB-40).
- **#31 LISB-40 (UI leftovers)** — no budget run reported; touch/focus UI fixes. Verified 163 test
  files / 1216 passed + 1 skipped (1217), smoke 817 frames, e2e 29 passed / 23 skipped (52 tests,
  city-gated skips, no local city build on that machine).
- **#32 LISB-40 (character-wheel focus)** — no budget run reported; UI focus fix. Verified 163 test
  files / 1216 passed + 1 skipped (1217), smoke 868 frames, targeted e2e 7 passed / 1 skipped.
  The recorded 4-vCPU baseline is unchanged by #26–#32 (UI/world/audio changes only).
  test files / 1158 tests (branch base), e2e 41 passed / 1 failed (42 tests, 16.1 min; pre-existing
  28E cab-alight failure), smokes 1303 / 624 / 657. The recorded 4-vCPU baseline is unchanged.

### Goal status

`lisboa-optimised` (30 fps software route average on the 4-vCPU host, guard 0 failing e2e specs) was
**reached and closed on 2026-12-23 13:54** with #24 at **33.68 fps** on the legacy drive route
(3.46× the host-local 9.727 fps baseline, 2.65× the Captain's 12.7 fps baseline). On the current
fixed-camera `praca-fixed-v1` benchmark the rebased 4-vCPU median is **35.17 fps** (36.14 / 35.17 /
30.70), with 57 draws and 140,400–141,858 triangles.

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
start at most 50% (+500 ms); transfer at most 5% (+50 KB) and never above the 6.25 MB floor; map unpack
at most 50% (+500 ms). Unavailable metrics are reported as SKIP. `--update` rewrites the profile's
baseline metrics and scenario ID after an intentional improvement or deliberate host refresh.
`check.mjs` refuses to compare a report whose `route.name` differs from the recorded `scenario`. #21's branch passed 10/10 Lisbon and 9 pass + 1 skip fixture against the refreshed 4-vCPU
baseline. Before #21 merged, LISB-39 ran the check on `9ab355f` against the stale 2-vCPU profile
and got 8 passed / 2 failed Lisbon (long-task count 320 vs limit 267; transfer 5.83 MB vs the old
5.72 MB cap) and 7 passed / 2 failed / 1 skipped fixture (draws 68 vs 54; triangles 5,161 vs 4,957);
#21's refreshed 4-vCPU baseline and 6.25 MB cap replace that profile.

## Open items and caveats

- **Hardware GPU**: the cloud hosts have no GPU and SwiftShader is a CPU rasterizer. LISB-34 (no
  committed code) measured a MacBook Air M4 with Metal at Cinematic: 60.00–60.10 fps at native
  1080p and 720p (DPR 1) across 9 spots day and night (36/36 combinations, mean 16.67 ms, p95
  16.7–16.8 ms, 0 frames >20 ms, 0 errors), and 60.0 fps on the 20 s moving budget route at
  1280×720 (60.01 avg / min 59, 103.3 m, 248 draws, 2.68 M tris, 307 MB heap, map unpack 492 ms,
  cold start 1,358 ms, transfer 56.12 MB). Retina 1.5× (2880×1620) measured 36.26–47.24 fps at
  Bica/Monsanto/Alfama/Belém; 1080p moving runs under unrelated host load measured 54.7 / 56.3 fps.
  This is an M4 MacBook Air, not an M5 or a 2020 laptop GPU, so the M5 target remains unverified;
  `budget.mjs` and the e2e config force SwiftShader even on macOS. On the rebased cloud branch
  (with #24) the fixed Praça median is 35.17 fps; pre-rebase engine-only was 16.60 and legacy drive
  10.13.
- **Benchmark scenario changed**: `praca-fixed-v1` is a fixed camera over Praça do Comércio, not the
  20 s Rua Augusta drive; absolute fps is not directly comparable with the pre-LISB-27 rows.
- **Host drift**: identical runs varied by up to ~15% fps during the session (even with constant 57
  draws/triangles); compare medians or paired back-to-back runs.
- **Map unpack** is measured on the first **M** open after the route; it includes the lazy fetch,
  worker decode and main-thread graph construction, but not minimap drawing after the ready flag.
- **Transfer** is Resource Timing in a fresh browser context; compare like-for-like preview runs.
- **JS heap** is Chromium's coarse `performance.memory`, not total process memory.
- **Transfer** includes main's `lavra.glb` (812 KB) and sits at 6.11 MB, above the former 6.00 MB
  cap; the 4-vCPU baseline and 6.25 MB cap were refreshed together on the rebased branch. Lazy
  loading the Lavra model would bring transfer back under 6 MB.
- **Long tasks**: pre-rebase the count was effectively one entry per software-rendered long frame
  (~15/s); main's #24 render-perf brought the rebased fixed view down to 0–7 entries / 0–568 ms.
- **Open e2e failure**: `tests/e2e/soak.spec.ts` fails on Tab right after closing the road map
  (`data-character` stays `rui`; `:247` on #29's final head, `:183` on #30's branch; reproduced on
  clean `origin/main` `08fd72d`); LISB-40 is fixing it. #29 fixed the 28E cab spec
  (`lisbon-flows.spec.ts:202` now passes in 1.2 min on #29's final head). Full e2e was not re-run
  on merged main `01ad853` (skipped per Captain in the docs pass).
- **Baseline provenance**: the 4-vCPU profiles in `tools/perf/baseline.json` were recorded on
  `main` `9ab355f` at `e1f5447` (with #22/#24, before #25's audio-only merge and #26–#32's
  UI/world/audio changes). Re-run `budget.mjs` and `check.mjs --update` after future perf/content
  changes; #30's world/landmark fixes are the first content changes since the refresh and shifted
  software-default spot counts slightly (see #30 row above).
- **Hardware-night visual defect (LISB-34)**: at Rua Augusta 23:00 the small shop-sign panel above
  a first-floor window renders as a flat white bar under Balanced/Cinematic on Metal (cosmetic).
  #30 reduced night shop-sign emissive to `.04 + .28 * streetNight` and booted clean on SwiftShader
  with a spoofed Metal renderer (26 models, 0 errors), but the exact LISB-34 frame was not
  visually confirmed on real Metal.

## Unavailable / not run

- Hardware 1080p 60 fps on a 2020 laptop GPU / M5: still unverified (LISB-34 measured an M4
  MacBook Air, not the target hardware).
- In-game `renderer.info` is not used for draw/triangle metrics; the overlay wraps WebGL commands.
- Earlier 2-vCPU baseline values remain in git history and the #16–#20 rows above only.
- Budget runs for #26–#32 were not reported by their PRs (UI, audio, gameplay, seam and world changes); #30's route perf was marked pending. No budget run was made in the LISB-38 docs pass; full e2e was not re-run on merged main `01ad853`.
