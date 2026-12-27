# LISBOA agent board

## Active claims

| Owner | Time | Scope |
| --- | --- | --- |
| Swarm lead | 2026-12-27 06:41 | `lisboa/swarm-20261227` and `swarm/*` only: road seams, long-distance bridge and Cristo Rei models, lighter landmark models in Blender, soak checks, map loader, radar and settings. Not the six art assignments of 2026-12-26 21:19 |
| Cloud continuation lead | 2026-12-26 08:45 | Whole game on `lisboa/continue-20261226` only: simulation, visuals, Blender source and exports, QA, tooling and documentation |
| Revolution lead r27-gh | 2026-12-14 03:43 | r27-gh worktree only, rendering, UI, camera, QA, tooling (play, perf, visual) and documentation |
| Revolution lead r26 | 2026-12-13 09:35 | r26 only, rendering, UI, camera, QA, tooling and documentation |
| Visual overhaul lead (`overnight/gta-lisbon-dec13-r25`) | 2026-12-13 07:45 | this worktree only, rendering, graphics, UI, visual QA, tooling and docs |
| Overnight lead (R20) | 2026-12-12 20:24 | R20 only, carry, visuals, gameplay, QA and docs |
| One-shot lead (overnight/gta-lisbon-oneshot-20261212) | 2026-12-12 19:48 | whole game, release pass |
| Overnight lead (R16) | 2026-12-12 19:25 | R16 worktree only, R15 carry, F9 art, gameplay, QA, docs |
| Overnight lead (R15, `overnight/gta-lisbon-dec12-r15`) | 2026-12-12 19:02 | R15 worktree only, F9 visual defects, first-twenty-minute game feel, runtime, rendering, gameplay, QA and docs |
| Overnight lead (R14, `overnight/gta-lisbon-dec12-r14`) | 2026-12-12 18:07 | R14 worktree only, F9 polish onward, runtime, rendering, QA and docs |
| Overnight lead (R12, `overnight/gta-lisbon-dec12-r12`) | 2026-12-12 15:47 | R12 worktree only, carry verification, F5 onward, runtime, art, tests, QA and docs |
| Overnight lead (R9, `overnight/gta-lisbon-dec12-r9`) | 2026-12-12 12:57 | R9 worktree only, F1–F9 visual realism, performance, QA and milestone docs |
| Overnight lead (Opus, branch `overnight/gta-lisbon-dec11`) | 2026-12-10 23:16 | Whole worktree on this branch only (G1–G12 gameplay pass); not `main` |
| Overnight lead (R3, `overnight/gta-lisbon-dec11-r3`) | 2026-12-11 01:25 | R3 worktree only, G4–G12 integration, entry point, gameplay, QA and milestone docs |
| Overnight lead (R4, `overnight/gta-lisbon-dec11-r4`) | 2026-12-11 02:20 | R4 worktree, G6 onward, gameplay, entry point, QA and milestone docs |
| Overnight lead (R6, `overnight/gta-lisbon-dec11-r6`) | 2026-12-11 05:47 | R6 worktree only, police consequences integration, gameplay, QA and milestone docs |
| Overnight lead (R7, `overnight/gta-lisbon-dec11-r7`) | 2026-12-11 10:39 | R7 worktree only, C1–C14 review fixes, gameplay, entry point, QA and milestone docs |

## Handoff log

- Continuation lead (2026-12-26 21:19, `lisboa/continue-20261226`): distant traffic retains live lighting at night and in rain. Identical six-car Low framing: 206 to 70 draws at night, 58 by day. Lint, format, build, 1,716/1,716 unit tests in 287 files, 27/27 Chromium, fixture/Lisbon/Bica smokes 571/63/97 frames, zero browser errors. Full Low soak on the preceding revision failed; repeat after integration. Six isolated art assignments from 21:19: private compact; trees; façades including Lisbon style and stonework; protagonists; commercial vehicles; civilian and taxi shells. Lead retains integration, street geometry, performance and documentation.
- Continuation lead (2026-12-26 19:27, `lisboa/continue-20261226`): corrected QA driver projection and braking. Both 6.55 km directions stopped within 1.30 m of the final centre in the closed-road fixed-step browser diagnostic. No change to driver controls or wall-clock gates. Lint, format, build, 1,710/1,710 unit tests in 287 files, 27/27 Chromium, smoke fixture/Lisbon/Bica 462/48/79 frames, no browser errors. Still investigating the long soak, map cost and visible kerb gaps.

- Continuation lead (2026-12-26 18:06, `lisboa/continue-20261226`): held physics and rendering while replacing the old street, finished staged sites under cover, fixed stale pursuit and QA transit state. The hatchback stayed by the player on return instead of being moved 55 m by recovery. Glória sampled both grades exactly. Lint/format/build, 1,706/1,706 unit cases in 286 files, 27/27 Chromium, fixture/Lisbon/Bica 633/66/104 frames without console or page errors. The extended playthrough improved from 3/6 to 4/6; the tutorial and coastal drive still timed out. High median trip 21.24 → 4.59 s, no remaining sites. Slow frames and soak budget failures on SwiftShader remain open; see STATUS.md.

- Continuation lead (2026-12-26 14:13, `lisboa/continue-20261226`): staged worksite frames behind immediate fences and collision, reused the warm arch sculpt and reduced decoding, GLB and static mesh work. Same cameras and landing points: first Praça landmark refresh 134 → 31.7 ms, largest construction cluster 81.5 → 23.2 ms. All 111,771 paired fence probes agreed. Lint, formatting, build, 1,702/1,702 units in 286 files, 26/26 Chromium cases, smokes 500/48/93 frames with no console or page errors. See STATUS.md for remaining first-load and bridge spikes. Next: extended travel, playthrough and soak, plus stop heights in the transit QA clock.

- Continuation lead (2026-12-26 13:03, `lisboa/continue-20261226`): checked through routes against streamed walls, grades, deck steps and turning space. Drivers keep lanes, brake ahead of bends and steer through short connectors. In ten 90-second Rapier runs per district, 145 vehicles stalled for at least three seconds on the previous build and none on the new one. Live Calhariz and Glória repeat: 591 → 4 stopped samples out of 2,105; the four new cars accelerated away. Lint, formatting, build, 1,694/1,694 units, 26/26 Chromium cases, fixture/Lisbon/Bica 507/51/92 frames with no browser errors. STATUS.md records the added CPU cost. Next: cold streaming, sustained tests and the stale stop height returned by the QA transit clock before placement.

- Continuation lead (2026-12-26 11:40, `lisboa/continue-20261226`): added vehicle part damage, original Blender impact art and audio, puncture physics, police and traffic responses, and garage repairs. Native Chromium tab switching paused and resumed the audio context correctly. Lint, format, build, 1,686/1,686 unit cases and 26/26 Chromium cases passed. Fixture/Lisbon/Bica 394/38/69 frames on SwiftShader, no browser errors. See STATUS.md for comparisons. Next: the reproduced dead-end wall strike at Travessa do Cabral and bus grounding on the Avenida slope, then cold streaming and sustained runs.

- Cloud lead (2026-12-26 07:34, `lisboa/8h-loop-20261225`): closing the eight-hour branch claim. Checked production Praça and photo mode on Low through Ultra, plus night bridge and ship views. No resource budget misses or browser errors; software-only timing. Verified seven English station labels, audio pause/resume, Travel to Rossio and a HUD-free sepia PNG. Headless freeze did not emit a visibility change, so background tab audio remains unverified. The extended runs and later gameplay passes remain open.

- Cloud lead (2026-12-26 07:22, `lisboa/8h-loop-20261225` through d0f4d75): integrated landmark and audio/UI work with transit and combine. Walked Jerónimos and São Jorge, rode Santa Justa both ways, checked 62/62 barriers, both bridge lanes and 79 sign placements. Reworked docks, lift, room fittings and ball in Blender. Also repaired slow automatic fire, phone and controller bindings, photo exports, river recovery, wheel focus and cancellation while the phone loads. The seven-station offline analyser passed with no clipped samples. Lint, format, build and 1,666 tests passed. Chromium 24/25 on the full run; fixed focus and reran all three touch cases successfully. Fixture/Lisbon/Bica passed 425/44/75 frames on SwiftShader. No skipped tests. Still open: narrow-lane stalls, cold streaming spikes, extended play/soak/teleport and physical GPU measurements. See STATUS.md for scope.

- Cloud lead (2026-12-26 03:12, `lisboa/8h-loop-20261225`): integrated transit through 649b536 with slow-frame timing, corrected pedestrian, rail and camera placement, Bica collision, five original Blender rolling-stock refinements and live LOD. Lint, formatting, build, 1,569 unit tests, 19 Chromium tests and three smokes (447/37/67 frames in 30 s) passed. Inspected 40 day/night model/fallback views, live rides, traffic and three fixed views. Open: some cars on narrow streets stay slow with no AI wait reason before recycling; investigate physical clearance and high deck transitions in the traffic pass. Next: landmark registration, interiors and harbour.

- Cloud lead (2026-12-26 01:09, `lisboa/8h-loop-20261225`): built the 2,132-tile Lisbon pack, fixed pointer capture blocking Pause after weapon draw and slow-frame passenger transit timing. Lint, formatting, build, 1,506 unit tests, 18 Playwright tests and fixture/Lisbon/Bica smokes passed on port 5291. SwiftShader timings are not GPU benchmarks. Next: integrate the transit port.

- Visual overhaul lead (2026-12-13 06:53) continued through `cce5f54`: full unit suite 1090/1090 passed, GPU Lisbon smoke passed 1800 frames/30s with zero errors, near cascade shadow detail tightened, and flat roof membranes weathered. Next judge facade repetition and atmospheric perspective; detailed local notes are in `.cache/visual-overhaul-state.md`.

- One-shot lead (2026-12-12 19:56) recovered R16 portrait work in `b30ba81`. Lint, format, build, 1006 passed plus one skipped and fixture/Lisbon/Bica 570/130/457 passed. Next reconcile Dec 11 unique features against current gameplay before O0.1.

- R16 (2026-12-12 19:33) Applied R15 board and 13-view baseline. Recorded pre-change review, starter map miss and obsolete ferry location in the handoff. Lint, format, build, 1005 tests plus one skip and three smokes passed (Lisbon on Metal). Next is F9.4.

- R14 (2026-12-12 18:13) F9.3 dense night street-light spill: closer supplemental wall brackets, broader warm pools, fixed Rua Augusta evidence at 60 fps. Lint, format, build, 1005 tests plus one skip and three smokes passed. Next: character close-up proportions and driving chase-camera artefacts.

- R14 (2026-12-12 18:07) F9.2 close-up passenger-car sculpture `c8cbe5a`: tapered shells, rear glass, thinner pillars, visible glazing, arch lips, shoulder trim and open-spoke wheels. Lint, format, build, 1005 tests plus one skip and fixture/Lisbon/Bica smokes passed; fixed Cinematic close view held 60 fps with zero browser errors. Next: dense night street-light spill and character close-up proportions.

- R8 (2026-12-12 12:27) E8 realistic visual transformation complete through `33017b2`. Integrated lint, formatting, build and 987/987 unit tests passed. Fixture, Lisbon and Bica smokes recorded 1793/501/1001 frames with zero errors. Apple M4 Cinematic held 60 fps in Praca, Baixa, Alfama and Belem. Next: Cais do Sodre terminal and lower-end GPU validation.

- R8 (2026-12-12 11:29) E8 realistic visual transformation in progress/landed: cinematic lighting, cirrus, facade wear and sunlit glass, denser stonework/grass, detailed pedestrians, irregular trees, aged asphalt and terrain. Lint/build passed; 968/969 full-unit passes plus the corrected pedestrian invariant passed focused. Lisbon smoke passed 490 frames. Continue with full performance/e2e verification.

- R8 (2026-12-12 10:52) E6 Terminal Fluvial de Cacilhas. Integrated checks passed lint, formatting and build. Vitest recorded 969 passed (969). Fixture, Lisbon and Bica recorded 1782/430/795 frames with zero console or page errors. Open the Cais do Sodré terminal and check the north-bank ferry approach.

- R8 (2026-12-12 09:26) E5 Open water at the map edge. Integrated checks passed lint, formatting and build. Vitest recorded 966 passed (966). Fixture, Lisbon and Bica recorded 1727/329/770 frames with zero console or page errors. Open a walking route from the ferry arrival through Cacilhas terminal.

- R8 (2026-12-12 09:17) E4 Quays and bridge checkpoints. Integrated checks passed lint, formatting and build. Vitest recorded 961 passed (961). Fixture, Lisbon and Bica recorded 1302/329/752 frames with zero console or page errors. Repair the false offshore strip in the Tagus rendering without changing the mapped shore.

- R8 (2026-12-12 09:09) E3 Tagus ferry and bow view. Integrated checks passed lint, formatting and build. Vitest recorded 956 passed (956). Fixture, Lisbon and Bica recorded 1732/383/677 frames with zero console or page errors. Separate usable ferry piers from offshore turning points and check boarding in both story arcs.

- R8 (2026-12-12 09:02) E2 Remapped actions in play. Integrated checks passed lint, formatting and build. Vitest recorded 954 passed (954). Fixture, Lisbon and Bica recorded 750/234/831 frames with zero console or page errors. Ferry geometry, motion, and a deck view for the river crossing.

- R8 (2026-12-12 08:55) E1 Shared rails on the 28E. Integrated checks passed lint, formatting and build. Vitest recorded 952 passed (952). Fixture, Lisbon and Bica recorded 865/162/533 frames with zero console or page errors. Check remapped actions on HUD notices, photo jobs and map prompts.

- R8 (2026-12-12 08:55) D4+ Fleet and driving views. Integrated checks passed lint, formatting and build. Vitest recorded 952 passed (952). Fixture, Lisbon and Bica recorded 775/203/582 frames with zero console or page errors. Shared-track tram separation and follow-up checks on input remapping.

- R8 (2026-12-12 08:54) D3+ Belém street life. Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1326/336/955 frames with zero console or page errors. D4 fleet and player vehicle verification.

- R8 (2026-12-12 08:54) D14 Browser playthrough. Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1409/280/449 frames with zero console or page errors. More Belém visitors, the fleet audit and shared-track signalling.

- R8 (2026-12-12 08:54) D13 Offline build and cinematic capture. Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1176/150/307 frames with zero console or page errors. D14 regression checks and the Belém, vehicle and transit follow-ups.

- R8 (2026-12-12 08:37) D12 Controls, captions and accessibility. Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1331/183/497 frames with zero console or page errors. D13 packaging and D14 regression checks.

- R8 (2026-12-12 08:34) D11 The Almada approach. Integrated checks passed lint, formatting and build. Vitest recorded 947 passed (947). Fixture, Lisbon and Bica recorded 1001/354/411 frames with zero console or page errors. D12 controls, production packaging and regression checks.

- R8 (2026-12-12 08:33) D10 Radio and district sound. Integrated checks passed lint, formatting and build. Vitest recorded 949 passed (949). Fixture, Lisbon and Bica recorded 1132/123/516 frames with zero console or page errors. D11 Almada, D12 accessibility, then packaging and the combined playthrough.

- R8 (2026-12-12 08:29) D9 Daylight and weather. Integrated checks passed lint, formatting and build. Vitest recorded 947 passed (947). Fixture, Lisbon and Bica recorded 1643/194/402 frames with zero console or page errors. D10 audio, then the Almada approach and accessibility settings.

- R8 (2026-12-12 08:25) D8 Neighbourhood services. Integrated checks passed lint, formatting and build. Vitest recorded 939 passed (939). Fixture, Lisbon and Bica recorded 1463/435/442 frames with zero console or page errors. D9 weather and D10 sound, then the Almada extension.

- R8 (2026-12-12 08:22) D7 Low Tide and the noticeboard. Integrated checks passed lint, formatting and build. Vitest recorded 936 passed (936). Fixture, Lisbon and Bica recorded 1772/393/894 frames with zero console or page errors. D8 neighbourhood services, then weather and audio.

- R8 (2026-12-12 08:18) D6 Safe landings and first drive. Integrated checks passed lint, formatting and build. Vitest recorded 935 passed (935). Fixture, Lisbon and Bica recorded 1758/358/994 frames with zero console or page errors. D7 story board and replay, followed by D8 shops and vehicle ownership.

- R8 (2026-12-12 08:14) D5 Street life. Integrated checks passed lint, formatting and build. Vitest recorded 914 passed | 1 skipped (915). Fixture, Lisbon and Bica recorded 1799/492/862 frames with zero console or page errors. D6 placement and first drive, then D7 story and D8 neighbourhood services.

- R8 (2026-12-12 01:31) D4 `c90e647`: enclosed cars now have original dashboards, seats and visible driver/passenger figures behind glazing; occupancy toggles correctly for traffic, parked and driven cars; hatchback rear detail and instanced crowd caps added. Hatchback visual 4,552 triangles under budget. 874 unit passes (1 skipped), lint, format, build, 4 E2E passes (2 gated), smokes 1693/506/979 passed. Next D5 street life.

- R8 (2026-12-12 01:06) D3 `5d307b1`: Torre de Belém waterline apron, footings, surveyed stone access bridge and landing; afternoon Belém visitor demand plus shore-aware promenade crowds. Browser QA counted 152 pedestrians in active tiles and 38 in the waterfront rectangle; Belém held 60 fps at Balanced. 872 unit passes (1 skipped), lint, format, build, 4 E2E passes (2 gated), smokes 1774/476/874 passed. Next D4 vehicles and characters.

- R8 (2026-12-12 00:35) D2 `b543c73`: street-light field, wall lanterns, vehicle lamp clusters, beam tuning and tail UV merge fix. Lighting probe 59–60 fps at Balanced in five districts; 867 unit passes (1 skipped), lint, format, build, 4 E2E passes (2 gated), smokes 1800/569/1169 passed. Next D3 Belém.

- R8 (2026-12-11 23:10) C14 `87d4d2a`, D1 camera clearance. Recorded 4,443 frames on Prata, Augusta and Ouro with no obstruction, inside or missed frames. 862 unit passes (1 skipped), 4 E2E passes (2 gated), lint, format, build and smokes 1613/278/684 passed. Next D2 night and sunset.

- R8 (2026-12-11 22:58) C13 `b57d5a1`, C14 split main (2619 → 1003 lines), archived reports, replaced three test-only stubs with production systems. 858 unit passes (1 skipped), 4 E2E passes (2 gated), lint, format, build, smokes 1632/369/406, interiors, jobs, chase, HUD and full polish passed. Next D1 signal at (-60,-250).

- R8 (2026-12-11 22:39) C12 `6de9f64`, C13 automatic graphics, visibility, streaming, ground queries and resource lifetime. Recorded closed-road peak interval 133.3 → 49.9 ms. 30-minute memory check passed after furniture and tram rider fixes. Lint, format, build, 858 unit passes (one skipped), 4 E2E passes (2 gated), three smokes 308/351/700, chase and quality passed. Physical laptop still unmeasured. Next C14.

- R8 (2026-12-11 20:25) took over R7 C12 in place from `728c2ad`. Café, safe house, repaint interiors, stale wanted HUD fix and browser evidence in docs/screenshots/r8. Lint, format, build, 845 unit passes (1 skipped), 4 E2E passes (2 gated), interiors and three smokes (1649/474/965 frames) passed. Next C13 performance.

- R7 C10 `0d291fe`; C11 (2026-12-11 19:09): ten new missions — story chapters "A New Coat" (repaint at Pinturas Martim) and "Fado at Midnight", plus eight jobs (taxi fare from a Rossio rank, tuk-tuk tour from a Sé rank, Avenida sprint, 28E time trial, three-miradouro photo challenge, Alfama azulejo hunt, two deliveries); three more azulejos; traffic avoids every parked game-owned car. Unit playthroughs with save/load per step; `tools/play/jobs.mjs` completes all ten in the real game and they survive save, reload and load (10 completed, €735). Lint, format, build, 837 tests and three smokes passed. Next: C12 interiors. [Handoff](../docs/history/lisbon-r7.md#r7-c11-more-missions-and-side-activities-2026-12-11)
- R7 C9 `76839b7`; C10 (2026-12-11 18:45): district heat (presence and saved notoriety: the Baixa presses, Alfama lets go), line-of-sight escapes (tram rides hide you, calm walkers blend in), three invented repaint garages fitted to real façades (€150, out of sight, heat cleared, new colour), garage blips while wanted; no helicopters or river police (D097). Six pursuit unit tests; `tools/play/chase.mjs` reaches five stars, loses the police in Alfama in 53–62 s and repaints at Oficina do Chafariz. Lint, format, build, 824 tests and three smokes passed. Next: C11 missions. [Handoff](../docs/history/lisbon-r7.md#r7-c10-deeper-crime-and-police-play-2026-12-11)
- R7 C8 `7cfe4da`; C9 (2026-12-11 18:08): Lisbon rhythm by district and hour (rush-hour commuters, Bairro Alto and Cais after midnight), tuk-tuks and delivery scooters with riders, buses only on real bus streets, street musicians in Alfama, Baixa, Chiado, Castelo and Bairro Alto heard through the ambience, gulls along the whole river; fixed zero traffic in Baixa and Chiado (spawn seed on a pedestrian node). 10-minute soak (`tools/play/soak-lisbon.mjs`): 614 s, 8 stops, 0 failures, 0 page errors, 61 fps. Lint, format, build, 805 tests and three smokes passed. Next: C10 pursuit. [Handoff](../docs/history/lisbon-r7.md#r7-c9-living-city-systems-2026-12-11)
- R7 C7 `930c691`; C8 (2026-12-11 15:35): New game starts "Dispatch at Dawn" at once, parks the hatchback at the kerb in front of the north arcade, and five cards teach walk → enter → drive to the radar marker → brake → menus inside the mission (no stars on the first drive). Lint, format, build, 787 tests and three smokes passed. Next: C9–C14. [Handoff](../docs/history/lisbon-r7.md#r7-c8-onboarding-into-the-first-mission-2026-12-11)
- R7 C6 `1aa51ec` + `76af3dd`; C7 (2026-12-11 15:22): the radar paints streamed tiles (blocks, streets by class, parks, river) with car, mission, police and waypoint blips, rim wedges and speed zoom; Missions and sound/radio moved into the pause menu for players (QA keeps panels); remaining flash messages translated. 60 fps at Balanced; lint, format, build, 783 tests and three smokes passed. Next: C8 onboarding (the car starts on the Praça facing the crowd). [Handoff](../docs/history/lisbon-r7.md#r7-c7-hud-cleanup-2026-12-11)
- R7 C5 `b6961c2`; C6 (2026-12-11 15:01): pedestrians walk round every car (traffic, the player's car, Praça parked cars) and scatter for the horn; red-family tops cut to 2 of 16; traffic sweeps its lane against oriented footprints, so it no longer rams a car left across a curving street, and holds its brake when stopped. 60 fps at all four Balanced spots; lint, format, build, 779 unit tests and three smokes passed. Follow-up: gallery floor paved under lifted masses (was default grass), café tables clear of benches and bins; 781 tests and three smokes passed. Next: C7 HUD. [Handoff](../docs/history/lisbon-r7.md#r7-c6-characters-and-reactions-2026-12-11)
- R7 C4 `2e08afd`; C5: real walk-through Praça arcades (wings lifted on `min_height` over a set-back ground floor; arches, soffit, shopfronts, lanterns, pier colliders). 138 tile-clipped courtyard buildings restored (`hole-outside` repair), including both halves of the arch block. Lamp light pools, a floodlit Arco and Belém. 60 fps at Balanced by day and at 22:00; lint, format, build, 773 unit tests and three smokes passed. Next: C6 characters and reactions. [Handoff](../docs/history/lisbon-r7.md#r7-c5-arcades-façades-and-light-2026-12-11)
- R7 C3 `9a8abb9`; C4 landmarks: modelled D. José I statue; castle hill open ground greened from the kerb (residential splat); Castelo plinth, string course and weathering; Santa Justa lattice readable backlit; castle, statue and Santa Justa floodlit at night, and `setNight` is finally wired, so the miradouro lamps light. 60 fps at all four Balanced spots; lint, format, build, 766 unit tests and three smokes passed. Next: C5 (arcades, façades, light, Arco floodlight). [Handoff](../docs/history/lisbon-r7.md#r7-c4-landmarks-at-the-spawn-2026-12-11)
- R7 C2 `8e25e1f` (living Praça) and C3: the Praça's mapped gravel lozenge grid is now drawn as limestone strips, blotchy paving noise is gone, setts stay sharp under anisotropy and an arched course pattern takes over at mid-distance. Miradouro terraces are paved and the tile-seam road spike is fixed. Lint, format, build, 764 unit tests and three smokes passed. Next: C4 landmarks. [Handoff](../docs/history/lisbon-r7.md#r7-c3-ground-and-calçada-readability-2026-12-11)
- R7 C1 `bff0f6b` repaired tile-clipped buildings and the watchdog (0 recoveries over a 1,368 m Praça loop). C2 added the living Praça: a time-of-day crowd (31 people in view at 15:00, against 2 before), pigeons, terraces, stalls, 28 parked cars and taxis, and boats. The Praça held 59 fps at Balanced on M4. Lint, format, build, 762 unit tests and three smokes passed. Next: C3 (the road spike at the z = 0 seam on `way/678975996`) through C8. [Handoff](../docs/history/lisbon-r7.md#r7-c2-a-living-praça-do-comércio-2026-12-11)
- R6 street audit `abfa0b9` fixed exits and walking on elevated decks, rebuilt tree crowns and branches, and reduced the software renderer's cost. The Monsanto views submitted about 13% fewer triangles at 1080p on M4. Lint, formatting, build, 747 unit tests, four browser tests, three smokes and the strict fixture budgets passed. [Handoff and game-canvas captures](../docs/history/lisbon-g1-r6.md#r6-walkable-decks-trees-and-software-rendering-abfa0b9)

- R6 materials `c9f332a` shipped recessed window shading, instanced iron balconies and stonework, smaller limestone setts and mapped grass. The five 1080p M4 views held about 60 fps, and the 371 m drive averaged 59.7 fps with no recoveries. Lint, formatting, build, 746 unit tests, four browser tests, three smokes and the strict fixture budgets passed. [Handoff and game-canvas captures](../docs/history/lisbon-g1-r6.md#r6-street-materials-and-façade-detail-c9f332a)

- R6 frame pacing `629f3ef` shipped the shared Tagus weather rendering, contact shadows, display interpolation, paced tile installation and adaptive hardware scaling. Metal waterfront p99 improved from 33.2 to 16.8 ms at 1080p. A 370 m moving sample averaged 59.9 fps. Lint, formatting, build, 745 unit tests, four browser tests, three smokes and the strict fixture budget passed. See the [handoff](../docs/history/lisbon-g1-r6.md#r6-frame-pacing-and-tagus-rendering-629f3ef) for captures and software measurements.

- R6 visual pass `ceceb97` added the skinned player, revised Lisbon materials, Bica entry and one preview port. Apple M4 at 1080p reached 60 fps in all four samples with about 12% fewer triangles overall. Lint, formatting, build, 739 unit tests, four browser tests, three smokes and the first-delivery playthrough passed. See the [handoff](../docs/history/lisbon-g1-r6.md#r6-visual-and-performance-pass-ceceb97) for screenshots, skips and remaining hardware verification.

- Overnight lead R6 foot routing `2a20cdd` gave foot officers an A* street router over streamed OSM roads with string pulling; live detention came in 34 samples vs 72-80. 736 tests plus one skip, lint, format, build, live consequences and three smokes passed. Smoke rerun confirmed frame counts at baseline. Next: continue post-G12 gameplay/visual/performance work.

- Overnight lead R6 traffic handoff `5fcbb22` fixed vehicles stalling decimetres before lane-end nodes; city-life stayed healthy and all checks plus three smokes passed. Next: continue post-G12 gameplay/visual/performance work.

- Overnight lead R6 police access `554e770` let dispatched police use pedestrian streets and cautious emergency contraflow while civilians keep access rules; unmarked single lanes are now centred. 727 tests plus one skip, lint, format, build, live consequences and three smokes passed. Next: choose another post-G12 gameplay/visual/performance improvement.

- Overnight lead R6 police consequences `45842a7` finished the carried police slice: patrol cars deploy wall-following foot officers, close arrest leads to real PSP release, severe injury leads to hospital discharge, and pursuit lane-end behaviour is fixed. 725 tests plus one skip, lint, format, build, live browser consequences and three smokes passed. Next: improve long-range police routing and continue post-G12 gameplay polish.

- Overnight lead R4 G11 `a2aacce` moved binary tile decoding to a worker and reduced distant rendering work. Apple M4 Balanced, both fixture budget runs and the matched Baixa road masks are documented in the handoff. G12 covers the camera, weather, recovery and onboarding.

- Overnight lead R4 G10 `cfbd177` added spatial sirens, tram motors, impacts, footsteps and tyre slip, plus three original radio stations. The real browser and offline graph checks passed. G11 covers city performance.

- Overnight lead R4 G9 `0df7e2b` added the title and pause flow, persistent driving HUD and GPS, bilingual settings and controller navigation. The browser check covers loading, title, settings, pause and map. G10 covers original audio.

- Overnight lead R4 G8 `5fc748b` added eight Lisbon story routes, a live mission card, retry checkpoints, taxi conditions and collectible azulejos. The scripted playthrough saves and reloads all eight completions. G9 covers the HUD, title and settings.

- Overnight lead R4 G7 `d38849f` wired witnessed crime, police routing and the search minimap. The scripted pursuit reached three stars and escaped on foot. G8 covers story missions, checkpoints and rewards.

- Overnight lead R4 G6 `3a5a876` added mapped traffic phases, hazard-aware drivers and tile-local pavement and tram trips. The 600-second simulation and the Chromium signal and boarding checks passed. G7 covers witnessed crimes and patrol pursuit.
- Overnight lead R3 G5 `416513e` added animated crowds, Rua Augusta foot traffic, vaults, cover, punches and vehicle knockdown. 676 tests and the three smokes passed. G6 covers traffic signals, yielding, crossings and tram riders.
- Overnight lead R3 G4 `9d63a73` added per-wheel wet grip, hill starts, collision damage, traffic takeover and the 28E cab camera. 670 tests passed and three smokes passed. The 6.55 km recorded Baixa to Belém drive had zero recoveries. G5 covers on-foot gameplay.

- Overnight lead G1 (branch `overnight/gta-lisbon-dec11`): play audit in `docs/handoff-gta-lisbon.md`; fixed the teleport/fast-travel streaming race, fall-through and stuck-in-building recovery (`src/game/placement.ts`, `src/main.ts`) and the shore texture resize warning. 633 tests, lint, format, build and three smokes passed. Next: G2 landmarks.
- Overnight lead G2 (2026-12-10 23:57, branch `overnight/gta-lisbon-dec11`): original landmark models in `src/world/landmarks/lisbon/` (drivable 25 de Abril bridge verified end to end with deck wheel contact, castle, Jerónimos, Padrão, Cristo Rei, Santa Justa, Praça arcades), OSM placement tests, height-aware building watchdog. 652 tests, lint, format, build and three smokes passed. Next: G3 Lisbon character.
- Overnight lead G3 (2026-12-11 00:44, branch `overnight/gta-lisbon-dec11`): 28E tram loop on real tracks (board/ride/alight, blockable, bell), Glória, Tagus ferries, miradouros with panorama, district azulejos and HUD location (`src/transit/lisbon/`, `src/world/districts.ts`). 666 tests, lint, format, build and three smokes passed. Next: G4 driving feel.

- Sol completed Phase 0 on contract 0.1.0. Build, lint, formatting and 9 tests passed. Chromium rendered 281 frames in 30 seconds after walk and drive checks with zero console or page errors. Round 1 starts from this baseline.

- Sol inspected Sete Colinas and recorded the startup transfer target in DECISIONS.md. Rapier now loads as separate WASM and JS in LISBOA. Build, lint, formatting, 9 tests, production WASM boot and 30 seconds in the dev build all passed.
- W01, W02, W03 and W15 launched on isolated DeepSeek V4.1 Flash tasks. Their reports and M1 integration are pending. STATUS.md records the remaining dispatch queue.

- Sol reviewed W02’s 15-file change and fast-forwarded main to 705b8d5. The playable stream preview and two regression tests are in the primary working tree. All 35 tests, lint, formatting, build and both 30-second smokes passed. Production loaded four fixture tiles with 42,421 bytes of tile data.
- W04 launched against serialized RoadGraphData. M1 still needs the real W01 export, W03 terrain, road and building integration, and the OSM comparison.

- Sol reviewed W03’s 21-file change and merged it as ab678fb. The streamed preview uses W03 meshes, splat materials and the shared height sampler. Two ray regressions and corrected Mapzen attribution are in the primary working tree. All 75 tests, build, lint, formatting, both 30-second smokes and the two-region demo passed.
- W05 launched to build grey extrusions. M1 still requires full Copernicus and OSM data, the integrated drive and top-down comparison.

- Sol merged W15 QA as 16f660f, W04 roads as a54fcae and W05 buildings as 98fe46c. The playable preview uses streamed terrain, marked roads and grey buildings from the working tree. All 149 tests, build, format, lint and both 30-second smoke checks passed.
- W15 Playwright passed four checks, with map and real comparison gated. The top-down harness uses a local OSM render, and its offline self-test and fixture rejection passed. W13 and the W02 bridge follow-up launched.
- The live preview server was left on port 5173 for the user. W01 data, actual bridge approaches and the integrated Alfragide–Baixa drive remain open.

- Sol merged the recovered W01 source at 667a362. Cached regeneration matched the original full-city export byte-for-byte, and the published paving pass streams 2,116 real-data tiles in the Lisbon preview. Build, lint, formatting, all 183 tests and the 30-second real smoke passed.
- Started the remaining W06/W07/W08/W09/W10/W11/W12/W14 work and recovered W01. All 15 roles are assigned. The live preview is on port 5173 at /?world=lisbon. The real drive route, top-down comparison and hardware GPU benchmark remain pending.

- Sol merged W07 as ec44009 and integrated Tagus water, sky, solar lighting and weather into the real preview. Chromium verified 15 streamed water tiles and all tested time/weather presets. Build, lint, formatting, 234 tests and both 30-second smokes passed (56 real-world frames and 300 fixture frames).

- Sol merged W11 as 80aaea8. The live preview uses local OSM crowds and a rideable Bica shuttle on the outdoor alignment. All 265 tests, build, lint, formatting and three 30-second smokes passed. Chromium confirmed boarding at Calhariz and alighting at the lower portal. The remaining real transit routes and cross-tile sidewalk links are open.

- Sol merged W08, W09, W10 and W12 as 9d5212a, 7afe656, 6a530f2 and e9b7ab1. The primary checkout uses streamed Rapier collisions, the animated walker, the physical hatchback, tile-bounded traffic and the mission panel. All 436 tests, build, lint, formatting and three 30-second smokes passed. Real bridge-deck collision, signals, mission routes and pursuit are open.

- Sol merged W06 and W14 as 18f51dc and 8a5d755. Rua Augusta, Belém Tower, plaza lamps, woodland and opt-in Rádio Vaga are live. Fixed the DEM reader, verified independent libtiff samples and republished 2,116 real chunks. All 501 tests, build, lint, formatting and three 30-second smokes passed. The preview is running on port 5173. The other landmarks, surveyed arcades and two radio stations remain open.

- Sol continued the road agents. W02 bridge and W13 map changes merged as 224a51b and fbffd94. Recovered W01 work and integrated mapped traffic controls, directional lanes, approach continuity and real GPS. All 565 tests, build, lint, formatting, three 30-second smokes, the audited OSM centre lines and the physical A5 overpass check passed. The full in-game drive and surveyed underpass and tunnel profiles are open. The restarted DeepSeek capture task handles repeatable acquisition.

- Sol merged the W01 capture as 9de6fc6 and committed the extractor and CLI review fixes as 8cba80c. Offline replay reproduced the published road metadata and compressed graph bytes. All 598 tests, build, lint, formatting, the 30-second smoke and the Alfragide GPS and A5 wheel-contact check passed. The full in-game drive and surveyed elevation and signal timing data remain open.

- Sol integrated the live facade and night pass, the Lisbon municipal street inventory and the mapped Praça do Comércio paving. Build, lint, formatting, 604 tests and both 30-second smokes passed. The live Alfama and Rua Augusta views are available on port 5173. W05 tagged roof geometry was dispatched as a separate slice.

- Sol merged W05 pitched roofs as 46d0d01 and committed review fixes as 5bda964. The live preview preserves resolved ridge heights and renders 563 pitched roofs at Rua Augusta and 742 at Portas do Sol. Build, lint, formatting, 625 tests and both 30-second browser smokes passed. Unsupported or seam-cut footprints retain flat roofs.

- Sol (2026-12-10 22:31) ran the visual fidelity pass and committed the outstanding integration layer. A bare-earth post-pass over all 4,232 chunks, reversible from `.cache/lisbon/dsm-chunks`, removed the Baixa mounds. Added Cinematic/Balanced/Fast post-processing, the Lisbon plaster palette with surveyed OSM colours, calçada setts, tighter shadows, a night and dusk street glow and the D. José I monument. Build, lint, formatting, 627 tests and three 30-second smokes passed. Metal GPU screenshots were clean. Next: DGT LiDAR MDT-2m and orthophotos (these need a DGT login), original or CC0 character and vehicle models, Overture footprints and Sete Colinas control parity (waypoint travel, headlights, flip, look-back, bicycles).

- Sol added sculpted vehicles with reflections and lamps, a jointed and clothed player rig, the meshed-road splat fix and the Sete Colinas control parity (T waypoint travel, B reset, X look behind, L headlights). Build, lint, formatting, 628 tests and the three 30-second smokes passed (863, 716 and 682 frames). The Metal Chromium travel check reached (−728, −3040) driving and on foot. Next: pedestrian models, Overture footprints, and DGT MDT-2m and ORTOS once the user supplies a DGT login.

- Sol updated src/stubs/lisbon-post.ts, city shading, src/main.ts shadow cadence, player, cars, terrain and instanced pedestrians. Alfama now faces the river. STATUS.md records the same-camera M4 comparison (90.35 → 153.59 fps) and limitations.
- Lint, format, build, 630 tests and three 30-second smokes passed (998 fixture, 170 Lisbon, 180 Bica). Open work includes the 2020 laptop route benchmark, fully articulated crowd shadows and steep-slope parking in Alfama.

- R20 recovered R18 vehicle geometry and review. Verified 1,027 tests, one skip and three smokes (city on Metal). Next fix Cais arrival.

- R20 F9.6 aligned the ferry decks and fixed first-frame landing queries. Eight main chapters, six Low Tide chapters, return sailing, neighbourhood, 1,028 unit and six E2E cases passed. Next fix the opening map and guidance.

- R20 F9.7 unified first-drive targets and added the projected Chiado pin. New game earned €75, 1,028 tests and six E2E passed. Next measure the bumper while driving.

- R20 F9.8 lifted the chase camera near walls. Verified 1,246 bumper frames, 4,429 clearance frames, 1,035 tests and three smokes. Next align mapped stone audio.

- R20 F9.9 verified tyre rumble on Rua Augusta and Avenida 24 de Julho, 1,035 tests and three smokes. Next tune pursuit escalation and custody feedback.

- Sol (2026-12-23) merged the full overnight line into main as 09b4221, then added the Blender pipeline and models (03cd7ba, aabc748). 1,392 unit tests, 11 E2E tests and three smokes passed. Open at the time: crowd figures, van and bus bodies, the Belém Tower model and the R-phase items in HANDOFF.md.

- Sol (2026-12-24) remodelled the crowd (f9067fa), van and bus in Blender and added a distant crowd figure. Open: scooters and tuk-tuks, the Belém Tower model and the R-phase items in HANDOFF.md.

- Sol (2026-12-24) rebuilt the scooter and tuk-tuk (4e29aec) and Belém Tower on its mapped plan. Open: the statue's side groups, repeat frame timing on mains power, and the R-phase items in HANDOFF.md.

- Sol (2026-12-24) resculpted the D. José I monument in Blender. Open: an idle-machine High sweep, an Ultra check, the 113-file merge with GitHub `main` (35 PRs since 4e78b17), and the R-phase items in HANDOFF.md.

- Swarm lead (2026-12-27 03:20) merged seven lanes into lisboa/swarm-20261227 and released the claim. 2,013 unit tests, 57 Chromium cases, three smokes and the audio check passed. Files: src/{ai,audio,game,gameplay,player,rendering,stubs,transit,ui,world}, tests/e2e, tools/{chunks,osm,perf,play}, scripts, README, STATUS and DECISIONS. Open: hardware frame rate, the 30-minute soak, tile-line gaps, a start-up download over 6 MB, the Alfragide check and the missing main features listed in STATUS.md.
