# LISBOA worker briefs

All workers start Round 1 independently from the Phase 0 baseline. Start with the Round 1 deliverable, then complete additional parts of the full brief when they can be independently verified. Keep live-data downloads and generated chunks out of Git. Tiny original test fixtures inside owned paths are welcome.

## Rules for every worker

- Only edit your owned folders. Need a change elsewhere? Ask the lead with the exact interface change, don't edit it yourself. Read `AGENTS.md` for the board and verification rules.
- Code against `/src/contracts` only. Never import another worker's internals. You may use external libraries already pinned by the lead. Export reusable functionality from an `index.ts` at each runtime directory root, with initialization and disposal under explicit caller control.
- Every change ships with tests or a visible demo scene at your assigned `/demo/<yourname>.html`. Prefer automated tests and small deterministic fixtures, especially for parser, streaming and gameplay code.
- Keep the build green on your branch. Make small commits. Report what's done, what's still open, files touched and how to see it. Return your commit SHA and exact check results. The lead is responsible for integration and milestone verification.
- Use only original or CC0 game assets. Nothing from Rockstar or GTA, including names, logos, music or UI. Honor source geodata licenses.
- Report draw calls, triangles and measured milliseconds for the fixture or demo. For an offline pipeline, report elapsed time or bytes and mark renderer metrics as inapplicable.

## W01 Geo data pipeline

Branch `w01-data`. Own `tools/osm/**`, `tools/dem/**`, optional `demo/data.html`. Download and cache an OSM extract and Copernicus GLO-30 DEM over the contract bbox. Implement projection and the `NormalizedWorldData` JSON output including roads, buildings, landuse, water, rail and tram, POIs and heightmap. Verify projection with known control points. Round 1 ship extraction, normalization and a repeatable CLI with a fixture and genuine source metadata. Use a user-writable cache, and report real download results or exact remote errors.

## W02 Chunk builder and streaming

Branch `w02-streaming`. Own `tools/chunks/**`, `src/world/streaming/**`, optional `demo/streaming.html`. Convert `NormalizedWorldData` to 250 m tiles, manifest and binary or glTF output. Implement `ChunkStreamer` with asynchronous loading, distance-based eviction, LOD switching and disposal. Round 1 test building and loading a multi-tile fixture, including seams and streamed load/unload. Document how to run the builder/loader. Produce serialized `RoadGraphData` and keep roads navigable across chunk seams.

## W03 Terrain

Branch `w03-terrain`. Own `src/world/terrain/**`, optional `demo/terrain.html`. Build per-tile meshes and LODs from `HeightGrid`, seam-safe sampler and ground raycast, and material splat for asphalt, calçada, grass, forest floor and dirt. Match Alfama and Monsanto elevations from the DEM. Round 1 prioritize terrain surface, heights/rays and edge/LOD tests. Expose a `TerrainSampler` that accepts loaded tiles and a geometry builder for `WorldChunk`.

## W04 Roads

Branch `w04-roads`. Own `src/world/roads/**`, optional `demo/roads.html`. Build meshes for road geometry, terrain-following surface, flat bridges and viaducts, 25 de Abril deck, Portuguese markings, kerbs, roundabouts including Marquês. Build `RoadGraph` from serialized graph data. Round 1 prioritize drivable geometry and graph traversal including one-way, layered roads and roundabouts. Accept an injected `TerrainSampler`.

## W05 Buildings

Branch `w05-buildings`. Own `src/world/buildings/**`, optional `demo/buildings.html`. Extrude footprints and derive height from tags or district defaults. Create procedural Pombaline facades, balconies, azulejos, pastel palettes, terracotta roofs, shop fronts and night window lighting. Use instancing and LOD. Round 1 prioritize accurate grey massing from `WorldChunk.buildings`, holes and roofs, with face/triangle counts.

## W06 Landmarks and props

Branch `w06-landmarks`. Own `src/world/landmarks/**`, `src/world/props/**`, optional `demo/landmarks.html`. Original low-poly São Jorge castle, Rua Augusta arch, Praça do Comércio arcades, Belém tower, distant Cristo Rei, Monsanto viewpoints. Add original lamps, benches, bins, kiosks and instanced jacarandas, pines and eucalyptus in Monsanto. Round 1 build a landmark and an instanced vegetation fixture with costs. Use `GeoPoint`, `GeoArea`, `WorldChunk` and the shared geographic frame.

## W07 Water, sky and weather

Branch `w07-environment`. Own `src/world/env/**`, optional `demo/environment.html`. Implement Tagus water shader with reflections, ferries, sky, latitude-aware sun and 24-hour cycle using `GameClock`, rain with wet road state, river fog and clouds. Round 1 build water from `WorldChunk.water` and prove morning/noon/night and weather changes against injected `ClockState`.

## W08 Player controller

Branch `w08-player`. Own `src/player/**`, optional `demo/player.html`. Implement third-person walk/run/jump/ledge climb, collision camera and animation state machine. A rigged capsule is enough for the start. Support keyboard/mouse and gamepad. Round 1 ship a typed `PlayerController`, walk/run/jump and a camera demo/test. Accept injected terrain/physics and make authored rig/animation swappable.

## W09 Vehicles

Branch `w09-vehicles`. Own `src/vehicles/**`, optional `demo/vehicles.html`. Build Rapier raycast vehicles for hatchback, Lisbon black/green taxi, van, motorbike, bus and police, with enter/exit, damage, horn and camera. Implement `Vehicle` and `VehicleSystem`. Round 1 prioritize one driveable hatchback, suspension, steering and braking, with a reproducible drive test. Accept injected Rapier world and shared event bus.

## W10 Traffic AI

Branch `w10-traffic`. Own `src/ai/traffic/**`, optional `demo/traffic.html`. Implement cars on `RoadGraph`, respecting lanes, oneway, class speeds, traffic lights, roundabout yielding, density by time of day and bounded despawn/respawn near the player. Round 1 prove lane/edge traversal with the contract graph in a fixture and an injected `VehicleSystem`.

## W11 Pedestrians and transit

Branch `w11-transit`. Own `src/ai/peds/**`, `src/transit/**`, optional `demo/transit.html`. Implement sidewalk graph, crowds in plazas and reactions to player and cars. Add rideable tram 28 on its real route and Glória, Bica and Lavra funiculars. Round 1 implement `PedestrianSystem` with local nav fixture and a transit path follower with boarding state. Report route data provenance for real alignments.

## W12 Gameplay systems

Branch `w12-gameplay`. Own `src/gameplay/**`, optional `demo/gameplay.html`. Implement stylized wanted/police heat and pursuit, money, health, JSON missions and save/load. Deliver taxi fare, Alfragide → Baixa delivery, Monsanto race, bridge chase and landmark photo tour. Round 1 ship the `MissionSystem`, JSON-validated ordered objectives and a save/load round trip. Finish mission placement against integrated real map data.

## W13 Map, GPS and UI

Branch `w13-ui`. Own `src/ui/**`, optional `demo/ui.html`. HUD, minimap and full OSM-derived road map, A* GPS route drawn on roads, phone, pause menu, settings, pt-PT/EN, credits including OSM and DEM. Round 1 build a fixture-driven map/HUD and tested A* for `RoadGraph`, one-way traversal and road-based paths. Accept data source attribution from the manifest.

## W14 Audio and radio

Branch `w14-audio`. Own `src/audio/**`, optional `demo/audio.html`. Spatial ambiences for trams, gulls, traffic, crowds and original fado-like Alfama music at night. Add engine audio and three original procedural or royalty-free radio stations with fictional Portuguese ads and DJ lines. Round 1 prove gesture-gated Web Audio, ambience and vehicle-engine state driven by the event bus, and a procedural radio station with no external assets.

## W15 QA and performance

Branch `w15-qa`. Own `tests/e2e/**`, `tools/perf/**`, optional `demo/qa.html`. Add Playwright boot, 60-second drive, walk and map checks, top-down OSM comparison, perf overlay, benchmark route and weekly report on fps/draw calls/memory with hotspots identified. Round 1 prove boot/drive/walk on the scaffold and implement the harness for the upcoming real map comparison. Current runtime diagnostics are on `#game` as `data-state`, `data-frame`, `data-mode` and `data-position`. Identify tests that depend on pending integration. Do not edit the lead smoke harness.
