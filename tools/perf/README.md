# W15 performance and map-comparison tools

Three independent harnesses for the LISBOA QA brief. They read the documented `#game` diagnostics
and the WebGL context; they never import another worker's internals and never edit the lead's smoke
harness. Outputs go to `test-results/` and `.cache/`, which are ignored.

```
tools/perf/
  overlay.js        browser performance overlay (draw calls, triangles, fps, JS heap)
  overlay.d.ts      types for the overlay global
  budget.mjs        cold-start + route + map-unpack budget report (JSON + Markdown)
  check.mjs         perf regression check against baseline.json (optionally runs budget.mjs)
  regression.mjs    regression rules shared by check.mjs and its unit tests
  baseline.json     recorded fixture and real-Lisbon baselines for check.mjs
  topdown.mjs       top-down game capture vs stitched OSM tiles
  osm-reference.mjs local north-up OSM reference PNG from the normalized world
  geo.ts            game metres <-> UTM 29N <-> WGS84 and Web Mercator tile maths
  compare.mjs       Sobel-edge / luma comparison primitives (browser + unit-tested)
  budgets.json      scaffold floors and the unevaluated M5 target
  *.test.ts         Vitest coverage for tile maths, comparison primitives and regression rules
```

Use the npm scripts below from the repository root. The top-down script enables Node's TypeScript
type stripping to load the geography helpers on the project's supported Node versions.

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
Chromium, records Resource Timing transfer bytes, page-reported ready time, then samples rendered
frames with `requestAnimationFrame` timestamps over the requested duration. The default real-city
reference `praca-fixed-v1` seats the player in the parked hatchback at Praça do Comércio and pins an
elevated camera over the square, with live traffic and pedestrians; it does not drive and is
unaffected by traffic collisions or route length. Its visible draw set stays constant (57 calls in
the refresh). Pass `--drive` to measure the older `W`-held Rua Augusta drive, which records `pathM`
and m/s so runs are comparable by distance; the fixed view has no vehicle path (`pathM: null`).
`--world fixture` drives the `W + D` circle; `--world lisbon` reports scaffold floors as
informational. `--label <name>` tags the report. CDP `ScriptDuration` and `TaskDuration` are
recorded for the measured segment as CPU cross-checks.

After the route segment it presses **M** and times the first map open to `#game[data-map=ready]`
(lazy road-graph fetch, worker parse and main-thread unpack) as `map.unpackMs`; the fixture map has
no lazy graph. The fixed reference accepts only `praca` (its default); other `--spot` values require `--drive`.

Measured fields:

| Measurement                    | Source                                                                                           | Status                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Initial transfer bytes         | Resource Timing (`transferSize`), CDP `encodedDataLength` cross-check                            | Available; dev vs preview and HTTP compression change the number           |
| Cold start                     | `performance.now()` when `#game[data-state=ready]` appears, plus DOMContentLoaded/load           | Available; page-reported                                                   |
| FPS / frame time               | `requestAnimationFrame` deltas through the overlay                                               | Available; includes compositor and software rasterization                  |
| Draw calls / triangles         | Wrapped WebGL draw calls                                                                         | Available command counts, not GPU work                                     |
| Memory                         | Chromium `performance.memory` JS heap                                                            | JS heap only, coarse                                                       |
| GPU frame time                 | —                                                                                                | **Unavailable** (no timer queries)                                         |
| VRAM / GPU memory              | —                                                                                                | **Unavailable** (not exposed by WebGL)                                     |
| 2020 laptop GPU, 1080p, 60 fps | —                                                                                                | **Not measured** (requires physical hardware; cloud hosts use SwiftShader) |
| Real geodata / M1 route        | `--world lisbon` measures the real city at the spawn; the full M1 route is in the mission report | Available on a host with `public/lisbon` built                             |
| Map unpack (first open)        | Wall time from the first **M** key press to `#game[data-map=ready]`                              | Available; includes road-graph fetch, worker parse and main-thread unpack  |

`budgets.json` holds Phase 0 **scaffold floors** (liveness, not milestone targets) and the M5 target.
The M5 target is marked `evaluated: false` and never used to pass or fail a software-rendered run.
`--strict` exits non-zero if a scaffold floor fails.

## Perf regression check

```sh
node tools/perf/check.mjs --input test-results/perf/budget.json
node tools/perf/check.mjs --run --world lisbon --skip-build --seconds 20
node tools/perf/check.mjs --run --world fixture --skip-build --seconds 20
node tools/perf/check.mjs --input test-results/perf/budget.json --update
```

`check.mjs` compares a budget report against `tools/perf/baseline.json` (profile `fixture` or
`lisbon`, inferred from `world.kind`) and exits non-zero when a metric regresses. `--run` invokes
`budget.mjs` first and passes through `--world`, `--seconds`, `--out`, `--mode`, `--spot`,
`--skip-build` and `--label`. `--update` rewrites that profile's baseline metrics from the input
report; use it only after an intentional improvement or a deliberate baseline refresh.

The rules live in `regression.mjs`: route average and baseline fps may drop at most 15% and route
average must stay at or above 5 fps; draw calls and triangles may grow at most 10% (plus a small
slack); JS heap at most 20% (+10 MB); long tasks at most 50% (+10 tasks / +2 s); cold start at most
50% (+500 ms); transfer bytes at most 5% (+50 KB) and never above the 6.25 MB floor; map unpack at most
50% (+500 ms). Missing metrics (for example `performance.memory` unavailable) are reported as SKIP
rather than failing.

The recorded baseline, host details and before/after rows for optimisation PRs are in
[docs/qa/perf-report.md](../../docs/qa/perf-report.md).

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

```sh
npm run perf:topdown -- --self-test
node tools/perf/osm-reference.mjs --out test-results/perf/osm-reference.png
npm run perf:topdown -- --world lisbon --bounds -9900,-8070,1470,3090 --size 1024 \
  --reference test-results/perf/osm-reference.png --require-capture
```

Use a locally rendered OSM PNG with visible attribution and project it to EPSG:32629, north up. The
PNG must match the game bounds and the requested image size. `tools/perf/osm-reference.mjs` renders
one from the normalized world export (OpenStreetMap geometry, ODbL) without contacting a tile
server; `--style roads` draws roads only for an edge-focused comparison. The harness reads the PNG
from disk, opens the map (which mounts the capture hook), uses the local game capture hook and
reports geographic bounds, metrics and a diff image. Generate automated reference renders from OSM
extracts or a tile source whose terms permit automation.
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
