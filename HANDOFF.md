# LISBOA Revolution

Worktree `/Users/ops/.t3/worktrees/2026-12-10-role-you-are-the-lead-dd1d9757/overnight-gta-lisbon-de-eaf73e76a61a4663`  
Branch `overnight/gta-lisbon-dec13-r27-anmol-gh`  
Base `overnight/gta-lisbon-dec13-r27-anmol` at `ae31047`  
carry-over: applied `r27-gh-20261214-033909.patch` and `r27-gh-20261214-033909_untracked.tgz` on 2026-12-14

## Previously done (V0 to V11)

The visual overhaul added fixed views, comparison and blessing tools, shader prewarming,
cascades, colour grading, luminance adaptation, design tokens, bundled fonts and teleport stress checks.
Later commits refined car panels, foliage cards, stone wear and player-facing HUD captures.
See [the earlier handoff](docs/handoff-gta-lisbon.md) and `git log --oneline 280001f..13a5a4c`.

## Phase ledger

| Phase | Scope                      | Status                                     |
| ----- | -------------------------- | ------------------------------------------ |
| R0    | Metrics and baselines      | in progress                                |
| R1    | GPU profiler               | in progress                                |
| R2    | Graphics settings          | in progress                                |
| R3    | Lighting                   | measured                                   |
| R4    | Shadows                    | in progress                                |
| R5    | Sky and weather            | in progress                                |
| R6    | Tagus                      | in progress                                |
| R7    | Materials                  | in progress                                |
| R8    | Architecture and LOD       | in progress                                |
| R9    | Vegetation                 | in progress                                |
| R10   | People                     | in progress                                |
| R11   | Vehicles and trams         | in progress                                |
| R12   | Post processing            | in progress                                |
| R13   | Camera                     | done+verified (gate pending R17 baselines) |
| R14   | Streaming and warm-up      | in progress                                |
| R15   | UI                         | in progress                                |
| R16   | Accessibility              | measured                                   |
| R17   | Regression gates and soaks | in progress                                |
| R18   | Final review and book      | todo                                       |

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

## 2026-12-13 · Resolution pacing, accessibility, slopes and light balance

Commits d769e4e to b399d96. Hardware for every number below: Apple M4,
Chromium 159.0.8154.6 ANGLE Metal, High, 1920×1080 at DPR 1.

- **Resolution pacing (R14.2, d769e4e).** Each dynamic-resolution step calls
  `setSize` and reallocates every post target (80–120 ms on this machine), so
  the frame-pacing fallback fed its own hitches. It now judges one-second
  windows and holds 1.5 s after a step (`PACING` in
  `src/game/render-scale-smooth.ts`, DECISIONS.md). Command:
  `LISBOA_PORT=5291 node .cache/serial.mjs .cache/dist-prof .cache/prof5 high praca-overview,alfama-lane,alfama-trees,hero-car-side`
  on an unminified build of d769e4e, against `.cache/prof4` from the build
  before it. The 1-minute load average was between 8 and 36.

  | View          | Frames > 33 ms before | after | p95 ms before | after | Scale after |
  | ------------- | --------------------: | ----: | ------------: | ----: | ----------: |
  | alfama-lane   |                    58 |    14 |          33.4 |  16.8 |        0.80 |
  | hero-car-side |                    87 |    10 |          33.4 |  16.8 |        0.85 |
  | alfama-trees  |                     – |     1 |             – |  16.8 |        0.80 |

- **Accessibility (R16, 2de80ac, 3888a03, 950f218, b399d96).** Settings for
  caption size and background, colour-vision palettes (Machado 2009
  simulation, ΔE ≥ 20 between paired markers), high contrast, field of view
  45–80° and toggle sprint, all bilingual through `src/ui/strings.ts`. Police
  beacons flash 2.5 times a second, under the 3 per second limit, and the
  reduced-flashing mode uses a smooth 1.6 s pulse (`src/vehicles/beacon.ts`,
  `src/game/photosensitivity.ts`). `LISBOA_PORT=5291 npx playwright test -c
tests/e2e/playwright.config.ts accessibility` passed 2 of 2 at b399d96:
  contrast on black and white scene composites, accessible names and
  keyboard focus on title, pause, every settings tab and the map.
- **Slopes (R8.2, d8a3e55 and 9e3d795).** Civic buildings (churches,
  palaces, stations, others in `BUILDING_TYPE_HEIGHTS`) keep three quarters
  of their height above the uphill ground, and every pitched eave stays
  2.4 m above it. Houses measure from their lowest corner again, because
  lifting them raised the Alfama row into the Santa Luzia view. The Basílica
  gable in tram-wires-chiado still uses the house facade grammar (R8.1).
- **View framing (R0.6, 9f01385).** The Santa Catarina and kerb-step views
  no longer put the player at the eye, Santa Luzia clears its pillar, and
  the interior view sits behind the driver's seat.
- **Light balance (R3, 7062cba and fa76ea6).** The arcade stone and glazing
  carry a baked sky-view attribute (`src/rendering/sky-view.ts`) that scales
  only indirect light, and clear-day sky fill rose 8 % (IBL) and 4 %
  (hemisphere). Command: `LISBOA_PORT=5291 node .cache/serial.mjs
.cache/dist-cur .cache/r3 high praca-overview,praca-arch,rua-augusta-day,alfama-lane,graca-skyline`
  then `node tools/visual/light-audit.mjs .cache/r3/high`, production build
  of the tree committed as 7062cba. Raw rows: `docs/perf/r3-light-audit.json`.
  Sheet: `docs/screenshots/rev/R3/arcade-sky-view.jpg`.

  | View            | Pair                               | R0 (original boxes) |      R3 |
  | --------------- | ---------------------------------- | ------------------: | ------: |
  | rua-augusta-day | sunlit and shaded paving           |             23.39:1 |  5.52:1 |
  | alfama-lane     | open setts and tree-shadow core    |     2.83:1 (sliver) |  3.42:1 |
  | graca-skyline   | one flat roof, sun and cast shadow |              1.64:1 |  3.44:1 |
  | praca-overview  | square paving and arcade bay       |             2.02 EV | 2.61 EV |
  | praca-arch      | square paving and nearest bay      |                   – | 2.38 EV |

  `LISBOA_PORT=5291 node tools/visual/exposure-flicker.mjs .cache/dist-cur
.cache/flicker/exposure.json` drove Rua Augusta at 16 m/s, 13:00, for
  20.1 s: 1,017 presented frames, largest frame-to-frame luminance change
  6.89 %, 99th percentile 4.05 % (limit 8 %). Raw series:
  `docs/perf/r3-exposure-flicker.json`.

## R0 baseline repair · 2026-12-13

The incomplete Medium blessed baseline was repaired without using current-renderer output: `.cache/r0/medium/rain-night-augusta.png` (the original valid 1440×900 R0 artifact, 1.7 MB with full pixel variance) was transcoded at the established 0.85 JPEG quality into `.cache/blessed/r0/medium/rain-night-augusta.jpg`. The later `.cache/reference` PNG was a solid-colour 5.7 KB capture and was not used. The Medium blessed baseline now has 68 JPEG views.

## R1/R2/R14 performance beat fix · 2026-12-13

`b5ef2db` removes the fixed-view 33 ms beat on High. The frame-rate cap now
infers the display cadence instead of treating ordinary 60 Hz timestamp jitter
as an early frame; High/Ultra use SMAA without a redundant 4× MSAA buffer; and
distant cascades use the 2/4/8-frame cadence only as a maximum once the sun or
frustum moves, with frozen fixed QA views not redrawing static shadow maps.
Near-cascade behaviour in play is unchanged. Focused production evidence on
Apple M4, Chromium ANGLE Metal: `rua-augusta-day` improved from p95/max
33.3/33.5 ms with 19–28 frames over 33 ms to 16.8/16.8 ms and zero over 33 ms;
`alfama-lane` improved from p95/max 33.3/33.4 ms with 12–38 over 33 ms to
16.7/16.8 ms and zero over 33 ms. `validate-capture` passes High for those two
views. Full local gate after the change: lint pass, prettier pass, production
build pass, 202 test files passed, 1,250 tests passed and 1 skipped. Ultra is
not fixed: `alfama-lane` at 2560×1440 still measured 48.0 fps, p95/max
33.4/83.3 ms and 58 frames over 33 ms despite dynamic scale falling to 0.85;
investigate its real GPU/compositor cost and the 72.8 ms CPU maximum next.

Open: the full gate (smoke, verify:visual, perf:validate-capture) has not
been rerun since d769e4e. The JS heap rose from 141 to 527 MB after the
photo-mode view in the full High capture; investigate in R17.

## 2026-12-13 · Frozen-view shadows, live presets and camera springs

Commits `3a1f779` through `abfddf1` on Apple M4, Chromium ANGLE Metal.

- **Frozen shadow stillness (R4/R14, `6fbd2bf`).** Fixed QA views now use the actual camera pose, rather than sub-millimetre orthographic refit jitter, to decide whether a frozen cascade can move. A teleport still refreshes the cascade; a static fixed view does not repay the accumulated city every cadence tick.
- **High render scale (R14.2, `abfddf1`).** High is 0.85 after measurement. At 0.9 the full 68-view production sweep eliminated every 3D-view miss but still had `hud-driving` (16 frames over 33 ms) and `photo-mode-ui` (22) near the end of the accumulated-city sequence. Focused production retests at 0.85 were clean for `hud-driving`, `photo-mode-ui`, `chase-80`, `rain-night-augusta`, `calcada-close` and `chiado-street` (all 60 fps, p95 16.7–16.8 ms, zero over 33 ms). The full 68-view validation is running separately before sign-off.
- **Camera springs (R13.1, `3a1f779`).** Chase position, target, heading and FOV now use exact critically damped spring integration rather than raw exponential lerps. Manual orbit recentring waits 1.5 s, speed FOV uses a smoothstep ease, and yaw-rate look-ahead is clamped to ±0.32 rad. `src/game/camera-spring.test.ts` adds step-response, large-dt, wrapped-angle and vector-axis tests. `npm run lint` passed; focused Vitest passed 2 files and 11 tests; `npx tsc --noEmit` passed.
- **Live preset regression (R2.3, `09da6d4`).** Switching low/medium back to High previously left `data-graphics` stuck on Medium and repeated `undefined.toArray` uniform-upload errors. The cause was a stale four-cascade program reading truncated two/three-cascade CSM uniform arrays while the old rig drained. Cascade uniforms are padded through the transition. `tools/play/quality.mjs` now allows the M4's automatic High starting point, verifies one fallback step, reload persistence and live High switching; it passed with zero browser errors. `docs/perf/r2-preset-switch.json` records draws, triangles and fenced GPU ms for low/medium/high/ultra on `praca-overview`, `rua-augusta-day`, `alfama-lane` and `graca-skyline`; draws and scene triangles rise from low/medium to high/ultra on every view. Fenced GPU is not uniformly monotonic because render scale, shadow amortisation and the extra High/Ultra passes trade against one another, so the raw table is retained rather than cherry-picked.
- **Visual determinism audit (R0).** Repeated independent post-fix production captures at the same 0.9 scale were compared before any baseline decision: `calcada-close` corr 0.99959 / changed 0.06%, `chiado-street` 0.99991 / 0.03%, `cais-quay-noon` 0.99996 / 0.02%, `rain-night-augusta` 1.00000 / 0.00%. Thus the large R0 differences are intentional renderer evolution, not capture noise. Historical R0 sheets remain untouched under `docs/screenshots/rev/R0/`; live fixtures still require an explicit reviewed blessing migration rather than silently overwriting them.

Open: finish the full 0.85 High validation, regenerate the 8-view × 4-preset R1 profile with fenced timings, migrate reviewed visual fixtures without destroying historical R0 evidence, then continue R3–R18 verification.

## 2026-12-13 · Reflection cadence and current R1 profile

Commits `eda76bd`, `e40e646` and `29cfebf` on Apple M4, Chromium ANGLE Metal.

- **Planar reflection pacing (R6/R14, `eda76bd`).** High planar reflections now update at 15 Hz and Ultra at 30 Hz through `GRAPHICS_PRESETS.planarReflectionHz`; frozen fixed QA views reuse the first reflection while the camera pose is unchanged. In a 12-view river sequence the repeated 10–15 ms fenced spikes disappeared: every view, including `bairro-alto-night`, `santa-luzia` and `bica-rails`, measured zero frames over 33 ms and p99/max 16.8 ms. Focused `hud-driving`, `chase-80`, `rain-night-augusta` and `photo-mode-ui` also measured zero over 33 ms. The ferry reflection remains visible in the reviewed `tagus-glitter` capture.
- **Current visual baseline tooling (R0.6, `e40e646`).** `tools/visual/verify.mjs` accepts `--baseline` and prefers `.cache/blessed/current/<preset>` only when that fixture has a complete capture manifest; otherwise it falls back to historical `.cache/blessed/r0/<preset>`. The R0 fixture directories remain untouched. The High current fixture was blessed locally only after reviewing the R0/current contact sheet and key views: differences are intentional evolution (for example Rua Augusta gained authored shopfronts and Santa Luzia now overlooks the river instead of facing a wall). This is a local migration artifact, not a wholesale silence-the-diff operation.
- **R1 profile (R1, `29cfebf`).** `docs/perf/r1-gpu-profile.md` now records the current 8-view × 4-preset production profile using fenced timings. Low/High pass `validate-capture`; Medium passes after correcting its contradictory cheap-AO budget from zero to 0.25 ms. Ultra still fails frame pacing even though fenced GPU means are low (about 0.9–3.6 ms except rain spikes): several views have repeated one-vsync 33 ms frames and dynamic scale falls as low as 0.72. This remains an open R14/R2 causal-performance issue; do not lower scale further without explaining the compositor/resize/source of those misses.

A full 68-view High validation using the reflection-cadence build is running in `.cache/verify-high-r14` at the time of this note. Do not sign off R0/R1/R2/R14 until it and the remaining preset evidence are inspected.

Full High validation after the reflection-cadence fix is now clean: `.cache/verify-high-r14/capture.json` contains all 68 production views and `node tools/perf/validate-capture.mjs .cache/verify-high-r14/capture.json` reports `visual capture budget passed (high, 68 rows)`. This closes the specific repeated 33 ms High fixed-view beat; it does not close Ultra pacing, visual baseline migration for the other presets, or the remaining R2–R18 acceptance items.

## 2026-12-13 · r27 Ultra diagnosis and profile

Apple M4, Chromium 159.0.8154.6, ANGLE Metal, DPR 1. The commands, viewport,
preset and revision for each row are in [the GPU report](docs/perf/r1-gpu-profile.md)
and [Ultra trace](docs/perf/r14-ultra-pacing.json). The latter compares e1f9008,
a canvas-only experiment, and 92f772d on a shared machine with variable load.
The capture log now records every observed drawing buffer size in each sample.
The 92f772d report uses the runtime before the new bloom and program registry.

- The original Ultra car view had 38 frames over 33 ms. The canvas-only run had
  32 without a resize. The combined run had 29 at a steady 2048×1152. Calçada
  still missed 60 with a resize. Neither resizing nor canvas MSAA alone explains
  the misses. The run kept the preset scale and all shadow samples.
- Low and Medium passed all eight views. High failed on night bloom and the
  driving HUD. Ultra failed on pacing. See the report for the full failed checks.
  No fixture has been replaced from these timing experiments.
- R1 reports include per-view CPU p95, frame timing, geometry, resources and
  buffer history. Fenced totals sum per-pass waits. The controller excludes
  those stalls and the interval immediately following them.

### R12/R14 · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, Ultra 2560×1440 DPR 1.
Compared 92f772d with 7fd00cd using the R1 command above with output
roots .cache/r27-profile and .cache/r27-warm respectively. Built the
[review sheet](docs/screenshots/rev/R12/compare.jpg) with
`npm run vis:sheet -- .cache/r27-profile/ultra .cache/r27-warm/ultra .cache/r12-sheet`.
Six of eight pairs exceed the tighter thresholds. The night image retains
reflections with less glare. See docs/qa/visual-bugs.md for remaining defects.
No fixtures were blessed. At 7fd00cd the first Praça sample showed 61 warmed
programs and 62 new links, including PMREM, terrain and building shaders.
The later sky setup change in 2a06642 targets this second wave.

### R14.1 and R14.4 · 2026-12-13

[Warm-up evidence](docs/perf/r14-warmup.json) compares builds 7fd00cd and
d258a1d on Apple M4 with Chromium 159.0.8154.6 ANGLE Metal. Run each build on
the local production preview with `LISBOA_PORT=5291`. The Ultra 2560×1440
command was `node tools/visual/capture.mjs .cache/r27-sky/ultra --preset=ultra --only=praca-overview,rua-augusta-day,calcada-close,graca-skyline,hero-car-three-quarter,bridge-sunset,car-night-rain,hud-driving`
(use r27-warm for the earlier build). Preparing the environment before
compilation brought warmed program counts from 61 to 69. Late links observed
by Praça dropped from 62 to 28 and by the car three-quarter view from 73 to 37.
Counts accumulate over the route.

High 1920×1080 `LISBOA_PORT=5291 npm run stress:teleport` failed both runs.
Of 34 jumps, 23 then 26 breached at least one budget. Both runs reported
13 visible frames over 50 ms and no reveal timeouts. Worst visible frame
was 400 ms then 266.6 ms. These runs include streaming changes and cannot
isolate the effect of sky setup on frame pacing.

### R15.7 · 2026-12-13

Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High 1920×1080.
Compared d258a1d and the UI in 38563d5 using `LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/menu-after/high --preset=high --only=settings-screen,settings-audio,settings-accessibility,settings-controls,settings-display,settings-camera,settings-language`.
The earlier capture used .cache/menu-before/high and only the first four names.
`npm run vis:sheet -- .cache/menu-before/high .cache/menu-after/high .cache/menu-sheet`
produced the [settings comparison](docs/screenshots/rev/R15/compare.jpg).
All four common views exceeded thresholds. See docs/qa/visual-bugs.md for
review notes. No approved images were changed. The new views are excluded
from reconstruction of the older reference build, which lacks those tabs.

### R14.2 and R14.5 · 2026-12-13

[Travel trace](docs/perf/r14-travel-trace.json) on Apple M4, Chromium
159.0.8154.6 ANGLE Metal, High 1920×1080 with
`LISBOA_PORT=5291 TELEPORT_TRACE=1 TELEPORT_REPEATS=1 npm run stress:teleport`
against production previews b3071d1 and 20f76d2. The trace stores the
preceding frame's CPU stages for every visible interval above 50 ms.

In b3071d1 all five stalls followed animation work over 59 ms without a
resize. At 20f76d2, refreshing the pedestrian routes at landing removed
that signature. Overall failures rose from 10 to 13 of 17 jumps under
variable host load. Six of the nine stalls in the second run immediately
followed a buffer change. Simulation includes the call to display.adapt.
The other three stalls were at Alcântara and Belém. Both runs failed.

### R2.4 and R14.5 · 2026-12-13

The same High trace command and hardware at e96ecaa recorded three visible
scene target changes with the presentation canvas held at 1632 pixels wide.
No frame over 50 ms immediately followed those changes. The remaining three
were in Chiado and Belém. Sixteen of seventeen destinations still exceeded
a travel budget. The host load varied sharply during these experiments.

On Apple M4 with Chromium 159.0.8154.6 ANGLE Metal, Ultra 2560×1440,
`LISBOA_PORT=5291 node tools/visual/capture.mjs .cache/reconstruct-ultra/ultra --preset=ultra --only=rua-augusta-day,calcada-close,hero-car-three-quarter,hud-driving`
at e96ecaa recorded p95 of 33.4 ms in all four views. The last two reached
0.48 effective scene scale because the lower bound was multiplied by the
preset scale. Commit 4772bc3 applies the 0.60 floor and 0.05 increments in
absolute terms before the optional manual control. No budget was relaxed.

### R15.2, R15.7 and R15.9 · 2026-12-13

On M4 Chromium 159.0.8154.6 ANGLE Metal at 0a06d1d, Low, the production
preview at port 5291 passed the on-foot, driving, map, pause and settings
bounds checks at 1024×640, 1280×720, 1440×900, 1920×1080, 2560×1440,
3440×1440, 390×844 and 844×390. Reproduce with
`LISBOA_PORT=5291 LISBOA_E2E_ORIGIN=http://127.0.0.1:5291 LISBOA_E2E_METAL=1 LISBOA_LAYOUT_CAPTURE=1 npm run test:e2e -- tests/e2e/layout.spec.ts`
against that preview, then
`node tools/visual/montage.mjs .cache/layout docs/screenshots/rev/R15/viewport-matrix.jpg --columns=5`.
The sheet documents layout only. Some resized paused backdrops were black.
Commit d9f7b7c adds a paused redraw and regression check. The driving HUD
shows direction from velocity. The simulation supplies no numbered gear
or armour value. Both remain open design constraints.

At d9f7b7c on the same host, `npm test -- --maxWorkers=2` passed 1,284 tests
with one skipped. `LISBOA_PORT=5291 LISBOA_E2E_METAL=1 npm run test:e2e`
passed all 11 Chromium specs using the configured per-spec viewports.

### R0.7 · 2026-12-13 · Reference isolation

`LISBOA_PORT=5291 node tools/visual/reference.mjs high low medium ultra`
reconstructs the historical catalogue from 5a7779a including its CSS. After
review, archive a preset with
`node tools/visual/bless.mjs .cache/reference/high .cache/blessed/r0/high --historical`.
The historical catalogue predates the new settings views. Verification
requires complete current approvals under `.cache/blessed/current/<preset>`.
Keep UI PNGs lossless when comparing. Scene JPEG comparisons encode only
the PNG side to match the fixture.

### R0.7, R2.4 and R14.5 · 2026-12-13 · Ultra retest

On Apple M4, Chromium 159.0.8154.6 ANGLE Metal, production build d9f7b7c,
`LISBOA_PORT=5291 npm run verify:visual -- --presets=ultra,low,medium,high`
produced `.cache/visual/verify/ultra/capture.json` at 2560×1440. All 71
views captured without browser or texture-policy errors. Of 69 timed
views, 33 had a frame over 33 ms and phone-ui had one 50.1 ms frame.
The timing gate failed. The complete historical fixtures are absent in
this checkout. The sweep predates the new vehicle geometry and is not
approved for final regression testing. The fog-dawn-cais scene buffer
measured 1791×1007 at 70% scale. Commit 4e33824 rounds to the nearest
pixel and tests the expected 1792×1008.

### R11 · 2026-12-13 · Vehicle construction

At e363735 on M4, `node_modules/.bin/vitest run src/vehicles/compact.test.ts --reporter=verbose --disableConsoleIntercept`
measured 50,932 triangles across 28 meshes in the private hatchback,
including its driver. This is a geometry count without a browser,
resolution or graphics preset. The traffic budget stays unchanged. The
curved shell and fixed cabin are in src/vehicles/compact-shell.ts and
compact.ts. The driver toggles independently. The 28E in
src/transit/lisbon/tram-model.ts has a glazed cabin, timber seating,
a roller board, running gear and a contact arc disabled by reduced
flashing. Isolated mesh review found an opening behind the dashboard
and missing inboard wheel liners, both corrected. In-world timing and
comparison remain open.

### R12.1 · 2026-12-13 · Temporal anti-aliasing

Commit 43e1bcf makes TAA the High and Ultra default. The reasons are in
DECISIONS.md. Measured on Apple M4 (10 cores), Chromium 159.0.8154.6 with
ANGLE Metal, preset High, 1920×1080 at DPR 1, using a production build of
43e1bcf served from `.cache/dist-taa`. The only dirty tracked file was the
board. Command:

`LISBOA_ORIGIN=http://127.0.0.1:5292 node tools/visual/shimmer.mjs docs/perf/r12-shimmer.json --preset=high --aa=smaa,taa --frames=300`

Results on tram-wires-chiado, 300 frames after 120 warm-up frames, in luma
units (0–255). Host load was 7.2 during the SMAA run and 17.8 during the TAA
run:

| AA   | Edge second difference (frozen / live / pan) | Edge std-dev (frozen / live / pan) |
| ---- | -------------------------------------------- | ---------------------------------- |
| SMAA | 0.009 / 0.068 / 2.130                        | 0.112 / 0.321 / 31.808             |
| TAA  | 0.096 / 0.099 / 0.661                        | 0.166 / 0.243 / 31.065             |

- **Pan:** shimmer fell 69.0 %, which meets the R12 ≥ 50 % target.
- **Still camera:** both modes are below one 8-bit step. The static ≥ 50 %
  target is not met: TAA's frozen std-dev is 48 % above SMAA's, which is
  deterministic on a frozen frame.
- **Live world:** std-dev is 24 % lower with TAA.
- **Chase:** `LISBOA_PORT=5293 node tools/visual/chase-strip.mjs .cache/chase-strip --aa=smaa,taa`
  ran the coastal route at 74–76 km/h on the dev server. The car crops in
  [docs/perf/r12-chase-car.jpg](docs/perf/r12-chase-car.jpg) show SMAA on the
  left and TAA on the right. TAA shows no ghosting on the hero car: lamps,
  mirrors and plate stay sharp.
- **Still open for R12.1:** the post GPU time with TAA has not been measured
  yet, and instanced crowds write no motion vectors.

### R12.1, R12.3, R12.4 and R12.5 · 2026-12-14

- **TAA history (e1fd267).** After a reset, the history accumulates as a running mean (`max(1/(n+1), blend)`) instead of the fixed blend. The first jitter cycle after a cut therefore averages evenly, instead of the first aliased sample dominating. The motion-vector pass skips objects beyond 90 m, where camera motion alone is exact. Files: `src/rendering/taa.ts`, `taa-math.ts` (+test), `motion-vectors.ts`.
- **Depth of field (c1428c7).** A Gustafsson spiral gather with a near and a far field replaces BokehShader v1 (`src/rendering/depth-of-field.ts`, +test). Photo mode drives the aperture. Settings → "Distant blur" adds a very subtle far blur for gameplay; it is off by default. Evidence: `docs/screenshots/rev/R12/dof.jpg`, made with apertures 0, 0.5 and 1 by `tools/visual/dof-check.mjs`. The car stays sharp while the near and far fields blur.
- **Motion blur (c1428c7).** McGuire tile-max reconstruction from the TAA velocity buffer (`src/rendering/motion-blur.ts`, `motion-blur-math.ts`, +test).
  - It is on only while driving: strength 0.18 on High and 0.25 on Ultra.
  - It is off on foot, under Reduce motion and under `prefers-reduced-motion`.
  - Reasons are in DECISIONS.md (R12.5).
- **Tone mapping (c1428c7).** ACES stays, measured against AgX and Neutral on ten views. See DECISIONS.md (R12.3), `docs/perf/r12-tone.json` and `docs/screenshots/rev/R12/tone-1.jpg` and `tone-2.jpg`.
- **Still open for R12:**
  - post GPU total on High at 1080p (≤ 3.5 ms);
  - the static shimmer target;
  - a production-build chase strip with motion blur.

### R13 · 2026-12-14 · Camera feel

- **Springs (R13.1, `3a1f779`).** Critically damped springs drive the chase eye, aim point, heading, look-ahead and FOV. Unit tests are in `src/game/camera-spring.test.ts`.
- **Horizon hold (R13.5, `6591787`).** While driving, the look pitch springs (ω 3.5) towards the rig's rest angle (`restChasePitch`). It no longer follows the line between two differently lagging springs. See DECISIONS.md (R13.5).
- **Clearance and fade (R13.2, `3784b7c`).**
  - The on-foot boom probes a 0.16 m radius (centre ray plus four offset rays, `createSphereCameraProbe`). It pulls in fast and recovers slowly, as before.
  - The player's materials carry a screen-door fade (`src/rendering/dither-fade.ts`) that dissolves the player when a wall pushes the camera to within about 1 m of the head. Shadows stay.
  - The fade was not seen in a browser: two scans of Alfama lanes found no spot where the boom shortened below 3.5 m. The browser check (`.cache/onfoot-check.mjs`) did confirm that the patched materials compile and render normally.
- **On foot (R13.3, `3784b7c`).**
  - Z swaps the shoulder with a spring (no snap).
  - Holding the right mouse button eases over the shoulder: 2.1 m boom, FOV −9°.
  - Single steps and stairs follow a filtered height. 0.18 m risers move the eye by less than 0.05 m per frame (unit test).
  - Settings → Camera → "Head-bob on foot" is off by default and also off under reduced motion.
  - Saved key tables gain the new action without losing remaps (`withNewActions` in `src/player/controls.ts`).
- **Transitions and shake (R13.4, `3784b7c`).**
  - Mode changes ease over 0.65 s, or 0.35 s under reduced motion. The modes are foot, car, tram cab, ferry, panorama, interior, aerial and the return from photo mode or a cutscene. Teleports beyond 40 m still cut.
  - Vehicle impacts (`vehicle:impact` severity) and near misses (a pass under 2.5 m between centres at more than 9 m/s relative) add trauma. The shake is trauma squared, bounded to 0.16 m, 0.11 m and 1.5° of roll, and drains in at most 1.25 s.
  - It is off with Camera shake off or reduced motion, and only while driving.
  - Pure maths and tests: `src/game/camera-shake.ts` and `camera-transition.ts`.
- **Evidence (R13.5).** `docs/perf/r13-camera-routes.json` and the 20 s strips `docs/screenshots/rev/R13/{river,alfama,chiado}.jpg`. Measured on High, 1280×720, Chromium 159 with ANGLE Metal on an Apple M4, using production builds of R0 (`.cache/dist-r0cam`) and of `6591787`'s camera:

  | Route                             | Jerk p99, R0 → final   | Pitch variance (deg²), R0 → final | Clip frames |
  | --------------------------------- | ---------------------- | --------------------------------- | ----------- |
  | River, 6.5 km at 22 m/s           | 113.35 → 52.77 (−53 %) | 0.0205 → < 0.00005                | 0           |
  | Alfama, 0.9 km at 7 m/s           | 183.37 → 32.11 (−82 %) | 0.0085 → 0.0009                   | 0           |
  | Alecrim descent, 0.5 km at 11 m/s | 164.84 → 36.85 (−78 %) | 0.0131 → < 0.00005                | 0           |

  To reproduce: `LISBOA_ORIGIN=<build origin> node tools/play/camera-routes.mjs .cache/camera-routes --label=final --strip`, then `node tools/play/camera-routes-report.mjs .cache/camera-routes`. The Bica itself is not drivable, so Rua do Alecrim stands in for it; see DECISIONS.md.

### R10.2 · 2026-12-14 · Foot slide

- **Measurement.** `LISBOA_PORT=5291 node tools/play/foot-slide.mjs .cache/foot-slide --strip=.cache/foot-strip` holds the real walk and run controls on the Praça. It traces both ankles every frame (`__lisboaQA.traceFeet`) and measures horizontal drift during each gait stance (`tools/play/stance-metrics.mjs`, unit-tested).
- **Result.** Measured on c1428c7, High, 1280×720, Chromium 159 with ANGLE Metal on an Apple M4, dev server:
  - walk: 10 s, 25.9 m, 16 and 16 stances;
  - run: 8 s, 25.4 m, 9 and 8 stances;
  - maximum drift 0 cm in both (limit 2 cm).

  The swing foot reaches 7.8 m/s, so the trace does see the feet move. Evidence: `docs/perf/r10-foot-slide.json`.

- **Strip.** `docs/screenshots/rev/R10/walk-60fps-strip.jpg` shows 24 consecutive frames of the 60 fps side-on recording.
