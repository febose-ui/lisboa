# LISBOA agent board

## Active claims

| Owner | Time | Scope |
| --- | --- | --- |

## Handoff log

- Overnight lead G1 (branch `overnight/gta-lisbon-dec11`): play audit in `docs/handoff-gta-lisbon.md`; fixed the teleport/fast-travel streaming race, fall-through and stuck-in-building recovery (`src/game/placement.ts`, `src/main.ts`) and the shore texture resize warning. 633 tests, lint, format, build and three smokes passed. Next: G2 landmarks.
- Overnight lead G2 (2026-12-10 23:57, branch `overnight/gta-lisbon-dec11`): original landmark models in `src/world/landmarks/lisbon/` (drivable 25 de Abril bridge verified end to end with deck wheel contact, castle, Jerónimos, Padrão, Cristo Rei, Santa Justa, Praça arcades), OSM placement tests, height-aware building watchdog. 652 tests, lint, format, build and three smokes passed. Next: G3 Lisbon character.
- Overnight lead G3 (2026-12-11 00:44, branch `overnight/gta-lisbon-dec11`): 28E tram loop on real tracks (board/ride/alight, blockable, bell), Glória, Tagus ferries, miradouros with panorama, district azulejos and HUD location (`src/transit/lisbon/`, `src/world/districts.ts`). 666 tests, lint, format, build and three smokes passed. Next: G4 driving feel.
- Overnight lead G4 (2026-12-11 04:31, branch `overnight/gta-lisbon-dec11`): surface/wet grip, grip-limited braking, hill hold, weight transfer, Space handbrake, eased steering, damage with dents/smoke/wreck, car stealing, tram cab, scooter (`src/vehicles/`, `src/main.ts`); road-clearance filter and district radii. Recorded 6.5 km Baixa→Belém drive, 0 below-ground samples (`docs/qa/g4-baixa-belem-drive.json`). 689 tests, lint, format, build, three smokes and test:e2e (4) passed. Next: G5 on foot.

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

- Codex added on-foot leash ball (G/K/R) in src/gameplay/leash*.ts, main.ts and lisbon-motion.ts, with README controls and tests/e2e/leash.spec.ts.
  Lint, format, build, 632 tests (1 skipped), 1 Chromium spec, 4 detected and restored mutants, and 1,416 smoke frames in 30 seconds with zero errors.
  Generated Lisbon tiles and cached DEM absent. Check the real city when available. No commit.

- Codex regenerated 4,232 Lisbon tiles and 987 street tiles from the local Dec 12 normalized OSM/Copernicus snapshot in Lisboa-from-Devin. The downloaded DEM matched the cached source. Generated assets remain ignored.
  Real Praça do Comércio leash check (.cache/lisbon/check-leash.mjs) passed 168 simulation steps, 4 m peak, zero ground penetration, kick/recall/jump/car stow. Screenshot in .cache/lisbon/leash-praca.png.
  Lisbon smoke passed 239 frames in 30 s, zero errors. All 633 tests, lint, formatting and build passed. No source changes for verification.

- Codex revised src/gameplay/leash*.ts, src/main.ts, src/style.css and README.md. Added the panelled football, rig grip and kick, contact shadows, elevated camera, tension HUD, lateral sweeps, sprint following, turn clearance and queued return kicks.
  Verified 636/636 tests, 1 Chromium spec, lint, formatting, build, 761 fixture and 332 Lisbon smoke frames in 30 s each with zero errors. Praça check covered 180 simulation steps and full 4 m extension. Screenshot in .cache/lisbon/leash-praca.png.
  Scope was leash ball and its HUD. Other city assets, hardware GPU performance and citywide edge cases remain outside this check.

- Codex upgraded Lisbon galleries, lamps and windows, paving, trees, water and sky, vehicles, player rig, instanced pedestrians, contact shadows, cameras and HUD. The root loads installed Lisbon. Fixture callers use ?world=fixture. File inventory in .cache/lisbon/changed-files.txt.
  Lint, format, build, 640 tests and four Chromium checks passed. Metal Lisbon smoke 1,794 frames over 30 s. Software checks before the final walker adjustment gave 158 Lisbon and 1,026 fixture frames in 30 s each. All three had zero browser errors. Captures in .cache/lisbon/*Metal.png.
  Software rendering remains slow. Local pedestrian clearance offsets the render path around the player and hatchback. No exhaustive crowd collision or all-tile visual audit.

- Claude (2026-12-21 20:21) fixed mouse look, which was always NaN because PlayerInputSource passed undefined settings over the defaults (src/player/input.ts), and road spikes of up to 15 m at tile seams (src/world/roads/build.ts). Added a collision-aware, draggable car camera with speed FOV (src/main.ts, src/player/camera.ts), live street names (src/stubs/lisbon-places.ts), trade-specific shop windows (src/stubs/lisbon-shops.ts), near-camera signal dissolve (src/stubs/lisbon-signals.ts) and a fog-matched band below the horizon (src/world/env/sky.ts). New tests in the matching *.test.ts files and tests/e2e/look.spec.ts.
  Verified: 646/646 tests, lint, format, build, 8 browser specs (2 skipped by design), fixture, Lisbon and Bica smokes with zero errors, 60 fps on Metal at five spots. Steep road triangles: plaza 800 to 0, Alfama 878 to 0, Bica 1,006 to 39.
  Open: 39 steep road triangles remain in tile -5,0 by the river. The west Praça wing has an open back in City view. The stale 18 Dec Codex claims are left for their owner or the lead to clear. No commit.

- Claude (2026-12-22 03:02) merged the 19 Dec `~/lisboalatest` fork (minimap, street scans, live shadows, guidance) into this checkout and fixed: 562 dropped buildings (src/world/buildings/footprint.ts `repairFootprint`), flickering street crossings (src/world/roads/build.ts), grass on city pavements (src/world/terrain/splat.ts), paving specks, the cut streaming edge (src/world/env/stream-haze.ts), City view haze and shadows, invisible Fog weather, night glare, and unreachable mission targets (src/gameplay/fixtures.ts). Added touch controls (src/ui/touch-controls.ts), river on the road map (tools/chunks/map-water.mjs), roof tiles, lawn detail, mission briefs, beacon and result card, loading screen and favicon. Decisions D040 to D044.
  Verified: 664/664 tests, lint, format, build, 13 browser specs, fixture, Lisbon and Bica smokes with zero errors, production build with zero errors, 60 fps on Metal at six views. All five missions completed in the browser by teleporting between targets, and every target has a road route.
  Open: missions were not driven in real time; 39 steep road triangles in tile -5,0; courtyard blocks and tile-cut buildings keep flat roofs; `overnight/*` branches were not merged; three stale 18 Dec Codex claims remain. No commit.

- Claude desktop (2026-12-22 03:38) rebuilt the road mesher (new src/world/roads/network.ts, build.ts: joined streets, junction surfaces, ramp easing), built Belém, street furniture and close-up trees in Blender (tools/blender/belem.py, street.py, trees.py; belem.glb, street.glb, trees.glb), and turned lamps and signals to their roads (src/world/props/roadside.ts). Also fixed: ground breaking through roads, plaza furniture standing in the carriageway, suburbs painted as paving, terracotta mall roofs. Decisions D045 to D049. Took over and cleared the three stale 18 Dec Codex claims.
  Verified: 675/675 tests, lint, format, build, fixture, Lisbon and Bica smokes (1,800 frames each, zero errors), check-lisbon-roads, 13/13 browser specs, 60 fps median on Metal at four views. Tile -5,0 now has no road triangle steeper than 37 degrees. `npm run test:e2e` cannot start while another Vite dev server holds this project's lock, so the specs ran against port 5173.
  Open: signals flash amber only, no phases; cars, player and crowd models are unchanged; thin terracotta seams on the Alfragide mall roof at tile cuts; the Blender MCP add-on is not installed, so only its background tools work. No commit.

- Claude desktop (2026-12-22 04:12) rebuilt all vehicles and added a courier scooter in Blender (tools/blender/cars.py, motorbike.glb), reworked the player and crowd models (tools/blender/people.py), and replaced the walk with planted feet (new src/animation/gait.ts, src/ai/peds/walkers.ts, src/player/rig.ts, animation.ts). Fixed: every vehicle type painted teal, sliding feet, people floating on hills, snapping turns, identical crowds per tile, overlapping walkers, ghost legs in ambient occlusion, brake lights, toppling scooters, and traffic that ignored the player, buildings and corners (src/ai/traffic/system.ts, new clearance.ts, src/stubs/lisbon-traffic.ts). Decisions D050 to D053.
  Verified: 706/706 tests, lint, format, build, fixture, Lisbon and Bica smokes with zero errors, check-lisbon-roads, 60 fps on Metal at Praça do Comércio. Jammed car time in a 28 s sample: Alfama 5.1%, Bica 2.0%, Augusta 0.5%, Praça, Belém and Alfragide 0%. Browser specs: 13/13 (5 minutes on software rendering, against port 5173).
  Open: signals flash amber only; thin terracotta seams on the Alfragide mall roof at tile cuts; courtyard and tile-cut buildings keep flat roofs; traffic does not brake for pedestrians, who dodge instead. No commit.

- Claude desktop audit (2026-12-22 20:11) released its claim and the seven abandoned ones it took over. Fixed: walls, kerbs and tanks drawn as houses; doubled buildings; tall malls and supermarkets drawn as blank sheds (src/world/buildings/); junctions and ground colour broken along tile lines (scripts/build-lisbon-cut-streets.mjs, build-lisbon-tile-margins.mjs); people wading through raised streets and falling through bridges (src/stubs/lisbon-motion.ts). Added: real shop names (src/world/buildings/places.ts, src/stubs/lisbon-signs.ts), taking any vehicle, patrol-car pursuit and arrest (src/ai/traffic/pursuit.ts, src/stubs/lisbon-traffic.ts, src/main.ts), seven monuments (tools/blender/columns.py, src/stubs/lisbon-columns.ts), paving at Rossio and Restauradores. Decisions D059–D065.
  Verified: 816/816 tests, lint, format, build, fixture, Lisbon and Bica smokes with zero errors, browser specs 13/13 against port 5173 (map.spec timed out once with two shards running, passed alone), about 100 fps uncapped on Metal at Praça, Augusta and Alfama.
  Open: officers never leave their cars; hitting pedestrians is no crime; no weapons, interiors or character switching. No browser spec covers taking a car or a chase. The siren has not been listened to. Santa Justa lift is a plain tower; two ships and 62 building sites are drawn as finished buildings; about 15 fuel stations lack a brand sign; the width of the street at (-479,-234) jumps. No commit.

- Claude desktop polish (2026-12-22 21:39) released its claim. Did: Blender sculpts for tram, ferry, Glória and four monuments (`tools/blender/transit.py`, `skyline.py`, `src/world/landmarks/lisbon/sculpts.ts`, `src/transit/lisbon/sculpted.ts`), lamp pools (`src/stubs/lamp-light.ts`), far landmarks, rails, eyes, faster map on slow machines.
  Verified: 880 tests (1 skipped), 13/13 browser specs, three smokes, lint, format, build; 60 fps at five spots on Metal.
  Open: bridge and castle are still box-built; officers stay in cars; no weapons, interiors or character switching; hitting people is no crime; traffic does not yield to trams.
