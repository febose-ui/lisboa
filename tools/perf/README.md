# W15 performance and map-comparison tools

Three independent harnesses for the LISBOA QA brief. They read the documented `#game` diagnostics
and the WebGL context; they never import another worker's internals and never edit the lead's smoke
harness. Outputs go to `test-results/` and `.cache/`, which are ignored.

```
tools/perf/
  overlay.js        browser performance overlay (draw calls, triangles, fps, JS heap)
  overlay.d.ts      types for the overlay global
  budget.mjs        cold-start + route + map-open budget report (JSON + Markdown)
  check.mjs         regression check against baseline.json (optionally runs budget.mjs)
  regression.mjs    regression rules shared by check.mjs and its unit tests
  baseline.json     recorded fixture and real-Lisbon baselines for check.mjs
  topdown.mjs       top-down game capture vs stitched OSM tiles
  osm-reference.mjs local north-up OSM reference PNG from the normalized world
  geo.ts            game metres <-> UTM 29N <-> WGS84 and Web Mercator tile maths
  compare.mjs       Sobel-edge / luma comparison primitives (browser + unit-tested)
  budgets.json      scaffold floors and the unevaluated M5 target
  *.test.ts         Vitest coverage for tile maths and comparison primitives
```

Use the npm scripts below from the repository root. The top-down script enables Node's TypeScript
type stripping to load the geography helpers on the project's supported Node versions.

Set `LISBOA_PORT=5291` or another free port before running browser reports. Tools using
`localGame` reuse an existing LISBOA server there or start and close their own preview.
The offline top-down self-test needs no server.

## Performance overlay

Plain script, no build step:

```js
await page.addScriptTag({ path: "tools/perf/overlay.js" });
await page.evaluate(() => window.LisboaPerf.start());
const snapshot = await page.evaluate(() => window.LisboaPerf.snapshot());
```

It also runs on `/demo/qa.html` (same-origin iframe, button-driven) and can be loaded with a normal
`<script src="/tools/perf/overlay.js"></script>`.

The overlay wraps the existing WebGL context's `drawArrays*`/`drawElements*` methods, so counts are
WebGL command counts, not `renderer.info` and not GPU work. Every 250 ms the fixed panel shows fps,
average/p95 frame time, draw calls, triangles, JS heap and the renderer string. Snapshots additionally
include points/lines, long-task totals, and explicit `context` (`scaffold-fixture` /
`integrated-world`) and `softwareRendering` / `hardwareComparable` flags.

## Cold-start and route budget

```sh
node tools/perf/budget.mjs                 # production preview (runs npm run build first)
node tools/perf/budget.mjs --mode dev      # Vite dev server
node tools/perf/budget.mjs --world lisbon  # real Lisbon world (needs public/lisbon)
node tools/perf/budget.mjs --seconds 30 --strict
```

Outputs `test-results/perf/budget.json` and `test-results/perf/budget.md`. The tool boots headless
Chromium, records Resource Timing transfer bytes and page-reported ready time, then samples rendered
frames. `--world fixture` drives the `W + D` circle. `--world lisbon` runs `praca-fixed-v1`: the
player sits in the hatchback at Praça do Comércio under a pinned elevated camera with live traffic
and pedestrians, so collisions and path length cannot change the scene. `--drive` holds `W` from the
spawn instead and records `pathM`. Afterwards the Lisbon run presses **M** and times the first map
opening, including the road-graph fetch and unpack. `--label <name>` tags the report. Lisbon runs
report the scaffold floors as informational.

Measured fields:

| Measurement                    | Source                                                                                 | Status                                                                |
| ------------------------------ | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Initial transfer bytes         | Resource Timing (`transferSize`), CDP `encodedDataLength` cross-check                  | Available; dev vs preview and HTTP compression change the number      |
| Cold start                     | `performance.now()` when `#game[data-state=ready]` appears, plus DOMContentLoaded/load | Available; page-reported                                              |
| FPS / frame time               | `requestAnimationFrame` deltas through the overlay                                     | Available; includes compositor and software rasterization             |
| Draw calls / triangles         | Wrapped WebGL draw calls                                                               | Available command counts, not GPU work                                |
| Memory                         | Chromium `performance.memory` JS heap                                                  | JS heap only, coarse                                                  |
| GPU frame time                 | —                                                                                      | **Unavailable** (no timer queries)                                    |
| VRAM / GPU memory              | —                                                                                      | **Unavailable** (not exposed by WebGL)                                |
| 2020 laptop GPU, 1080p, 60 fps | —                                                                                      | **Not measured** (requires the integrated world on physical hardware) |
| Real geodata                   | `--world lisbon`                                                                       | Available where `public/lisbon` is built                              |
| Map open (first)               | Wall time from the first **M** press to `[data-map="open"]`                            | Available; fetch, parse and main-thread unpack                        |

`budgets.json` holds Phase 0 **scaffold floors** (liveness, not milestone targets) and the M5 target.
The M5 target is marked `evaluated: false` and never used to pass or fail a software-rendered run.
`--strict` exits non-zero if a scaffold floor fails.

## Perf regression check

```sh
node tools/perf/check.mjs --run --world lisbon --skip-build --seconds 20
node tools/perf/check.mjs --input test-results/perf/budget.json
node tools/perf/check.mjs --input test-results/perf/budget.json --update
```

`check.mjs` compares a budget report with the matching `baseline.json` profile and exits non-zero
when a metric regresses. The limits are in `regression.mjs`: fps −15%, draws and triangles +10%,
heap +20%, transfer +5%, and +50% for long tasks, cold start and map opening, each with a small
slack. A missing metric is reported as SKIP. `--update` records or replaces a profile's baseline.
This tree does not ship the old city's baseline. For a local comparison, run `--update` once with
the reference build's report and `--baseline .cache/perf-reference.json`, then use the same
`--baseline` without `--update` on the candidate report. Use the same scenario, pack and class of
host for both. The absolute caps still apply; SwiftShader numbers are not hardware results.

### Phase 0 baseline, 2026-12-10

Production preview, 1280×720, headless Chromium:

| Metric                     | Value                                               |
| -------------------------- | --------------------------------------------------- |
| Cold start to ready        | 0.3–1.1 s across three runs                         |
| Initial transfer           | 1.71 MB compressed (4.65 MB decoded)                |
| FPS (2 s post-boot window) | 20–32                                               |
| Route (20 s circle)        | 322–329 m, 32.1 fps average, 21 fps min             |
| Draw calls / triangles     | 9 / 828 per frame while driving (10 / 1140 on foot) |
| JS heap                    | 14–15 MB                                            |
| Renderer                   | SwiftShader (CPU)                                   |

This is the **synthetic Phase 0 fixture** on a **software rasterizer**. Draw calls and triangles are
honest, but the fps figure is not comparable to a 2020 laptop GPU and says nothing about M5.

## Top-down OSM comparison

Use Metal in the cold-start budget with `npm run perf:budget -- --gpu` on macOS.
For the live 1080p Lisbon district probe, run `node tools/play/perf-lisbon.mjs balanced`
against the dev preview. An optional output directory saves the four game-canvas
captures and the metrics, including the chunk decoder and occluded building tiles.

```sh
npm run perf:topdown -- --self-test
npm run perf:topdown -- --streamed --bounds -300,-500,300,100 --size 1024 --reference ./osm-utm.png --require-capture
```

For a local road geometry regression check, capture a baseline from Lisbon and
compare another build at the same bounds and resolution.

```sh
npm run perf:topdown -- --lisbon-roads --mode preview --bounds '-300,-450,300,120' --out .cache/roads-before
npm run perf:topdown -- --lisbon-roads --mode preview --bounds '-300,-450,300,120' --reference .cache/roads-before/game-topdown.png --require-capture --out .cache/roads-after
```

Use a locally rendered OSM PNG with visible attribution and project it to EPSG:32629, north up. The
PNG must match the game bounds and the requested image size. The harness reads the PNG from disk,
uses the local game capture hook and reports geographic bounds, metrics and a diff image. Generate
automated reference renders from OSM extracts or a tile source whose terms permit automation.
See the [OpenStreetMap standard tile policy](https://operations.osmfoundation.org/policies/tiles/).

The capture hook returns a HUD-free PNG data URL in the same coordinate frame. A real comparison
requires both the hook and `data-world="real"` or `window.__lisboaQA.world = "real"`. The tool
reports `blocked` before integration. `--require-capture` makes any result other than a real
comparison fail the command.

Outputs live under `test-results/perf/topdown`. Edge IoU, luma correlation and mean absolute luma
difference are exploratory because styling differences affect all three.

The offline self-test draws two synthetic scenes and verifies the image comparison and diff
pipeline. It records `status: self-test`, with no world-validation result.

## Integration requests

W15 needs these lead-owned changes; it edits none of them:

1. `#game[data-world="real"]` or `window.__lisboaQA.world = "real"` when real geodata is streamed.
2. `#game[data-map="ready"]`, route JSON at `#game[data-route]` or `window.__lisboaQA.map.route`
   (`{ points, distanceM }`), optional `#minimap`.
3. `window.__lisboaQA.captureTopDown(bounds, { size })` as above.

See `tests/e2e/README.md` for the gated Playwright checks and the exact test expectations.

## Teleport streaming stress

`npm run stress:teleport` expects a game server on the port selected by
`LISBOA_PORT`/`LISBOA_ORIGIN`, performs repeated cross-city walk and drive
teleports on the High preset at 1920×1080, and writes
`.cache/play/teleport-stress/teleport-stress.json`. It reports worst frame,
p95/p99, one-percent-low fps, time to three consecutive budget frames,
renderer memory, streaming counts and console errors. The command exits
non-zero above a 33 ms worst frame after the explicit warm-up jump.

## Rendering profiler

Use `LISBOA_PORT=5291 npm run dev` and open
`http://127.0.0.1:5291/?world=lisbon&qa=1&profile=overlay&gfx=high`.
The capture rig uses `profile=1` for the same measurements without the panel.
No query or allocation tracking is installed in player mode.

The last submitted CPU frame is split into sequential main-thread intervals.
Streaming measures submission, including the map update, and excludes worker time.
GPU means cover up to 120 complete frames since reset. Shadow passes include
only the frames on which they run, with zero cost on skipped frames. A disjoint
event discards outstanding queries and prior history. The texture estimate
tracks allocated 2D and cube map texels including explicit mip levels. It
excludes driver overhead, renderbuffers, allocations before instrumentation
and automatic mip generation for mutable textures. Unknown formats use four
bytes per texel.

Every fifth profiled render takes one query around the full frame. The other
renders measure the individual passes. Use the independent whole-frame mean
for the GPU total. ANGLE can include overlapping command-buffer time in
separate elapsed queries, so summing pass means can overstate actual cost.
Validate reports with `npm run perf:validate-capture -- path/to/capture.json`.

### City soak

Run `LISBOA_PORT=5291 npm run soak:city -- high` and then
`LISBOA_PORT=5291 npm run soak:city -- low` from a worktree with generated
packs and a free port. The harness owns a dev server while it uses the
road graph planner. A second argument in minutes allows a short diagnostic,
which always fails the full duration check. Inspect
`.cache/soak/<preset>-<minutes>.json` before publishing a report.

The loop checks walking displacement in Alfama, boarding and travelling on
28E and the Cacilhas ferry, repeated district transfers and a mapped coastal
drive in both directions. Resource returns are sampled back on foot in Praça.
CPU work and actual submitted-frame intervals are separate. The report
keeps covered travel intervals apart from visible frames. ANGLE Metal
overlaps queries, so the minute snapshots on Metal are diagnostic and a
separate serialised sample checks pass budgets after the timed loop.

### Diagnosing returns and draw peaks

After building with the city pack, run:

```sh
node tools/perf/return-resources.mjs low 3 20
node tools/perf/draw-peaks.mjs low 60 --as-hardware
node tools/perf/draw-peaks.mjs low 45 --as-hardware --drive
```

The return probe visits every travel stop on each lap, waits 20 seconds back in Praça on foot,
collects garbage and compares the three returns. The first arrival is recorded separately: it
precedes the first use of shared models. Both probes and the timed soak use the existing limits.
Inspect `.cache/soak/returns-low.json` for uploaded resources by owner. Detached counts include
shared caches and offscreen passes; steady growth on every visit, including arrival, fails the probe.
`matchedGeometries` accounts for passing traffic. If a vehicle owner is absent on some returns,
the smallest positive live geometry count for that owner is deducted where present. Extra copies
and all detached buffers still count. Raw numbers for every visit remain in `returns`.

Draw peaks in `.cache/perf/draws-*.json` include the full breakdown of the busiest frame, not a
sum of independent maxima. `--drive` uses a dev server to plan ten short rainy drives along the
coastal route. `--as-hardware` exercises hardware passes on a software renderer; this is not a
hardware timing test. The probe retains the preset's aspect ratio at one third of each dimension.
Set `LISBOA_ORIGIN` to reuse an existing server instead.
