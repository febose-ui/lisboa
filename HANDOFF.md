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
| R5    | Sky and weather            | in progress |
| R6    | Tagus                      | in progress |
| R7    | Materials                  | in progress |
| R8    | Architecture and LOD       | in progress |
| R9    | Vegetation                 | todo        |
| R10   | People                     | todo        |
| R11   | Vehicles and trams         | todo        |
| R12   | Post processing            | in progress |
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

## R1 profile and calibration · 2026-12-13

See [the GPU report](docs/perf/r1-gpu-profile.md) for the capture commands,
preset sizes and per-view readings on the c528f42 build. All four presets
failed `npm run perf:validate-capture -- .cache/r1/<preset>/capture.json`.
The isolated probe `node tools/perf/query-calibration.mjs` at 6f096ce
shows adjacent GPU queries sharing elapsed time on the Apple M4 with
Chromium 159.0.8154.6 ANGLE Metal. See DECISIONS.md. These intervals
cannot be summed to give a frame time.

## R2–R4 High trial · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High 1920×1080 at DPR 1,
ecc7730. With the production preview on the local port, run
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/fill/high --preset=high --only=praca-overview,rua-augusta-day,alfama-lane,graca-skyline,bridge-sunset,tagus-sunset,night-river,alfama-trees,tree-close`.
See [the raw capture](docs/perf/r3-high-trial.json) and
[the comparison](docs/screenshots/rev/R3/compare.jpg). Dynamic resolution
settled at 1152×648 throughout. All nine maximum frame intervals were
16.8 ms. Independent GPU queries exceeded the budget on each view.

`node tools/visual/light-audit.mjs .cache/fill/high` produced
[these fixed crops](docs/perf/r3-light-trial.json). Rua Augusta improved to
6.12:1, but the arcade dropped to 0.70 EV. The new street-tree shadows now
cover the old Alfama sunlight crop. Keep the original result, then establish
an unobstructed pair before using this measurement for sign-off.

## R5–R7 High trial · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High 1920×1080 DPR 1,
1152×648 internal, 16d20a2. Run
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/river25/high --preset=high --only=santa-luzia,night-river,bridge-sunset,tagus-sunset,car-night-rain`.
[Raw results](docs/perf/r6-high-trial.json) and
[river comparison](docs/screenshots/rev/R6/compare.jpg) show the mirrored
bridge, lit ferry and revised sky. Santa Luzia now overlooks the river.
The untagged roofs there use authored heights, as documented in
src/world/landmarks/lisbon/miradouros.ts. The rain car snapped down the
street. Tooling at 41017bd now anchors its camera to the actual landing.
The [framing check](docs/screenshots/rev/R0-camera/compare.jpg) shows why
the night paint still needs lighting work.

On this build `npm run build` completed the Vite step in 8.87 s.
`npm run lint` and `npm run format:check` passed. `npm test` reported
1,154 passed and one skipped. `LISBOA_PORT=5291 npm run smoke` recorded
442 frames in 30 s without console or page errors in the default fixture.
These checks do not certify the full city or the performance gate.

## 2026-12-13 · Reference reproduction

The full-size regression set lives under `.cache/blessed/r0/<preset>`.
Keep the source of each fixture independent from the current renderer.
Run `LISBOA_PORT=5291 node tools/visual/reference.mjs` to reconstruct
candidates from the original renderer and capture controls. Inspect the
images in `.cache/reference/<preset>` before running
`node tools/visual/bless.mjs .cache/reference/<preset> .cache/blessed/r0/<preset>`
for each approved preset. Verification never creates or replaces fixtures.
The committed sheets are for review only. The original audits remain separate.

## 2026-12-13 · River visibility and repeatability

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High, 1920×1080 at DPR 1,
1152×648 internal. After `npm run build` at e4af476 and 259aaad,
`LISBOA_PORT=5291 node .cache/serial.mjs dist .cache/occ high car-night-rain,rua-augusta-night,bairro-alto-night,night-river,praca-overview`
(output .cache/lights for the earlier run) gave mean draw counts of
319→265, 287→250, 255→201, 155→155 and 356→296 respectively.
The river query avoids hidden mirror renders. GPU totals did not
demonstrate a corresponding improvement. Ferry motion still varied.
At 22a284d, repeating the night river capture with the frozen clock and
`node tools/visual/compare.mjs .cache/tide-pair .cache/tideB/high .cache/tide-diff`
gave luma correlation 0.99347286, mean absolute luma difference 0.67451
and changed fraction 0.000007716. This is a repeatability check only.

## 2026-12-13 · Materials, architecture and presentation trials

The terrain now has a Rossio wave pattern and close-range parallax
(fe0cd5b). Use `--views=tools/visual/rossio.json` with the capture tool.
Stone stair ribbons at deecd1a use named rising paths and retain the
smooth traversal surface. Their tread alignment with walking animation
remains unverified. Grading at 66fb2f0 adds bilingual film toggles. Pacing
at bb1b4cb controls submitted frames. A refresh-only measurement in a
retained menu is identified separately from WebGL throughput.

At 2f1707d, `npm test` on Apple M4 with Node (browser, preset and
resolution inapplicable) reported 1,172 passed and one skipped.
The first full run caught an invalid renderer import from the vehicle
library. Damage puffs now use procedural sprite alpha. At bb1b4cb
`npm run build` on the same host completed the Vite step in 32.89 s,
including 30.7 s preparing output. The entry was 121.48 kB or 44.90 kB
gzipped. This build duration is unrelated to startup time.

## 2026-12-13 · Timer trust, fenced timing, trees and the exposure stall

Commits f426331 to 3bd0074.

- **Timer trust (R2.4, f426331).** ANGLE Metal timer queries report inclusive
  command-buffer spans, so they were driving the High resolution scale down to
  0.6. They no longer feed resolution or preset control. See
  `src/rendering/gpu-timer.ts` (`exclusiveGpuTiming`) and DECISIONS.md.
- **Fenced pass timing (R1.1, 18c7f46 and 9d8b9ba).** `FencedTimer` drains the
  queue at each pass boundary with a one-pixel readback and subtracts an empty
  round trip. `capture.mjs` takes a 60-frame fenced window after the
  frame-time sample whenever the queries are inclusive.
- **R0 baselines (08012ab).** `docs/perf/r0-baseline-*.json` and the four
  contact sheets were rebuilt from the original renderer at 5a7779a.
- **Trees (R9.2, cbfe89b).** A new bark and foliage atlas, alpha-cut spray
  cards around a lit crown volume, and foliage wind. See
  `docs/screenshots/rev/R9/compare.jpg`.
- **CPU profiles (R1.2, 43b72bf).** `capture.mjs --cpu-profile=<ms>` writes
  `<view>.cpuprofile`. Summarise one with
  `node tools/perf/cpu-hotspots.mjs <file> --top=N`.
- **Exposure stall (R14.1, 3bd0074).** The profiles showed `getBufferSubData`
  at 13.3–13.7 % of main-thread samples. Its only caller was the luminance
  readback, and each call stalled 37–44 ms (median) about every 325 ms.
  Exposure now adapts on the GPU in a one-pixel ping-pong target, and the
  graded output samples it before the tone curve. Nothing is read back.

Measurement: Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High, 1920×1080,
DPR 1. Unminified build of the tree (`npx vite build --minify false --outDir
.cache/dist-prof`), run with `LISBOA_PORT=5291 node .cache/serial.mjs
.cache/dist-prof .cache/prof2 high praca-overview,alfama-lane --cpu-profile=4000`.
The 1-minute load average was 7.1 after. Before is the same command on
cbfe89b.

| View           | Commit  | p95 ms | p99 ms | >33 ms frames | Render scale | CPU work p95 ms | getBufferSubData |
| -------------- | ------- | -----: | -----: | ------------: | -----------: | --------------: | ---------------: |
| praca-overview | cbfe89b |   50.0 |   66.7 |            84 |         0.75 |            15.8 |           13.7 % |
| praca-overview | 3bd0074 |   33.3 |   33.4 |            16 |         1.00 |             4.3 |             none |
| alfama-lane    | cbfe89b |   50.0 |   66.8 |            83 |         0.75 |            15.3 |           13.3 % |
| alfama-lane    | 3bd0074 |   33.3 |   33.4 |            38 |         1.00 |             6.5 |             none |

Mean frame luminance moved from 151.4 to 156.3 (praca) and from 134.3 to
133.7 (alfama), so the exposure is equivalent. The main thread is now
73–78 % idle. The remaining 33 ms frames are therefore not caused by
main-thread JavaScript; the next step is to look at GPU and compositor pacing.
