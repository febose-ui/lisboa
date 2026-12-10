# W15 performance and map-comparison tools

Three independent harnesses for the LISBOA QA brief. They read the documented `#game` diagnostics
and the WebGL context; they never import another worker's internals and never edit the lead's smoke
harness. Outputs go to `test-results/` and `.cache/`, which are ignored.

```
tools/perf/
  overlay.js        browser performance overlay (draw calls, triangles, fps, JS heap)
  overlay.d.ts      types for the overlay global
  budget.mjs        cold-start + route budget report (JSON + Markdown)
  topdown.mjs       top-down game capture vs stitched OSM tiles
  geo.ts            game metres <-> UTM 29N <-> WGS84 and Web Mercator tile maths
  compare.mjs       Sobel-edge / luma comparison primitives (browser + unit-tested)
  budgets.json      scaffold floors and the unevaluated M5 target
  *.test.ts         Vitest coverage for tile maths and comparison primitives
```

Both CLIs run on Node's built-in TypeScript type stripping (Node 22.18+, this workspace uses Node 24)
because `topdown.mjs` imports `geo.ts` and the contract origin. They have no extra runtime dependency.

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
node tools/perf/budget.mjs --seconds 30 --strict
```

Outputs `test-results/perf/budget.json` and `test-results/perf/budget.md`. The tool boots headless
Chromium, records Resource Timing transfer bytes, page-reported ready time, then drives the scaffold
in a `W + D` circle and samples the overlay once per second.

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
| Real geodata / M1 route        | —                                                                                      | **Pending** W01/W02/W03/W04 integration                               |

`budgets.json` holds Phase 0 **scaffold floors** (liveness, not milestone targets) and the M5 target.
The M5 target is marked `evaluated: false` and never used to pass or fail a software-rendered run.
`--strict` exits non-zero if a scaffold floor fails.

### Phase 0 baseline, 2026-12-10

Production preview, 1280×720, headless Chromium:

| Metric                     | Value                                               |
| -------------------------- | --------------------------------------------------- |
| Cold start to ready        | 0.7–1.1 s across two runs                           |
| Initial transfer           | 1.71 MB compressed (4.65 MB decoded)                |
| FPS (2 s post-boot window) | 20–24                                               |
| Route (20 s circle)        | 329 m, 24.4 fps average, 17 fps min                 |
| Draw calls / triangles     | 9 / 828 per frame while driving (10 / 1140 on foot) |
| JS heap                    | 14 MB                                               |
| Renderer                   | SwiftShader (CPU)                                   |

This is the **synthetic Phase 0 fixture** on a **software rasterizer**. Draw calls and triangles are
honest, but the fps figure is not comparable to a 2020 laptop GPU and says nothing about M5.

## Top-down OSM comparison

```sh
node tools/perf/topdown.mjs                       # blocked until the capture hook exists
node tools/perf/topdown.mjs --bounds -300,-500,300,100 --zoom 17 --size 1024
node tools/perf/topdown.mjs --self-test           # exercise the compare pipeline on a filtered OSM copy
```

The harness converts the game-space box to UTM 29N/WGS84 using the contract origin, fetches the
matching `tile.openstreetmap.org` PNG tiles (cached under `.cache/osm-tiles`, never committed,
User-Agent identifies the harness), and stitches them in Chromium. It then calls:

```js
window.__lisboaQA.captureTopDown({ minX, minZ, maxX, maxZ }, { size });
```

which must return a north-up, orthographic, HUD-free PNG data URL with exactly that box. Exit codes:
`0` for `blocked` (expected before integration), `1` for hard errors or `--require-capture` without
a comparison.

Outputs: `osm.png`, `game-topdown.png`, `diff.png`, `report.json`, `report.md`. Metrics are
exploratory:

- **Edge IoU** — overlap of Sobel edge masks between the game capture and OSM raster.
- **Luma correlation** — Pearson correlation of luminance.
- **Mean absolute luma difference** — 0..255.

A provisional edge-IoU target of 0.3 is printed but not enforced. These numbers compare a stylized
game map with OSM cartography under different projections (Web Mercator vs UTM 29N); they are a
regression aid once the real map lands, not a geo-referencing guarantee. Tile data is
© OpenStreetMap contributors, ODbL 1.0.

`--self-test` compares a filtered copy of the OSM sheet with itself and reports `status: self-test`,
which exercises capture/compare/diff without pretending to be a game result.

## Integration requests

W15 needs these lead-owned changes; it edits none of them:

1. `#game[data-world="real"]` or `window.__lisboaQA.world = "real"` when real geodata is streamed.
2. `#game[data-map="ready"]`, route JSON at `#game[data-route]` or `window.__lisboaQA.map.route`
   (`{ points, distanceM }`), optional `#minimap`.
3. `window.__lisboaQA.captureTopDown(bounds, { size })` as above.

See `tests/e2e/README.md` for the gated Playwright checks and the exact test expectations.
