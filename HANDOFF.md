# LISBOA Revolution

Worktree `/Users/ops/.t3/worktrees/2026-12-10-role-you-are-the-lead-dd1d9757/lisboa-revolution-r26`  
Branch `overnight/gta-lisbon-dec13-r26-revolution`  
Base `overnight/gta-lisbon-dec13-r25` at `13a5a4c`  
carry-over: none pending

## Previously done (V0 to V11)

The visual overhaul added fixed views, comparison and blessing tools, shader prewarming,
cascades, colour grading, luminance adaptation, design tokens, bundled fonts and teleport stress checks.
Later commits refined car panels, foliage cards, stone wear and player-facing HUD captures.
See [the earlier handoff](docs/handoff-gta-lisbon.md) and `git log --oneline 280001f..13a5a4c`.

## Phase ledger

| Phase | Scope                      | Status      |
| ----- | -------------------------- | ----------- |
| R0    | Metrics and baselines      | in progress |
| R1    | GPU profiler               | in progress |
| R2    | Graphics settings          | in progress |
| R3    | Lighting                   | in progress |
| R4    | Shadows                    | in progress |
| R5    | Sky and weather            | todo        |
| R6    | Tagus                      | todo        |
| R7    | Materials                  | todo        |
| R8    | Architecture and LOD       | todo        |
| R9    | Vegetation                 | todo        |
| R10   | People                     | todo        |
| R11   | Vehicles and trams         | todo        |
| R12   | Post processing            | todo        |
| R13   | Camera                     | todo        |
| R14   | Streaming and warm-up      | todo        |
| R15   | UI                         | todo        |
| R16   | Accessibility              | todo        |
| R17   | Regression gates and soaks | todo        |
| R18   | Final review and book      | todo        |

## R0 · 2026-12-13

Base 13a5a4c, Apple M4 (`sysctl -n machdep.cpu.brand_string`), Node v24.19.0
(`node -v`). Local checks without browser, viewport or preset. APFS-cloned both
generated packs per the earlier handoff and ran `npm ci --no-audit --no-fund`.
`npm run build` reported a Vite build of 3.54 s, index JS 113.12 kB (41.46 kB gzip).
`npm test` reported 1,106 passed, one skipped and two failures. Both hatchback
checks measured 6,404 triangles against a strict limit below 5,000.

### R0 measurement and view work

Local commits fad0afb through 5a7779a and the later camera corrections.
The capture reports now give the elapsed interval and frame count, a single
FPS, p50/p95/p99/max, slow-frame counts, scene/post counters and fatal texture
checks. See tools/visual/capture.mjs, tools/perf/overlay.js and
src/rendering/frame-counts.ts. The pre-existing ferry-wake fix is present.
The original vehicle cost tests pass with a hollow tyre, open brake area and
front-only projector details. Their limit is unchanged.

The first High sweep used the R0.6 production bundle at 5a7779a (built from
the same runtime before the documentation commit), Apple M4, Chromium
159.0.8154.6 ANGLE Metal, 1920×1080 at DPR 1. Command under localGame:
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r0/high --preset=high`.
All 68 views returned, zero browser errors and zero reported texture issues.
`npm run perf:validate-capture -- .cache/r0/high/capture.json` failed on 32
views. The rear and three-quarter views overlap a separate GPU probe and
must be remeasured. See docs/perf/r0-high-audit.json and the high-contact
sheet under docs/screenshots/rev/R0/baseline. Do not bless this exploratory
run. The camera fixes are described in docs/qa/visual-bugs.md.

### R0 Low audit · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, Low 1440×900 DPR 1.
Production snapshot 5a7779a with 7f8e24b capture tooling under localGame.
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r0/low --preset=low`
returned 68 views without a browser error or texture issue. See
docs/perf/r0-low-audit.json. The command
`npm run perf:validate-capture -- .cache/r0/low/capture.json` rejected
Praça at 849,076 triangles per frame and mission-card at 266.7 ms max.
The latter overlapped high machine load. Neither result is excluded.
Incorrect subjects are logged in docs/qa/visual-bugs.md.

## R1–R3 implementation notes · 2026-12-13

The profiling and graphics changes are under test while the original
production snapshot is being measured. The timer pool in src/rendering/gpu-timer.ts
samples independent totals because subpass intervals on Metal can overlap.
tools/perf/profile-report.mjs checks for hardware samples. The benchmark,
preset migration and scaling controller live under src/game. The latest
lighting work uses src/game/eye-adaptation.ts, src/rendering/sky-irradiance.ts
and src/rendering/indirect-occlusion.ts. Per-preset GPU measurements and
image comparison remain open. No phase is signed off.

## R3 · 2026-12-13 · Initial light samples

`node tools/visual/light-audit.mjs .cache/r0/high` on the 5a7779a High audit,
Apple M4, Chromium 159.0.8154.6 ANGLE Metal, 1920×1080.
docs/perf/r0-light-audit.json stores the fixed crops and raw measurements.
The original claim that every scene started below 2:1 does not hold for
linearized display luminance. Rua Augusta measured 23.39:1 across its paving.
The Praça paving and shaded arcade reveal differed by 2.02 EV. Graça
measured 1.64:1. Alfama's 2.83:1 is provisional because only a narrow sliver
of shade is visible at the verge. There is no broad paving shadow there to
use as a control. These are diagnostic samples, not acceptance results.

### R0 Medium audit · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, Medium 1440×900 DPR 1,
runtime 5a7779a and rig 40998f3 under localGame.
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r0/medium --preset=medium`
captured 68 views without a browser error or texture issue.
`npm run perf:validate-capture -- .cache/r0/medium/capture.json` rejected
hud-driving at 100 ms maximum. See docs/perf/r0-medium-audit.json. The
pursuit radar remained over the scene captures.

### R0 Ultra audit · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, Ultra 2560×1440 DPR 1,
runtime 5a7779a with d3121ef capture script under localGame.
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/r0/ultra --preset=ultra`
captured 68 views without a browser error or texture issue. All 59 active
3D views failed `npm run perf:validate-capture -- .cache/r0/ultra/capture.json`.
See docs/perf/r0-ultra-audit.json. Machine load was elevated during this
run. The data are retained and have not been blessed as regression fixtures.
