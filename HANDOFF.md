# LISBOA visual overhaul handoff

**Important status:** this branch is a substantial, verified visual-overhaul increment, but it is **not the complete eleven-phase brief**. It must not be represented as finished. The work is clean, local and usable as the next base.

## Branch and verification

- Base tip: `280001f` (`overnight/gta-lisbon-dec12-r20`)
- Branch: `overnight/gta-lisbon-visual-overhaul-dec12`
- Commit before this handoff: `668f8e8` (`V3 Rebalance authored limestone pavement`)
- Local-only branch; nothing was pushed.
- Final full gate run before `668f8e8`: `npm run lint`, `npm run format:check`, `npm run build`, `npm test` all passed.
- Final measured unit suite: **1084 passing tests in 161 test files**, zero failures.
- Hardware/context for visual measurements: Apple M4, Chromium on ANGLE Metal, 1920×1080 fixed captures, hardware acceleration enabled.

## Committed work by area

### Phase 0 — tooling, determinism and baselines

- Added port-aware local tooling and `LISBOA_PORT`/`LISBOA_HOST` plumbing so verification does not use the owner's port 5173.
- Added `tools/visual/` fixed-view capture, comparison, blessing, contact-sheet and verification tooling.
- Added deterministic visual capture hooks and blessed baselines under `docs/screenshots/v0/baseline/`.
- Added baseline metrics in `docs/perf/v0-baseline-{fast,balanced,cinematic}.json`.
- `npm run verify:visual` exists and builds, starts a free-port server, captures the fixed views on Fast/Balanced/Cinematic and compares against the blessed baselines.
- Added unit coverage for image-diff maths, dynamic-resolution contracts, cascade contracts, texture policy and procedural noise.

### Phase 1 — renderer, colour and anti-aliasing

- Reworked colour grading into data-driven uniforms and pure TypeScript reference maths.
- Added named looks: Lisboa, Natural, Golden and Noir night.
- Added adaptive exposure/eye-adaptation infrastructure using a luminance probe.
- Added anti-aliasing to the Fast rendering path instead of leaving it unfiltered.
- Added smoother dynamic-resolution control contracts.
- Added live render-scale and brightness controls.
- Added persistent, bilingual colour-look selection in settings.

Measured after these changes on selected fixed views: Praça/Baixa captures generally held about 60 average fps with p99 frame time around 16.8 ms on the M4 at 1920×1080. These are selected-view measurements, not a final citywide performance proof.

### Phase 2 — lighting, shadows and sky light

- Stabilised sun shadow placement and light-space focus; texel snapping is present in `src/world/env/environment.ts`.
- Added sky-light reflection infrastructure.
- Replaced the static city environment reflection with a quantized, time-, sun- and weather-aware PMREM sky reflection (`src/stubs/lisbon-reflections.ts`).
- Added pure tests for sunward response, cloud dimming and restrained night skyglow.
- Validated day, golden-hour and night captures at 60 average fps, p99 about 16.8 ms, with no browser errors in the selected capture set.

**Not complete:** true cascaded shadow rendering, cascade blending, per-cascade update cadence, PCSS/VSM, complete cloud-shadow coupling and full night sign/headlight lighting remain unimplemented.

### Phase 3 — materials

- Added deterministic procedural material noise and procedural facade, roof-tile and stone textures.
- Corrected limestone paving response twice, including the authored calçada overlay albedo.
- Central texture sampling-policy work exists.

**Not complete:** the full PBR audit, complete calçada/asphalt/azulejo/plaster texture factory, world-space UV audit, anisotropy pass and texture-memory report remain incomplete. Paving is improved but still bright limestone in direct sun.

### Phase 4 — geometry and vegetation

- Broadleaf street trees were reworked toward drier olive foliage and more layered, continuous crowns.
- Alfama validation held 60 fps in the successful capture and roughly 399k triangles in the fixed view.

**Not complete:** trees still read somewhat stylised/clumped in close review. Buildings, people, hero vehicles, water reflections, props and close-up geometry remain substantially unworked in this branch.

### Phase 5 — atmosphere

- Parallel procedural cirrus bands were broken up and reduced to intermittent wisps. The fixed Alfama view no longer shows the obvious global diagonal stripes.

**Not complete:** height fog/aerial perspective, physically motivated bloom, photo-mode depth of field, motion blur, per-pass GPU timings and most post-processing fusion remain unimplemented.

### Phases 6 and 7 — camera and streaming

No meaningful implementation work was completed in this increment. Real driving-route chase-camera validation, teleport stress, cross-fading LOD, shader prewarm and allocation audits remain open.

### Phase 8 — graphics settings

- Added opt-in Ultra quality plumbing.
- Kept Ultra bloom aligned with the high tier.
- Added live render-scale and brightness settings.
- Exposed the photographic colour looks.
- `src/game/graphics-presets.ts` contains a typed Low/Medium/High/Ultra/Auto/Custom contract.

**Not complete:** the detailed preset table is not fully integrated into runtime rendering, streaming, shadows, crowd/traffic density, texture quality or frame-rate caps. Auto benchmark and full Custom settings behaviour are incomplete.

### Phase 9 — UI and typography

- Added Lisbon design tokens, original SVG icon sprite work and bundled self-hosted Fraunces/Inter fonts.
- Applied the initial Lisbon design system and bilingual loading guidance.
- Compacted the contextual HUD on small screens.
- Added fading stale control hints.
- Expanded live performance diagnostics.
- Font licensing/documentation was updated in `ASSETS.md`.

**Not complete:** the complete ground-up redesign of every menu, map, phone, HUD element, accessibility state, touch control and ten-viewport validation matrix remains unfinished. Legacy CSS cascade may still contain old rules.

### Phase 10 — regression and tooling hardening

- Visual regression tooling exists and unit tests pass.
- Performance overlay diagnostics were expanded.

**Not complete:** final baseline re-blessing, full report generation, port-safe complete e2e expansion, noise-floor measurement and documentation pass remain incomplete.

## Measurements that were actually observed

Selected fixed captures on the M4 Metal Chromium path:

| Capture                                      | Preset         | Result                                                                              |
| -------------------------------------------- | -------------- | ----------------------------------------------------------------------------------- |
| `praca-overview`                             | cinematic/high | about 60 avg fps, p99 about 16.8 ms, about 932k triangles                           |
| `rua-augusta-night`                          | cinematic/high | about 60 avg fps, p99 about 16.8 ms, about 547k triangles                           |
| `golden-hour-praca`                          | cinematic/high | about 60 avg fps, p99 about 16.8 ms, about 947k triangles                           |
| `alfama-lane` after tree work                | cinematic/high | about 60 avg fps in the successful capture, p99 about 16.8 ms, about 399k triangles |
| Ultra `baixa-junction` earlier in the branch | ultra          | about 60 avg fps class behaviour; 84 chunks, 175 draws, about 565k triangles        |

Some later first-view captures showed 33 ms startup frames. They occurred before later views in the same run returned to 60 fps and were treated as startup/ordering noise, not as proof of a regression. This distinction must be checked properly with the teleport/warm-up tools before final release.

## Most important remaining work, ranked

1. Decide whether this branch becomes the new visual baseline; if yes, deliberately capture and bless new baselines, then make `npm run verify:visual` green end-to-end.
2. Implement real cascaded shadows or honestly narrow the shadow-contract scope.
3. Fully integrate `GRAPHICS_PRESETS` into runtime behaviour and settings migration.
4. Complete the UI redesign rather than the current partial design-system application.
5. Rework close-up people, hero vehicles, building depth, water reflections and vegetation silhouettes.
6. Implement height fog/aerial perspective, photo DOF, optional motion blur and pass timing.
7. Validate the chase camera by driving real routes and implement the numeric regression report.
8. Implement LOD cross-fades, teleport warm-up, streaming time-slicing and allocation hygiene.
9. Run the mandatory 30-minute soaks and full-city visual QA; create final before/after sheets.
10. Rewrite this handoff as a completion document only after every phase is actually finished.

## How to review quickly

Open these first:

- `docs/screenshots/v0/baseline-cinematic-contact.jpg` for the original fixed-view baseline.
- `.cache/visual/paving-test/alfama-lane.png` if still present locally for the latest paving/cirrus/tree state.
- `.cache/visual/ibl-test/rua-augusta-night.png` if still present locally for the adaptive night lighting state.
- `src/stubs/lisbon-reflections.ts` and `src/world/env/environment.ts` for dynamic sky lighting.
- `src/ui/design/tokens.css` and `src/ui/design/fonts.css` for the new UI foundation.

The `.cache` images are local evidence and are not committed. Recreate them with `node tools/visual/capture.mjs <out> --preset=cinematic --only=alfama-lane,rua-augusta-night` against a local server.

## Working notes for the next agent

- Do not touch the owner's port 5173. Use `LISBOA_PORT` or the free-port tooling.
- Do not push. Keep commits local.
- Do not edit other worktrees or `main`.
- `.cache/visual-overhaul-state.md` contains detailed continuation notes from the implementation session.
- `docs/qa/visual-bugs.md` predates this branch and should be updated only after fresh QA.
