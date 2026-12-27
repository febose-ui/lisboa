# LISBOA decisions

| ID   | Decision                                                                                                                                                                             | Rationale                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D001 | Use the prompt as the provisional spec and record it in `SPEC.md`.                                                                                                                   | The configured workspace was empty and searches found no LISBOA copy of the referenced file.                                                                                                                                                                                                                                                                                          |
| D002 | Pin the geographic origin at 38.707616° N, 9.136490° W with UTM 29N, X east, Y up, Z south.                                                                                          | Uses the national heritage record and a right-handed world aligned with the Three.js camera.                                                                                                                                                                                                                                                                                          |
| D003 | Use contract 0.1.0, an explicit serialized road graph, 250 m half-open chunk footprints and seam-shared inclusive height samples.                                                    | The data pipeline, chunk builder, terrain renderer and AI can agree without depending on each other's internals.                                                                                                                                                                                                                                                                      |
| D004 | Use a synthetic, one-tile boot fixture with a walkable avatar and a driveable car.                                                                                                   | The contracts and game loop can be exercised before world tiles arrive.                                                                                                                                                                                                                                                                                                               |
| D005 | Start each worker from the same commit with separate T3-managed checkouts and assigned acceptance criteria.                                                                          | Merges remain reviewable and isolated from other workers.                                                                                                                                                                                                                                                                                                                             |
| D006 | Use Sete Colinas as a startup-performance reference and continue development on the original LISBOA scaffold.                                                                        | Its launch screen reports a roughly 300 MB initial download. The deployed page links no source repository.                                                                                                                                                                                                                                                                            |
| D007 | Load Rapier through Vite as separate JavaScript and WASM assets.                                                                                                                     | The fixture defers physics loading until boot and reduces the estimated gzip total by 24%. The world startup budget will also account for nearby tiles.                                                                                                                                                                                                                               |
| D008 | Publish generated binary tiles beneath `public/world` and mount the optional streamed terrain preview at `/?world=streamed`.                                                         | Tests can exercise the same manifest and tile fetches as the application. The preview renders heightmaps and road centrelines while terrain, road meshes and buildings are being integrated. No contract bump is needed.                                                                                                                                                              |
| D009 | Use the same decoded height grid for W03 render meshes and ground queries, with W02 selecting the streamed resolution.                                                               | Avoids applying two LOD reductions to the same grid. Skirts cover visible gaps in most mixed-LOD views while transition stitching is pending.                                                                                                                                                                                                                                         |
| D010 | Compare with a local OSM PNG rendered in the game coordinate frame. The self-test uses authored images offline.                                                                      | Matches the OSM standard tile usage policy and prevents the fixture from qualifying as real-world evidence. [OSM tile policy](https://operations.osmfoundation.org/policies/tiles/)                                                                                                                                                                                                   |
| D011 | Keep foundation depth below grade and resolve building top and base separately.                                                                                                      | OSM height and min_height both reference ground elevation. Close split building walls in the preview while shared foundation data is pending. [OSM building height tags](https://wiki.openstreetmap.org/wiki/Key:min_height)                                                                                                                                                          |
| D012 | Use the recovered OSM and Copernicus dataset for a separate, playable Lisbon mode.                                                                                                   | The fixture remains useful for deterministic tests. Lisbon starts at Praça do Comércio, streams only nearby tiles and shows live source attribution.                                                                                                                                                                                                                                  |
| D013 | Interpret closed OSM highway areas as surfaces for rendering and reserve ways for linear road graph edges.                                                                           | Pedestrian areas such as the mapped paving in Praça do Comércio would otherwise appear as road ribbons around each polygon.                                                                                                                                                                                                                                                           |
| D014 | Drive the Tagus environment from the game clock and attach water through streamed chunk events.                                                                                      | A single sun lights the scene. Clear-air haze softens the streamed horizon. Software WebGL uses a reduced pixel ratio and skips shadow-map rendering.                                                                                                                                                                                                                                 |
| D015 | Build bounded crowds from walkable paths and pedestrian surfaces in nearby tiles.                                                                                                    | Keeps the city preview to a single instanced pedestrian batch and limits simulation to six tiles. Sidewalk links across tile boundaries are pending.                                                                                                                                                                                                                                  |
| D016 | Use the outdoor Bica track as the first playable real alignment, with terrain-derived elevations and an original cabin.                                                              | The track reaches the lower station portal. The indoor passage awaits building interiors. Carris identifies the historic termini. [OSM track](https://www.openstreetmap.org/way/1378977865), [Carris route](https://carris.pt/media/ozgf5jfd/ebic_53e_20122024.pdf#page=2)                                                                                                            |
| D017 | Use W08 and W09 in the real city. Keep fixture controls for regression tests.                                                                                                        | The Rapier world owns static terrain and building contacts as tiles stream in and out. Foot movement uses terrain height and capsule sweeps against building meshes. Bridge-deck collision and bridge approach verification are pending.                                                                                                                                              |
| D018 | Derive the first real traffic graph from loaded tiles and cap the fleet at ten.                                                                                                      | Keeps the 175 MB full graph out of startup and puts traffic on mapped lanes with known ground. Tunnels, bridges and real signal timing await their corresponding data and collision work.                                                                                                                                                                                             |
| D019 | Expose the five authored mission briefs with local save/load and provisional objective placements.                                                                                   | The runtime uses the current player or vehicle position. Each objective still needs a real-world playthrough and the bridge chase needs live police pursuit.                                                                                                                                                                                                                          |
| D020 | Replace two generic OSM building masses with the Rua Augusta Arch and Belém Tower models.                                                                                            | The original building ids are excluded from render and collision while the streamed landmark mesh supplies the visible footprint and collision. The arch approach gets a local pavement correction for the DSM structure peak.                                                                                                                                                        |
| D021 | Fix full-row TIFF predictor accumulation and honor PixelIsPoint, then regenerate the whole city.                                                                                     | The recovered decoder introduced false elevation bands. Independent libtiff samples confirm the corrected heights. [libtiff predictor](https://libtiff.gitlab.io/libtiff/api/predictor.html), [GDAL georeferencing](https://gdal.org/en/stable/development/rfc/rfc33_gtiff_pixelispoint.html)                                                                                         |
| D022 | Offer sound and radio as separate controls in the real preview.                                                                                                                      | The user gesture opens Web Audio. Clock, weather and the player vehicle drive the mix; the first station is Rádio Vaga 98.6.                                                                                                                                                                                                                                                          |
| D023 | Preserve OSM directions and add only aligned same-road shared-terminal surface continuations across layer tags.                                                                      | This restores the mapped Duarte Pacheco approach without joining unrelated grade-separated ways. Abutment ramps stay within the original OSM line and split across tile seams.                                                                                                                                                                                                        |
| D024 | Use source road widths, lane tags and access rules where mapped and leave signal phases unmodelled.                                                                                  | The road release includes mapped traffic-control nodes and validated single-node turn restrictions. Conditional restrictions, via-way relations and reversible lanes require additional handling. [OSM circular junction guidance](https://wiki.openstreetmap.org/wiki/Tag:junction=circular)                                                                                         |
| D025 | Gate additional Rapier deck contact surfaces by connected approaches, consistent endpoint heights and grade.                                                                         | The surface elevations remain derived estimates. Some lower-road clearances are too small in Copernicus GLO-30, and the local DGT LiDAR and separate crossing surveys are needed for vertical fidelity. [DGT LiDAR](https://www.dgterritorio.gov.pt/atividades/cartografia/cartografia-topografica/modelos-digitais)                                                                  |
| D026 | Load the compressed OSM graph only on map interaction.                                                                                                                               | The gameplay preview continues using streamed tiles. The explicit audit checks projected source centre lines and the gameplay browser test checks visible geometry and wheel contact.                                                                                                                                                                                                 |
| D027 | Import the OSM control snapshot used by the live release and verify it on offline rebuilds.                                                                                          | Cache the original response with its SHA-256, OSM base timestamp and element counts. Refresh is explicit for an existing valid cache. The imported snapshot reproduces the published control metadata byte-for-byte.                                                                                                                                                                  |
| D028 | Stream Lisbon's municipal tree and lamp positions in supplemental files aligned with the existing 250 m grid.                                                                        | The official inventories supply positions and categories. Original models and bounded per-tile counts keep detail independent of the full road graph. Wall-mounted lamps require a surveyed attachment and are still pending.                                                                                                                                                         |
| D029 | Map Praça paving to the existing terrain material from the closed OSM square polygon.                                                                                                | The paved boundary follows way/677181958, and smaller tagged surfaces keep priority. The pass adds zero terrain triangles or draws.                                                                                                                                                                                                                                                   |
| D030 | Preserve the resolved building height and fit supported pitched roofs to the building's footprint axes.                                                                              | Approximate bearings select the nearer footprint axis. Supported tagged shapes and inferred profiles share the existing building mesh. Footprints with holes, clipped seams or unsupported shapes retain flat caps. [OSM roof direction](https://wiki.openstreetmap.org/wiki/Key:roof:direction)                                                                                      |
| D031 | Subtract blurred OSM building mass from GLO-30 to estimate bare earth, as a reversible post-pass over published chunks.                                                              | GLO-30 is a surface model. Baixa streets sat 15–20 m above grade with building-shaped mounds. `scripts/build-lisbon-bare-earth.mjs` keeps the DSM in `.cache/lisbon/dsm-chunks` and corrects one global 5 m lattice, so seams stay exact. Calibration is approximate. The DGT LiDAR MDT-2m (CC BY 4.0) needs a free DGT account and should replace this estimate.                     |
| D032 | Add a selectable post-processing stack (Cinematic, Balanced, Fast) with ambient occlusion, bloom, grading and SMAA.                                                                  | Uses three.js passes already in the dependency tree. Software rasterizers default to Fast, so headless smoke checks keep the direct render path. The choice persists per browser.                                                                                                                                                                                                     |
| D033 | Prefer surveyed `building:colour` and `roof:colour` tags, and otherwise use an authored Lisbon plaster palette.                                                                      | Only 265 footprints are tagged, including the yellow Praça do Comércio wings. Tagged colours are softened toward plaster luminance.                                                                                                                                                                                                                                                   |
| D034 | Replace the D. José I footprint with an original two-draw equestrian monument.                                                                                                       | OSM way/663318739 maps the statue as `building=yes`, so it had been extruded as a roofed house.                                                                                                                                                                                                                                                                                       |
| D035 | Use Sete Colinas (gtalisbon.vercel.app) as a feature reference only and do not port it.                                                                                              | The deployed app links no source repository or licence. Its credited open datasets (DGT orthophotos and LiDAR, CML inventories, Overture buildings) can be used directly. The GTA name and branding stay out of LISBOA.                                                                                                                                                               |
| D036 | Build vehicles from extruded side profiles with merged per-material meshes and a sky reflection environment.                                                                         | Sculpted hatchback, sedan, van and bus bodies replace box assemblies. Clearcoat paint and glass reflect an original sky gradient prefiltered through PMREM, dimmed at night. Merging keeps each car under 40 meshes. Headlights follow the daylight in auto mode only while the player drives; tail and brake lamps are emissive and a hardware-only spotlight lights the road ahead. |
| D037 | Give the player rig two-segment limbs (elbows, knees) and clothing, posed from the existing locomotion state.                                                                        | Shins and forearms bend from the walk cycle and crouch values, so no new animation data is needed. Pedestrian crowd figures still use the instanced box model.                                                                                                                                                                                                                        |
| D038 | Paint calçada, not asphalt, in the terrain splat under carriageways that already have road meshes.                                                                                   | Road ribbons cover the carriageway, so the splat's asphalt band only showed as dark bleed across the pavements. Unmeshed roads keep the asphalt splat.                                                                                                                                                                                                                                |
| D039 | Fast travel to the map waypoint (T), right the car (B) and look behind (X).                                                                                                          | Matches the Sete Colinas control set without copying it. Travel streams the destination before landing on the route's snapped goal, faces along the final route segment, brings the hatchback along and clears the route. C stays the mission photo key.                                                                                                                              |
| D040 | Replace OSM extrusions of the bridge, castle, Jerónimos, Padrão, Cristo Rei and Santa Justa with original procedural landmark models built on demand.                                | The footprints extrude as plain blocks (the bridge piers as 190 m towers). The models keep OSM siting: tests compare each anchor with the mapped footprint centroid. Each costs one or two draws and loads within 0.9–1.8 km of the focus.                                                                                                                                            |
| D041 | Build the 25 de Abril deck from the averaged OSM carriageways with an authored height profile and end it at the bbox edge with a closed toll barrier.                                | Serialized deck heights stopped at 59 m and the mapped south end lies outside the DEM. The profile (46.4 → 68 → 69.4 m) keeps grades under 7 % and meets the Almada hillside; Rapier wheel contact is verified end to end.                                                                                                                                                            |
| D042 | Apply the "stuck inside a building" recovery only within 4 m of the terrain and never while a wheel touches a deck.                                                                  | Decks and viaducts legitimately pass over mapped buildings.                                                                                                                                                                                                                                                                                                                           |
| D043 | Derive the 28E as one loop over the mapped tram tracks: directed search through its mapped stops, reverse running on oneway tracks penalised ×5.                                     | OSM has 144 tram track ways (93 oneway) but no route relation in the extract. Strict oneway routing detoured 2 km at Calhariz; the penalty keeps each direction on its own track where two exist. Result 14.95 km, consistent with ~7 km each way. Data is committed as `src/transit/lisbon/lines.json` (22 kB) so tests and later threads do not need the cache.                     |
| D044 | Trams stop for the player and the player's car indefinitely but treat AI traffic as soft obstacles (3 s hold, then creep at 1.4 m/s).                                                | Traffic AI does not yet see trams, so a head-on traffic car and a tram deadlocked. The tram's kinematic body nudges the car aside. Revisit when G6 makes traffic yield.                                                                                                                                                                                                               |
| D045 | Show Elevador da Glória in normal service.                                                                                                                                           | OSM tags it out of use after the 3 Sep 2025 accident. It appears only as everyday heritage transport; it is never damaged, raced or used in a mission.                                                                                                                                                                                                                                |
| D046 | Give the facade shader a district table (azulejo share, whitewash) generated from `src/world/districts.ts`, which also names the HUD location.                                       | One table drives both, so a district's look and its name cannot drift apart. Weighted nearest-centre lookup in the vertex shader costs 26 distance checks per vertex.                                                                                                                                                                                                                 |
| D047 | Sample grip at individual wheel contacts and use the environment's current surface wetness.                                                                                          | The same road widths and terrain classes guide the rendering and tyre tuning. Deck colliders resolve to asphalt. Braking and hill starts are checked with a fixed 60 Hz simulation.                                                                                                                                                                                                   |
| D048 | Transfer the existing traffic chassis to the player when they enter it.                                                                                                              | AI routing drops its ownership while the Rapier body, momentum, damage and visuals carry over. Parked traffic cars can be re-entered while they remain within the active area.                                                                                                                                                                                                        |
| D049 | Animate the original crowd models in the existing instanced pedestrian batch.                                                                                                        | Each instance has its own gait phase and appearance. The city preserves a single crowd draw while adding walk, run, idle and hit reactions. Rua Augusta uses two foot-traffic lines inside the mapped pedestrian way.                                                                                                                                                                 |
| D050 | Use the player's fixed-step controller for timed on-foot actions and query streamed Rapier walls for cover and vaulting.                                                             | The controller releases cover at the edge, validates clearance and landing before a vault, and gives a hit from a moving vehicle priority over locomotion.                                                                                                                                                                                                                            |
| D051 | Drive mapped signal heads, motor approaches and crossing starts from the same streamed phase plan.                                                                                   | Nearby posts are matched to drivable edges. Opposing approaches share a green, and crossings can begin during authored all-red intervals.                                                                                                                                                                                                                                             |
| D052 | Derive pavement links inside each loaded tile, and carry tram passengers between tiles through their cabin state.                                                                    | Pavement offsets use carriageway widths and avoid building footprints. A boarded pedestrian can transfer to the live crowd at a subsequent loaded stop.                                                                                                                                                                                                                               |
| D053 | Use the streamed motor graph for patrols, pursuit and intercept routes.                                                                                                              | Dispatch places the same physical police chassis used by traffic. Patrol eyes use the loaded collision geometry for sight, and the search area follows the last reported position.                                                                                                                                                                                                    |
| D054 | Define Lisbon story travel requirements alongside the authored briefs and reuse the validated mission runtime.                                                                       | The same objectives advance during live play and automated runs. The version 1 save keeps optional collectible identifiers, and active street checkpoints capture placement and progress.                                                                                                                                                                                             |
| D055 | Check that race gates are reached on the elevated deck and frame the car from its chassis height.                                                                                    | At checkpoint restore, register the nearby landmark colliders before resetting the car. Bridge gates use both tyre contact and an elevation tolerance.                                                                                                                                                                                                                                |
| D056 | Start Lisbon at the title screen from the bare URL and give the test fixture an explicit query.                                                                                      | Preferences apply to the real graphics, audio and input controls. The local minimap uses streamed roads and the full map still loads its compressed graph on demand.                                                                                                                                                                                                                  |
| D057 | Build audio on the explicit sound gesture and drive spatial street voices from the live simulation.                                                                                  | Streamed surface and water data shape footsteps and shoreline ambience. The radio shares a tuner and schedules three original playlists.                                                                                                                                                                                                                                              |
| D058 | Decode streamed binary tiles in a worker and simplify distant render assets.                                                                                                         | Keep terrain, roads and wall collision available when the camera frustum or a continuous terrain row hides outer buildings. Shared materials and geometry reduce allocations when tiles change.                                                                                                                                                                                       |
| D059 | Keep Balanced as the hardware preset and load extra render passes when used.                                                                                                         | Balanced renders grade and antialiasing and enables bloom in wet or low light. Cinematic loads ambient occlusion. Fast renders directly.                                                                                                                                                                                                                                              |
| D060 | Fake wet-street reflections in the paving shader instead of rendering reflection passes.                                                                                             | Wetness, puddle noise, the shared sky and sun, and a night streak term for lit windows cost one material patch with no extra render target.                                                                                                                                                                                                                                           |
| D061 | Teach controls in a short in-world first-drive coach that hands off to the first story mission.                                                                                      | The coach advances on real input, stays dismissible, remembers completion and hides under menus, so returning players are not slowed down.                                                                                                                                                                                                                                            |
| D062 | Resolve custody through foot officers and real facilities rather than instantly resetting the player.                                                                                | Stopped patrol cars deploy persistent pedestrians who must close the distance. Detention and hospitalisation move the player to mapped PSP stations or hospitals, preserving spatial consequences without copying a real police visual identity.                                                                                                                                      |
| D063 | Reserve pedestrian streets and one-way contraflow for dispatched police at low speed.                                                                                                | Civilian traffic keeps the mapped access rules, while a police response is not defeated by Lisbon's pedestrian core or strongly disconnected one-way components. Unmarked single lanes are centred because they have no directional lane split.                                                                                                                                       |
| D064 | Route foot officers over the streamed OSM road polylines with a cached A* network and string pulling, keeping wall-following only as a fallback.                                     | Wall-following cannot escape concave Baixa and Alfama blocks; the road network is already loaded, walkable by definition and cheap to search for the short distances an officer chases.                                                                                                                                                                                               |
| D065 | Skin the player to one vertex-coloured mesh and cull the indexed crowd against the active camera.                                                                                    | Close characters have continuous limbs and the city submits the people visible in the current view. The camera has no effect on pedestrian simulation.                                                                                                                                                                                                                                |
| D066 | Draw Lisbon lane paint on road surfaces and use a smaller Balanced post stack.                                                                                                       | Painted lines share their supporting triangles, Fast and Balanced respect framebuffer budgets, and Cinematic-only shaders and lookup textures load when selected.                                                                                                                                                                                                                     |
| D067 | Bind the dev and production launch paths and browser checks to port 5173.                                                                                                            | One address covers the title, locations and QA fixtures. Vite reports a port conflict and keeps the address fixed.                                                                                                                                                                                                                                                                    |
| D068 | Share a mipmapped wave and cloud texture between the Tagus, sky and river mist.                                                                                                      | The reflection and atmosphere share moving cloud layers and the water loses less detail to aliasing at the horizon. The sky shades the uncovered pixels after opaque geometry.                                                                                                                                                                                                        |
| D069 | Pace Lisbon tile attachments after startup and add a band around LOD switching distances.                                                                                            | Consecutive tile completions can each build meshes and physics data. Spreading them across frame intervals and retaining their LOD near a boundary reduces clustered work.                                                                                                                                                                                                            |
| D070 | Interpolate on-foot display poses and adapt the 3D framebuffer after sustained frame pressure.                                                                                       | Physics uses its fixed timestep and HUD text remains sharp. Cinematic uses the selected resolution.                                                                                                                                                                                                                                                                                   |
| D071 | Share a mipmapped detail texture across terrain, roads and residential masonry.                                                                                                      | Filtered relief and roughness help stone, plaster and terracotta read at walking distance. The road material keeps its pavement finish when distant lane markings are dropped.                                                                                                                                                                                                        |
| D072 | Batch nearby grass, stonework and balcony geometry separately from streamed collision.                                                                                               | The camera limits each group to a fixed instance budget. The surface materials carry the detail beyond those ranges and on software rendering. Grass is restricted to mapped vegetation and avoids paths, water and buildings.                                                                                                                                                        |
| D073 | Resolve walking support with the player's feet elevation and existing drive-deck colliders.                                                                                          | A short downwards query selects a reachable deck. The road below keeps its terrain support, and walking and jumping share the layer used by safe vehicle exits and shoreline recovery.                                                                                                                                                                                                |
| D074 | Render trees as shared indexed models with a single bark and leaf atlas and three distance tiers.                                                                                    | Connected branches support the crown at every tier. The nearest model includes cutout leaf clusters, and distant trees keep their silhouette with fewer triangles.                                                                                                                                                                                                                    |
| D075 | Cap the software framebuffer and lower software-only masonry and streaming costs.                                                                                                    | The diffuse façade shader preserves coloured plaster, azulejos and lit windows. Balanced and Cinematic handle antialiasing in their post passes.                                                                                                                                                                                                                                      |
| D076 | Repair tile-clipped building rings by dropping zero-width seam edges and reconnecting chains along the tile rectangle; only rings already rejected as self-intersecting are touched. | Clipping concave footprints at 250 m seams produced back-and-forth edges, so whole buildings vanished while their footprints still drove placement. Genuine bow-ties stay rejected.                                                                                                                                                                                                   |
| D077 | Simulate Praça do Comércio's open square as its own seeded grid simulation drawn by the shared pedestrian batch, separate from the street walk network.                              | The square is open paving, not a link graph. A walkable grid clipped by roads, buildings and props gives time-of-day crowds, seats, groups and car avoidance in 0.1 ms per frame, and the same batch and shader poses render them.                                                                                                                                                    |
| D078 | Bake parked cars from the live vehicle models into two instanced draws per type and give them static colliders.                                                                      | Parked cars match the driven ones and per-instance paint costs two draws per body type. They sit past the carriageway edge, so traffic lanes are untouched.                                                                                                                                                                                                                           |
| D079 | Draw the Praça's mapped gravel-section edges as limestone strips with the calçada shader, instead of inventing a paving motif.                                                       | OSM already records the square's lozenge layout as 122 fine-gravel areas. Their shared edges give the real pattern, are cheap as one mesh, and update with the data.                                                                                                                                                                                                                  |
| D080 | Keep paving legible with anisotropic filtering and a distance-faded arched course pattern, and keep large-scale albedo noise low on paving.                                          | Setts are 8 cm and mip away within metres at walking height. Course joints carry the laid-stone read at mid-distance without new textures. Software renderers skip anisotropy.                                                                                                                                                                                                        |
| D081 | Clamp out-of-tile road terrain samples into the home tile rather than falling back to serialized edge elevations.                                                                    | Edge elevations come from the surface model and can sit metres above the ground. Terrain is continuous at seams, so the home tile's edge height is the right value until the neighbour loads.                                                                                                                                                                                         |
| D082 | Turn residential landuse ground from calçada to grass and earth with distance from the nearest street kerb (9–24 m), instead of painting whole residential polygons as paving.       | OSM residential polygons cover whole blocks including gardens, courtyards and the planted slopes below the castle walls; only the street margins are paved. Commercial and port land stays paved.                                                                                                                                                                                     |
| D083 | Floodlight landmarks with a vertex-tinted, normal-shaded emissive term rather than real spot lights.                                                                                 | Zero extra lights or shadow maps, one shader variant, and the monument keeps its form: sides lit, tops dim, a dominant bearing.                                                                                                                                                                                                                                                       |
| D084 | Model the Praça arcades inside the mapped footprint by lifting each wing on `min_height` over a set-back ground-floor block, instead of skinning a flat facade.                      | OSM maps the arcade front as the footprint edge; the split gives a real walkable gallery with the existing building builder and colliders, and `insideBuilding` treats lifted masses as open ground.                                                                                                                                                                                  |
| D085 | When a tile-clipped multipolygon fails with `hole-outside`, drop only the holes that reach the tile edge or beyond; other stray holes still reject the building.                     | Clipping keeps every courtyard on every piece; 138 real buildings (including the arch block) were invisible. Keeping the rejection for in-tile stray holes keeps the malformed-data guard.                                                                                                                                                                                            |
| D086 | Light streets at night with additive ground pools per lamp (one instanced draw per near tile, hidden by day) rather than real point lights.                                          | Hundreds of lamps per view; real lights would multiply shading cost and need shadow handling. Pools give readable light at zero daytime cost.                                                                                                                                                                                                                                         |
| D087 | Keep pedestrians out of cars with a per-step push out of oriented car footprints plus a give-up timer, rather than baking cars into the walk graph.                                  | Cars move and park anywhere; the graph is per tile and static. A push-out is O(walkers × nearby cars) and never lets anyone inside a car body.                                                                                                                                                                                                                                        |
| D088 | Traffic hazard checks sweep the car's own body along its lane path against oriented obstacle footprints, in addition to the straight ray.                                            | The ray missed a car parked across a lane that bends into it, so traffic rammed the player's car. Sweeping the lane costs a few samples per nearby obstacle.                                                                                                                                                                                                                          |
| D089 | Paint each streamed tile once into a cached canvas for the radar and composite those tiles each frame, rather than stroking road vectors per frame.                                  | Blocks, water and parks make the radar readable; per-frame vectors for that much geometry would cost milliseconds. One `drawImage` per tile lets the radar run at 30 Hz.                                                                                                                                                                                                              |
| D090 | Move Missions and sound/radio into the pause menu only for player sessions; QA/developer sessions keep the on-screen panels.                                                         | The review asked for a clean street view. The smokes and QA tools drive the on-screen panels by label, so they stay where those tools expect them.                                                                                                                                                                                                                                    |
| D091 | Onboarding runs inside the first story mission: New game starts it at once, parks the car at a kerb near the pickup, and each card waits for the mission step it teaches.            | Separate lessons taught driving on the crowded square and then switched to an on-foot mission; teaching in the mission keeps the first ten minutes one continuous errand.                                                                                                                                                                                                             |
| D092 | City rhythm is a pure function of district and hour, shared by crowd demand, the traffic mix and busker schedules, instead of per-system time curves.                                | One place to tune what Lisbon feels like at 08:30 or 00:30, and each rule is unit-testable without a renderer.                                                                                                                                                                                                                                                                        |
| D093 | Buses follow real routes by street name: they spawn only on bus streets and prefer bus streets at junctions (`routeWeight`), instead of following authored polylines.                | The streamed graph has no relation data; names keep buses on the right corridors without a second routing system and degrade gracefully where a corridor is not loaded.                                                                                                                                                                                                               |
| D094 | Traffic spawning seeds its search from the nearest node a car can leave by.                                                                                                          | The nearest node can lie on a pedestrian street kept in the graph for police access, which silently stopped all spawning in Baixa and Chiado.                                                                                                                                                                                                                                         |
| D095 | District heat scales crime heat, cool-off and decay by district presence and saved notoriety (`heat:<district>` stats).                                                              | One small table gives escalating heat by district without new police AI: the busy centre presses, Alfama's lanes let go, and repeat trouble in one place builds up.                                                                                                                                                                                                                   |
| D096 | Escapes are about sight: a tram ride hides the suspect, a calm walker is seen at 40 % range, and garages repaint only unseen.                                                        | Every escape is something the player does on the street, and each reuses the existing line-of-sight probe.                                                                                                                                                                                                                                                                            |
| D097 | No police helicopter or river police.                                                                                                                                                | A helicopter would cancel the lane escape, and the river has no pursuit play yet. Revisit if boats become drivable.                                                                                                                                                                                                                                                                   |
| D098 | Repaint garages are invented businesses whose door is fitted to the nearest wall facing a drivable street when the tile loads.                                                       | Anchors stay valid as the OSM data changes, and the door always sits on a real façade without hand-placed coordinates.                                                                                                                                                                                                                                                                |
| D099 | Fares start from hire ranks: a game-owned taxi at Rossio and tuk-tuk at the Sé, parked at the nearest kerb when the street loads.                                                    | A fare that needs a vehicle type must always offer one; traffic only sometimes passes a tuk-tuk, so a rank makes the job reliable.                                                                                                                                                                                                                                                    |
| D100 | Jobs share the story's stage rules (`mission-kit.ts`) instead of a separate activity engine.                                                                                         | One rule checker, one save format and one playthrough test loop cover story chapters and jobs alike.                                                                                                                                                                                                                                                                                  |
| D101 | Interiors are closed sets far below the city, drawn on their own camera layer behind a fade to black.                                                                                | No loading screen or second scene: the street keeps running around the door. The layer keeps the city off the draw list, and baked vertex lighting adds no lights, so entering recompiles no shader.                                                                                                                                                                                  |
| D102 | Only places that add play open: one safe house, one café and the repaint garages. Their doors are fitted to real façades like the garages.                                           | Each room carries a rule the street lacks (hide and save, heal and find work, repaint unseen). Generic enterable buildings would add walking without play.                                                                                                                                                                                                                            |
| D103 | Start new hardware sessions on Balanced. Recommend Fast for this tab after sustained slow frames at reduced resolution. Respect explicit choices.                                    | A short streaming hitch should not lower quality. The post targets can be released on Fast.                                                                                                                                                                                                                                                                                           |
| D104 | Index traffic out to 464 m independently of skyline detail. Use one opaque wall to reject a whole distant box only when it covers all corners.                                       | Traffic retires at 280 m. The extra margin preserves local routing. Separate walls could hide an open alley.                                                                                                                                                                                                                                                                          |
| D105 | Use an opt-in closed road for repeatable streaming comparisons. Keep the four district probes and memory runs in live traffic.                                                       | A queue stopped the first timed drive and triggered an arrest. Closed-road numbers do not represent traffic gameplay.                                                                                                                                                                                                                                                                 |
| D106 | Keep rider identity and heading across eviction, releasing the origin simulation.                                                                                                    | Carrying an unloaded crowd per tram retained pedestrian graphs in long sessions. The same rider can still leave at a loaded stop.                                                                                                                                                                                                                                                     |
| D107 | Keep service construction in `src/game/runtime.ts` and mutable driving and travel state in `runtime.play`.                                                                           | Changing cars and streaming a destination must update the handles seen by input, mission, recovery and browser QA code together.                                                                                                                                                                                                                                                      |
| D108 | Hide only street props between the driving camera and vehicle for the current draw.                                                                                                  | Shortening the camera boom at each narrow pole would jerk the view. Walls and ground still constrain the boom, and restoring transforms preserves signal updates.                                                                                                                                                                                                                     |
| D109 | Bake nearby lamp coverage into a local two-channel light field sampled by road, terrain and façade shaders; use wall brackets only where real streets lack mapped lamps.             | Hundreds of point lights would cost too much. The strongest-source field preserves slopes and avoids additive blowout, while the brackets keep invented furniture off narrow pavements and anchored to real façades.                                                                                                                                                                  |
| D110 | Ground Belém with surveyed masonry and shore-aware promenades.                                                                                                                       | The tower stands in the river, so fixed terrain cannot ground it. The OSM ring and footway keep the placement real; the shore rule serves the Tagus waterfront without hand-placed crowd points.                                                                                                                                                                                      |
| D111 | Model enclosed-car cabins as separately merged occupancy groups; bake or show them only when visible.                                                                                | Drivers make traffic legible, but parked cars must not appear occupied. Separation preserves the one-material body merge while allowing ownership state to toggle the cabin.                                                                                                                                                                                                          |
| D112 | Fit street props to visible walls and local road widths. Instance repeated models and share a single shop atlas.                                                                     | Clipped or steep walls may lack clearance for doors and pavement furniture. Leave those surfaces bare.                                                                                                                                                                                                                                                                                |
| D113 | Test the oriented car on narrow roads and keep live QA getters when the map opens.                                                                                                   | A uniform 1.6 m building margin excluded the Martim repaint bay. Spreading the QA object froze live readings after map use.                                                                                                                                                                                                                                                           |
| D114 | Store choices in the existing mission ledger, resolve routes on load and grant each reward only once.                                                                                | Replaying a chapter should not duplicate cash or erase earlier decisions.                                                                                                                                                                                                                                                                                                             |
| D115 | Store the model, paint, tune, jacket and postcard assignment in the existing save ledger. Reuse the registered vehicle on delivery while it remains loaded.                          | The car retains upgrades without duplicating physics bodies. Deliveries check space using the saved chassis size.                                                                                                                                                                                                                                                                     |
| D116 | Advance the forecast in simulation time and share instanced blades and umbrellas across the local crowd and fleet.                                                                   | Paused menus freeze the forecast. One active day lasts 48 minutes and preset overrides last one session.                                                                                                                                                                                                                                                                              |
| D117 | Keep synthesized music and street ambience local. Schedule equal-power fades and release outgoing radio nodes.                                                                       | Switching stations while paused must not stack inaudible voices or start playback without a user gesture.                                                                                                                                                                                                                                                                             |
| D118 | Append a versioned terrain and road pack to the existing Lisbon manifest and blend the carriageway into the bridge deck.                                                             | The older pack still needs the toll barrier. New terrain, GPS and landmarks must become available together.                                                                                                                                                                                                                                                                           |
| D119 | Keep input bindings independent from translated labels and share the same actions across keyboard and gamepad.                                                                       | Players need consistent control hints after remapping or restoring defaults.                                                                                                                                                                                                                                                                                                          |
| D120 | Bundle the generated packs at build time and serve the output from loopback HTTP.                                                                                                    | The game can run without external network access after world generation. Local HTTP keeps workers and WASM loading normally.                                                                                                                                                                                                                                                          |
| D121 | Run the playable stages in independent browser contexts on one server and retain stage logs when any check fails.                                                                    | An early failure should leave enough evidence to reproduce it without hiding results for the remaining stages.                                                                                                                                                                                                                                                                        |
| D122 | Keep queues and seated visitors anchored at mapped facilities and use distinct routes for passing runners and bicycles.                                                              | The café and stop should read as active places even when traffic is light.                                                                                                                                                                                                                                                                                                            |
| D123 | Share compact running gear, vary the body shell and choose the trailing distance by vehicle size.                                                                                    | The saloon can keep the hatchback draw budget while the bus needs a longer view.                                                                                                                                                                                                                                                                                                      |
| D124 | Bake shared-track intervals from oriented tram bodies, then check actual occupancy and give the nearer approach priority.                                                            | Route distance alone missed opposing trams on a folded loop. Short following blocks allow two same-direction services to use the long common route without a five-minute hold.                                                                                                                                                                                                        |
| D125 | Substitute explicit action tokens in notices and retain controller button state through pause transitions.                                                                           | Applying shortcut substitutions to free text could change Portuguese articles or substitute a swapped key twice.                                                                                                                                                                                                                                                                      |
| D126 | Share the ferry hull geometry across routes and substitute a simplified mesh beyond 350 m.                                                                                           | The distant mesh drops over 90% of triangles and wakes stop at 520 m. The foam fades below cruising speed.                                                                                                                                                                                                                                                                            |
| D127 | Use a ferry's land point for passenger access and retain saved wheel contact when restoring bridge checkpoints.                                                                      | The ferry can be 80 m offshore. Its turnaround has no landing. The last bridge gate is too close to the hillslope for a two-metre elevation heuristic.                                                                                                                                                                                                                                |
| D128 | Continue only full rectangular clips of the Tagus into the haze. Exclude the Almada corridor, irregular banks and islands.                                                           | The extract ends at x 1470 and z 3090. The terrain grid ends at 1500 and 3250. The correction stays in the renderer and leaves source chunks unchanged.                                                                                                                                                                                                                               |
| D129 | Split the mapped Cacilhas terminal into east and west masses before rendering, collision, routing and radar, then replace the centre with a purpose-built walkable deck.             | A hole in one generic footprint is ambiguous to the existing pipelines. Two clipped footprints preserve the outer walls while the deck controls collision and height at the ferry landing.                                                                                                                                                                                            |
| D130 | Invest visual realism in procedural material composition, instanced geometric relief and anatomically continuous characters before adding external assets.                           | The city must remain original, lightweight and reproducible. Shader/texture composition and instancing gave the largest visual gain while preserving streaming, batching and attribution constraints.                                                                                                                                                                                 |

## R9-F2 Procedural street realism stays instanced

Catenary, roof clutter and facade detail are generated procedurally from existing route, terrain and facade data rather than baked into the streamed tiles. This preserves the original-art rule, keeps the 2,116 generated chunks unchanged, and costs only a small number of instanced or rebuilt local meshes. Unmapped ground in Lisbon's close urban core defaults to pavement because missing OSM landuse is absence of data, not evidence of a lawn.

## R10 F5 Shared walking cycle

The hero skeleton and the crowd shader use the same leg lengths and heel-strike phase.
Compute joint angles once per visible person. The instanced shader bends both positions
and normals. A second draw reuses the visible instance buffer for soft foot shadows.
The clothing tint indices refer to the merged cloth group so changing a jacket preserves denim.

## R12 F6 Cais do Sodré and Tagus water

Replace the Cais do Sodré terminal footprint at render/collision time rather than editing
generated OSM chunks. The landmark owns the whole pier footprint because clipping it at
the x −750 chunk seam left triangular domestic walls in the river. Ferry-terminal massing
uses a bare-facade attribute: transport infrastructure should not receive the residential
window shader merely because it came through the building pipeline. Keep the boarding
landing on the gangway rather than at the vessel centreline, and reject any boarding point
inside the oriented hull. Water reflections remain analytic shader cues, not a second
scene render, because the Tagus already costs one draw per water-bearing chunk.

## R12 F7 Quality-tier world streaming

Scale streaming radius and LOD0 distance with the selected quality preset instead of using post-processing as the only tier difference. Cinematic keeps the full skyline; Balanced and Fast trade distant persistence for less dense-street geometry. Dynamic resolution still handles transient pressure before preset changes.

## R13 F8 Scene-depth photo depth of field

Photo depth of field samples a full-screen copy of the depth texture produced by the actual
scene render. Do not use the stock three.js `BokehPass` here: it renders the city a second
time with a depth override, cannot reproduce all custom instanced/skinned poses, and sampling
the original depth attachment after a composer swap forms a WebGL feedback loop. The copy
pass runs before the first buffer swap and costs one fullscreen draw only while the effect is
enabled. Gameplay camera overrides may carry a target field of view so photographic focal
length changes ease through the normal camera update rather than snapping.

## R13 F9 Night cloud deck

Night rain clouds should be shaped by domain-wrapped multi-octave value noise and lit faintly
by the city. Hard thresholding a single low-frequency noise lattice produced black geometric
slabs. Keep the warm-grey lift small: over Lisbon the cloud deck is visible in light pollution,
but it must still read as night weather rather than dusk.

## R14 F9.2 Sculpted vehicle shells

Apply plan taper as a post-pass to the extruded passenger-car body and derive arch-lip width
from the same function. Editing the source profile alone cannot represent plan-view narrowing,
while independent arch placement immediately exposed the old constant-width box. Keep visible
wheel detail in open rim rings and spokes, but pay for it by reducing tyre/sidewall radial
segments; close-ups need readable holes and spokes more than perfectly round hidden tyre edges.
Use a dark backing panel under transparent rear glass instead of another vehicle material, so
the rear screen reads without adding a per-car material/draw family. Vehicle realism remains
procedural and low-poly rather than manufacturer-specific.

## R14 F9.3 Dense street lighting

Use supplemental wall brackets even on streets with sparse centreline municipal lamps, because a
mapped pole several metres away does not light a narrow facade or footway in the same way. Keep
the effect in the existing analytic light-field texture and instanced brackets rather than adding
real-time lights; dense streets need broad warm coverage more than exact shadowed point lighting,
and the 60 fps budget leaves no room for hundreds of dynamic lights.

F9.4 applies head proportions to every head-bound piece before skin binding to preserve alignment during animation.

## F9.5 Passenger-car proportions

Apply inward rake in chassis space after material batching. This keeps the roof,
glass and pillars aligned while the centre of the windscreen stays on the wiper
plane. Swept fittings share the existing materials and leave collision extents alone.

## F9.6 First-frame deck support

Test candidate deck colliders directly after streaming. The physics world's spatial
index can still describe the previous neighbourhood until the next physics step.
Choose the highest support under the ray. Travel probes reach the riverbed while
ordinary movement keeps its two-metre drop limit.

## F9.7 First delivery guidance

Redirect the on-screen destination during the car lesson only. Keep the saved
objective at the shop so walking there still counts. The pin routes to a drivable
kerb inside the delivery radius. The opening test clicks the same button players
use, so it does not depend on the geographic extent of the loaded map.

## F9.8 Reversing near walls

As the boom shortens, shift aim from the road to the chassis and trade lost
distance for height. Probe the lifted path again to respect overhangs. Keep
the resting camera distance for every vehicle class. Bumper projection runs
only in camera audit mode.

## F9.9 Stone paving

Use the existing tyre noise source and a second bandpass feeding the engine
bus. Smooth the contact changes across kerbs and reduce rumble during skids.
Count wheels individually, excluding bridge decks and unloaded wheels. Use
the same mapped surface override for walking and driving. No grip values change.

## 2026-12-12 — Almada generation retry during visual-overhaul data build

The first `npm run world:almada` invocation failed with a transient Overpass HTTP 504 before writing `.cache/almada/osm.json`. Retrying the unchanged command succeeded and cached the response, after which `npm run chunks:build` completed. No generated-data step was skipped.

## 2026-12-12 Visual-overhaul foundations

- Keep the blessed visual baselines as quality-0.85 JPEG rather than raw PNG so the repository does not grow by hundreds of megabytes; raw captures stay in `.cache`.
- Use restrained adaptive exposure (0.72–1.22× around the Lisbon exposure) so interior/night adaptation cannot wash out golden-hour limestone.
- Stabilise the existing single sun shadow first with light-space texel snapping before attempting full CSM integration. This avoids shadow swim without risking every custom streamed material.
- Self-host only Latin and Latin-Extended OFL subsets of Fraunces and Inter. This gives the interface a stable identity with Portuguese diacritics while adding about 254 KB of font data.

## 2026-12-13 Visual-overhaul world data for this isolated worktree

Use the documented APFS clone of the generated `public/lisbon` and `public/world`
packs instead of waiting for a full network regeneration inside this fresh T3
worktree. The clone source is the scratch output directory named in
`docs/handoff-gta-lisbon.md`, not another live worktree or the primary checkout.
The packs are gitignored generated data products and retain their existing OSM,
Copernicus and municipal-source attribution. A network regeneration was started
first, but was still in Overpass acquisition after about twenty minutes; visual
verification was the critical path. This choice does not alter source data,
missions or generated-pack provenance.

## 2026-12-13 · R0 fixed-view repeatability

Two independent dev boots of the R0.6 capture rig on 422c5cb plus the rig changes,
Apple M4, Chromium 159.0.8154.6 ANGLE Metal, High 1920×1080, LISBOA_PORT=5291.
Ran `node tools/visual/capture.mjs .cache/repeat1 --only=praca-overview,hero-car-wheel,hero-car-interior,chase-80,settings-controls,motorbike-close`
and `node tools/visual/capture.mjs .cache/repeat2 --only=praca-overview,hero-car-interior`.
Compared just Praça (the interior framing changed) with
`npm run vis:sheet -- .cache/noise-a .cache/repeat2 .cache/noise` after copying
the first Praça PNG to .cache/noise-a. The diff-math comparison after JPEG
normalisation and half-size sampling gave correlation 0.99923734, luma mean
absolute difference 0.79746, RGB mean absolute difference 0.85408 and changed
pixel fraction 0.006447. The exact values are in tools/visual/thresholds.json.
This is one reference pair. Different weather, moving UI and other presets still
need independent checks before setting final tolerances.

## 2026-12-13 · Independent whole-frame timing

An exploratory High 1080p Chromium Metal run on the M4 with another capture
running produced summed elapsed queries of 128.38 ms at a mean 29.67 ms frame
interval. The overlapping run is excluded from evidence. Summing per-pass
elapsed queries is unreliable on this configuration. Take a separate whole
frame query every fifth render, so that timing coverage rotates relative to
the shadow cadence. Continue to show raw pass intervals and flag overruns.

## 2026-12-13 · R3 radiometry

The direct beam uses 30,000 lux per linear unit and an unattenuated reference
of 103,500 lux at the zenith. These are calibration choices. The sky probe
and vehicle paint now share a PMREM target, refreshed for half a degree of
sun motion or a quantized weather change. The ground bounce model uses an
approximate limestone footprint around the Praça. It does not yet sample
every district's terrain.

The scene alpha channel carries a protected light fraction for opaque lit
materials up to the GTAO composite. Unmodified opaque fragments retain full
protection. The grade restores opaque output alpha. The exposure meter
smooths EV on every frame, independently of the luminance readback cadence.

### R1 · Metal timing isolation · 2026-12-13

On Apple M4 with Chromium 159.0.8154.6 ANGLE Metal, running
`node tools/perf/query-calibration.mjs` at 1920×1080 places an 8×8 draw after a
full-screen draw, then repeats after four full-screen draws. With pooled
queries and no flush, the tiny draws reported 2.79 and 16.72 ms respectively.
The matched full-size workloads reported 2.79 and 16.68 ms. Fresh queries and
explicit flushes show the same effect. See docs/perf/r1-query-calibration.json.
Individual elapsed queries on this backend cannot isolate the cost of the
shader inside a busy command buffer. Keep independent whole-frame samples,
retain raw interval failures, and use controlled A/B captures to test changes.
Never divide the reported total between passes or increase the budgets to fit.

### R1/R2 · Fenced pass timing and timer trust · 2026-12-13

The calibration above shows that even whole-frame elapsed queries on ANGLE
Metal include queued work from earlier in the command buffer. The High scale
controller divided that reading by the 12.5 ms budget and drove the internal
resolution to its 0.6 floor (1152×648), while every frame met vsync. That
sacrificed image quality on the wrong evidence.

Decision: `exclusiveGpuTiming()` marks query timing on ANGLE Metal as
inclusive (src/rendering/gpu-timer.ts). Dynamic resolution and the Auto
benchmark then fall back to frame pacing, as they already do without the
extension. Budget evidence on such a backend comes from `FencedTimer`
(src/rendering/fenced-timer.ts). In a separate 60-frame QA window after the
frame-time sample, it drains the queue with a one-pixel readback (Chromium implements WebGL `finish()` as a flush) at each pass
boundary. It also subtracts an empty round trip. The result sums waits at pass boundaries.
Commands can already have executed during CPU submission, and forced flushes
can add work. The sum is neither a bound on GPU time nor a presentation interval.
The gate (`trustedGpu` in tools/perf/capture-budgets.mjs) uses the fenced
sample only when queries are inclusive. Budgets are unchanged.

## R14.2 · Frame-pacing resolution fallback judges windows, not bursts · 2026-12-13

Without a trusted GPU timer (ANGLE Metal), `createGpuScaleController` fell back
to frame time and stepped down after 180 ms of late frames. Each step calls
`WebGLRenderer.setSize` and reallocates every post target. On Apple M4 that
costs 80–120 ms, shown in a CDP profile as `adapt → resize → setSize` at 2.4–2.7 %
of samples. The hitch made the next frames late, which triggered another step.
The fallback now judges one-second windows. It steps down when at least 30 %
of a window's frames are later than 1.5× the refresh interval. It steps up after
three consecutive windows with no more than 3 % late frames. After any change
it ignores 1.5 s. The trusted-GPU branch is unchanged. Measurement is in
HANDOFF.md.

## 2026-12-13 · R17 capture resource limits

The linked-program ceiling is 192 per hardware preset. The archived R0 manifests
under docs/perf peak at 123, 127, 132 and 133 linked programs from Low through
Ultra. The r27 pre-change Ultra sample at e1f9008 reaches 165. The ceiling
allows additional weather and transit variants while keeping unexpected growth
visible. It does not replace checking for new programs after warm-up.

Preserve High's 512 MiB texture limit. Set Low and Medium to one quarter
and one half of that allowance, and Ultra to 640 MiB to accommodate the
larger buffers and shadow maps. These are engineering limits on tracked
texture storage, not measures of total GPU memory. Pausing retains GPU
resources, so audit them on menus even when WebGL submits no draws.

### R11 · Private compact geometry

Keep the existing fleet geometry and its test limits for traffic. The
single player starter uses a separately tested close-range body and wheels.
The local mesh count and command are in HANDOFF.md. This gives the cabin
a continuous opening and leaves the door frames, seats and dash visible
when parked. The new upper bound is provisional until the in-city GPU,
shadow and traffic measurements pass. No existing triangle budget changed.

## 2026-12-13 · R12.1 Temporal anti-aliasing is the High and Ultra default

High and Ultra now default to `taa`. SMAA and MSAA + SMAA stay selectable in
Settings. Low keeps FXAA and Medium keeps SMAA. Both are cheaper than a second
full-resolution history and a motion pass, and neither preset targets the
wire and railing detail TAA exists for. The test "resolves High and Ultra
temporally" replaces the old "morphological filtering on cinematic-class
presets" test.

The design (src/rendering/taa.ts):

- an 8-point Halton(2,3) jitter on the scene draw and GTAO;
- reprojection from the difference of the unjittered current and previous
  view-projections;
- a motion-vector pass for vehicles, trams, ferries and the skinned player
  (render layer 9);
- YCoCg variance clipping, then sharpening through the existing sharpen pass.

Instanced crowds write no motion vectors. Clipping alone keeps them
ghost-free at walking speed.

The weight of the current frame eases from 0.04 to 0.006 over 64 frames of a
motionless camera. The resolve then converges on the supersampled image
instead of carrying a few percent of each jitter offset.

Evidence, from `node tools/visual/shimmer.mjs docs/perf/r12-shimmer.json
--preset=high --aa=smaa,taa --frames=300` on tram-wires-chiado at 1920×1080:

- The slow 4° pan has 69 % less second-difference shimmer with TAA, against
  SMAA (the R0 default).
- On a still camera both modes sit below one 8-bit luma step. Std-dev is 0.112
  for SMAA and 0.166 for TAA on a frozen world, and 0.321 and 0.243 on a live
  world.

The brief's "≥ 50 % static reduction" therefore does not hold. SMAA is
deterministic on a frozen frame, so no temporal method can halve its sub-LSB
residue. On a pan, per-pixel std-dev mostly measures the image moving (31 luma
in both modes), so the second difference is the shimmer measure there. Both
measures are recorded.

The chase strip (`tools/visual/chase-strip.mjs`, 80 km/h coastal route) shows
the hero car as sharp as SMAA once motion vectors are drawn.

QA readback runs now hold dynamic resolution (`play.qaMeasuring`). Without the
hold, a readback stall resized the buffers and reset TAA history mid-run.

## 2026-12-13 · R12.4 Gather depth of field replaces BokehShader v1

Photo mode and the new gameplay option both use one circle-of-confusion
gather pass (src/rendering/depth-of-field.ts). It follows Gustafsson's
single-pass spiral: each tap spreads its own blur disc over the centre pixel.
A tap behind the centre may spread no further than twice the centre's own
disc. As a result:

- the near field bleeds over a sharp subject;
- a sharp subject keeps its edge against a blurred background;
- the aperture is round;
- the pass runs in linear HDR before bloom, so highlights form discs.

The circle of confusion follows the thin-lens shape aperture × 60 × (z − focus) / z.
The photo slider's maximum aperture of 0.00018 saturates at about 1 % of the
width, the same reach the BokehShader setting had. A gather of about 64 taps
covers the full radius.

The gameplay "Distant blur" (Desfocagem ao longe) is off by default. It blurs
only beyond 140 m, by at most 0.22 % of the width. It is meant as a soft
atmospheric cue, not a tilt-shift effect.

## 2026-12-13 · R12.5 Motion blur only while driving

Motion blur (src/rendering/motion-blur.ts) reconstructs per-pixel velocity:

- camera motion from depth and the previous view-projection;
- object motion from the TAA motion vectors.

It then reduces velocity to 16-pixel tile maxima and a 3×3 neighbourhood
maximum, and gathers 10 depth-weighted taps along the dominant direction
(McGuire et al. 2012).

- The strength is a fraction of a 60 Hz frame: 0.18 on High and 0.25 on
  Ultra, as the presets already declared. Low and Medium are 0.
- The blur is scaled by the real frame interval, between 0.5× and 2×, so 120 Hz
  does not halve it and a hitch does not smear the screen.
- It is clamped to 2.5 % of the width.
- It runs only while the player drives (not on foot, in transit, in photo
  mode or in menus).
- It is off when Settings → "Motion blur while driving" is off, when Reduce
  motion is on, or when the system prefers reduced motion.
- The followed car carries its own motion vectors, so it stays sharp while
  the street streaks.

## 2026-12-14 · R12.3 ACES stays the default tone map

Compared ACES, AgX and Neutral (`?tone=` override, `src/rendering/tone-mapping.ts`) on the ten hardest views: praca-overview, golden-hour-praca, rain-night-augusta, storm-baixa, fog-dawn-cais, tagus-glitter, belem-backlit, bairro-alto-night, cais-quay-sunset and night-river. Captured on High at 1920×1080 (render scale 0.85) in Chromium 159.0.8154.6 with ANGLE Metal on an Apple M4, using a production build of 373aa27 plus the R12.4/R12.5 working tree. Sheets: `docs/screenshots/rev/R12/tone-1.jpg` and `tone-2.jpg`. Numbers: `docs/perf/r12-tone.json`.

| Tone map | Mean saturation | Luma p1 | p50   | p99   | Clipped % | Crushed % |
| -------- | --------------- | ------- | ----- | ----- | --------- | --------- |
| ACES     | 0.350           | 0.143   | 0.387 | 0.722 | 0.0       | 3.17      |
| AgX      | 0.289           | 0.184   | 0.395 | 0.656 | 0.0       | 2.14      |
| Neutral  | 0.476           | 0.110   | 0.328 | 0.655 | 0.0       | 2.28      |

- **AgX** greys every scene. Golden hour and the Cais sunset lose their warmth, and the p99 drops from 0.72 to 0.66, so window glow and sun glints look dull.
- **Neutral** gives the bluest daytime skies, but oversaturates nights (night-river mean saturation 0.89, against 0.64 for ACES). The ferry lights there and the sun disc at cais-quay-sunset lose their highlight roll-off.
- **ACES** has the widest usable range (p1–p99 span 0.579, against 0.472 for AgX and 0.545 for Neutral) and no clipping in any view. The grade, LUT looks and exposure compensation are already tuned against it.

ACES stays the default. Its cost is deeper night shadows: bairro-alto-night crushes 17.0 % of pixels, against 13.3 % for AgX and 13.9 % for Neutral. The night exposure lift and the LUT looks address that, not a different curve. `?tone=agx` and `?tone=neutral` remain available for evaluation.

## 2026-12-14 · R13.5 Camera routes the car can actually drive

The prompt names three routes: Baixa to Belém along the river, the Alfama climb to Graça, and the Chiado and Bica descent. `tools/play/camera-routes-plan.mjs` plans each one on `public/lisbon/road-graph.json` and writes `tools/play/camera-routes.json`. `tools/play/camera-routes.mjs` then drives each route with the QA autopilot in a fresh page. Two of the three needed changes before the autopilot could finish them. Both changes are recorded in `docs/qa/visual-bugs.md` (R13.5).

- **The Bica is replaced by Rua do Alecrim.** Rua Marechal Saldanha, the only drivable way into the Bica from Chiado, is blocked by a generated building at (−842, −360), so the car stops there on every run. The "chiado" route descends instead from Praça Luís de Camões through Rua da Misericórdia and Rua do Alecrim to the river. That is 477 m and about 35 m of fall, the steepest drivable descent next to the Bica. The prompt's pitch-variance target ("on the Bica descent") is judged on this route.
- **The Alfama route goes by São Tomé.** Escolas Gerais is narrower than the car at (688, −676). The route goes Rua Augusto Rosa → Limoeiro → Portas do Sol → São Tomé → Menino Deus → Rodrigues de Freitas → Calçada da Graça → Largo da Graça (901 m). It is driven at 7 m/s with the autopilot path offset 1.2 m to the left: at the Limoeiro bend the facades crowd the graph centreline at (525, −472) and catch the right-hand mirror otherwise.
- **Speeds:** 22 m/s along the river (79 km/h), 7 m/s in Alfama and 11 m/s down Alecrim. R0 and final use the same routes, speeds and offsets, so the comparison is like for like.
- **R0 bundle:** a copy of the source with `src/game/game-camera.ts` taken from `3a1f779^` (the first-order lerp camera, before the critical springs) and the spring module removed. It is built into `.cache/dist-r0cam`.
- **Metrics** (`tools/play/camera-metrics.mjs`, unit-tested):
  - Jerk is the third non-uniform finite difference of the camera position, using the real frame interval. Teleports, gaps and frames under 0.1 ms are skipped.
  - Pitch variance is the variance (deg²) of the look pitch minus its 1 s centred moving average. This is the horizon wobble, not the slope of the road.
  - A clip frame is one where the camera audit reports the eye inside geometry.
- **The horizon is held, not aimed.**
  - **What the springs broke.** The critical springs (R13.1) cut jerk, but they made the horizon tilt more than R0. Raw pitch variance on the Alecrim descent went from 0.0131 to 0.194 deg². The eye spring (ω 7) and the target spring (ω 10) lag by different amounts, 2v/ω each. A look-at between them therefore pitches with every change of speed and grade.
  - **First attempt.** One shared height filter for the eye and the aim point made jerk p99 worse on every route: 799 on the river, 532 in Alfama, 1930 on the descent. The speed-dependent eye lift bypassed the filter. It was reverted.
  - **What shipped.** While driving, the look pitch is now a critical spring (ω 3.5) towards the rig's rest angle (`restChasePitch`: eye 4.1 m up, aim 1.4 m up, 9.1 m apart, plus vehicle length and manual orbit). Hills and speed still move the eye through its spring, so the camera rises and falls with the road, but the view does not tilt.
  - **When it stands aside.** It yields to a plain look-at when the boom is shortened by a wall, in the tight-corner framing, on rides and in aerial view.
  - **Results.** On the same routes as R0 (High, 1280×720, Chromium 159 ANGLE Metal, Apple M4, production builds served locally):

    | Route           | Jerk p99               | Pitch variance (deg²) | Clip frames |
    | --------------- | ---------------------- | --------------------- | ----------- |
    | River           | 113.35 → 52.77 (−53 %) | 0.0205 → < 0.00005    | 0           |
    | Alfama          | 183.37 → 32.11 (−82 %) | 0.0085 → 0.0009       | 0           |
    | Alecrim descent | 164.84 → 36.85 (−78 %) | 0.0131 → < 0.00005    | 0           |

    Numbers are in `docs/perf/r13-camera-routes.json`.

## 2026-12-14 · R12 The static shimmer target cannot be met by a jittered resolve

R12.1 asks for a ≥ 50 % cut in edge-pixel flicker, versus the R0 SMAA image, in both a static and a slow-pan capture of `tram-wires-chiado`. The pan target is met. The static target is not met, and tuning cannot meet it.

- **Method.** `LISBOA_PORT=5291 node tools/visual/shimmer.mjs <out> --preset=high --aa=<mode> --frames=200 [--taa=…]`.
  - Setup: production build of ae31047, Apple M4 (10 cores), Chromium 159.0.8154.6 with ANGLE Metal, scene buffer 1632×918.
  - Each run takes 200 frames after 120 warm-up frames.
  - Values are edge second difference / edge std-dev, in 8-bit luma steps.
  - All runs are in `docs/perf/r12-shimmer-static.json`.

  | Mode                               | Frozen world  | Live world, still camera (std-dev) | Pan (second difference) |
  | ---------------------------------- | ------------- | ---------------------------------- | ----------------------- |
  | SMAA (R0 default)                  | 0.005 / 0.104 | 0.262                              | 3.148                   |
  | TAA as shipped                     | 0.095 / 0.133 | 0.215                              | 0.975 (−69 %)           |
  | TAA, clip γ 4, no post-TAA sharpen | 0.080 / 0.121 | 0.167 and 0.189 (two runs)         | 0.917 (−71 %)           |
  | TAA, settled blend 0.002           | 0.056 / 0.322 | 0.274                              | 0.977                   |

- **Why the static target is out of reach.**
  - **Frozen world.** SMAA renders the same pixels every frame, so its second difference is effectively zero. A jittered resolve always carries a residual of its jitter cycle. Lowering the settled blend shrinks that residual, but the history then drifts for longer: std-dev rises to 0.32.
  - **Live world** (people, water, swaying foliage). The best tuning is 28–36 % below SMAA, short of 50 %. Most of what remains is real content change, not aliasing.
  - **Scale.** Every static value here is below one 8-bit step.
- **Decision.**
  - Keep the shipped TAA settings. Wider clipping (γ 4–5) and dropping the 0.05 post-TAA sharpen buy about 20 % less live flicker. The cost is a softer image and a higher ghosting risk on the hero car. The chase-strip check (`docs/perf/r12-chase-car.jpg`) was done with the shipped settings.
  - The R12 shimmer acceptance is recorded as met for motion and not met for a still camera, for the reasons above.

## 2026-12-23 · Blender models ship as quantised JSON modules

- **Decision.** Hero assets are authored as Blender Python in `tools/blender` and exported to `src/art/*.json`: 16-bit positions, byte normals and UVs, and optional vertex colours in base64.
- **Why not glTF.** Vehicle, rig and street constructors are synchronous and unit-tested in Node. A JSON import keeps them so, needs no loader and maps parts onto the live paint materials by name.
- **Cost.** The files are committed so a build does not need Blender. `torreao.json` is the largest at about 1 MB before compression. Vite splits them into the chunks that use them.
- **Limits kept.** Traffic cars stay under 5,000 triangles, the player under 20,000 and each street piece under 400.
- **Pavilions.** The Torreões are an interpretation on the mapped squares and mapped height, not a survey.

## 2026-12-24 · Two levels of detail for the crowd

- **Decision.** People within 28 m of the camera use the full figure; the rest use a 916 triangle one with the same part names, joints and bend bands, so one shader poses both.
- **Cost.** One extra draw call. The near layer's instance matrices still list everyone, near first, because contact shadows read that buffer.
- **Scope.** The split needs a camera. Callers that pass only a focus point get full figures.

## 2026-12-24 · Belém Tower follows its mapped axis

- **Decision.** The model uses the survey's local axes: +X over the river, tower at −X. The wall line sits just inside OSM way 24341353, and the door is where way 118490306 arrives.
- **Why.** The previous model put the bastion on the outline's short axis, so the footbridge met a blank corner.
- **Limits kept.** One draw call and under 20,000 triangles.

## 2026-12-24 · D. José I is one sculpt with a light casting for distance

- **Decision.** `tools/blender/statue.py` melts overlapping solids into single skins, bakes occlusion and weathering into vertex colours, and exports a full sculpt (about 62,000 triangles) and a light one (about 8,600). The game swaps at 75 m. Each is two draw calls, stone and bronze.
- **Composition.** It follows the real monument: limestone flank groups, the horse to the west and the elephant to the east, with the king facing the river. Poses and carving are an original interpretation, not a survey. The groups were bronze before.
- **Collision.** Physics uses plain blocks for the steps, plinths, shaft and groups instead of the sculpted skin.

## 2026-12-26 · Transit detail and street height

- Keep simple colliders independent of the rolling stock. At each axle sample the graded street plus the rail head, not the interpolated terrain at the ends of the body. Pitch the chassis with those contacts and keep the three cabin floors upright.
- Glória and Lavra use 3.15 m physical half-lengths, but keep the 4.4 m approach envelope for road traffic. Check oriented rail footprints during fast travel and resets even before physics has streamed the destination. A small paint-coloured fill after dusk keeps the livery visible outside streetlamp pools without adding lights or draws.
- Load each GLB on approach, share baked surfaces and materials between cars, and retain the procedural model while waiting, on failure or under `?models=0`. Swap to the lighter cast at 55 m for the funiculars, 70 m for the tram and 260 m for the ferry, scaled by the live preset with 6% hysteresis.
- The detailed/distant triangle counts are Bica 26,708/1,188, Glória 26,908/1,188, Lavra 26,700/1,188, 28E 33,164/1,688 and ferry 45,266/1,998. `src/transit/lisbon/exports.test.ts` parses the committed files and checks both levels.

## 2026-12-26 · Landmark detail and visits

- Keep the local Praça pavilions, D. José I and Belém Tower. Use the baked arch above the existing collision openings. It switches at 48/110 m, while column thresholds depend on height. Scale the distances with the active preset, with 8% hysteresis. The other landmarks use near and far casts; repeated bays and towers share instances by 48 m section. Bake one part at a time, upgrade at most one waiting landmark per frame, and release shared buffers only after the last site unloads. `?models=0` keeps the stand-ins.
- Fit the museum ships to their mapped axes. The original 8 m basin margin crossed a service road and nearby buildings. Keep 0.85 m instead, with a fitted stone wall around each local water level, without excavating the coarse terrain under neighbouring roads. Near/far triangles: frigate 14,260/3,218, submarine 6,496/2,110, dock 576/96, crane 5,356/1,504.
- Pin the selected lift tower from F until return. Its walkway and the fallback have different landing heights. A separate 5,340-triangle moving cabin travels between them on the selected tower. Museum rooms use the entrance's streaming area, 160 m above the street, with separate deck and wall collision. Keep the exterior exit for saved character positions. Load the room fittings only near visits or filling stations; the 156-triangle petrol sign is already smaller than a separate distant model warrants.

- Put the light construction details last in the site's single geometry. Cut the draw range beyond 120 m and restore it inside 108 m, scaling both with the preset and measuring from the site bounds. Keep the fence collider, frame and crane independent of that choice. Small sites under 24 m² get a barrier without an oversized frame. The 62 sites drop from 382,814 to 72,506 triangles at distance.
- Grow typed position, colour and normal buffers geometrically, cache repeated colours and look up bridge stations by binary search. These preserve bridge vertex and instance data. For painted metal use the transformed instance normal and illuminate dark pigments at night without washing out the lighter stone.

## 2026-12-26 · Input, sound and street activities

- Keep the local five radio formats as the base catalogue. Add Fanal and Tasca to the playable lineup at 95.7 and 102.8 MHz to avoid tuning two stations to one frequency. Ambient fado belongs to Alfama at night; the radio is independent.
- Send touch and controller commands through the current bindings. Give dedicated weapon bindings priority over the default on-foot D-pad and armed trigger shortcuts. A button held across a context change must be released before it can issue a different command.
- Use the existing deck, terrain and shoreline queries for recovery instead of installing a second water mask. Retain up to three spaced, grounded poses and revalidate the landing before putting the player back.
- Build the original 0.21 m radius ball as 296 triangles and its wrist reel as 80. A single close mesh for each is cheaper than an additional distance tier for a hand-held object on a four-metre cord. Load both only on first use and keep the same swept sphere for both render paths.
- Apply the photo filter to the canvas preview and to the PNG pixels, never to the HUD. Restore the prior weather, game time, wetness and canvas filter on exit. Travel closes the map only once the game accepts the request.
- Let Escape cancel a pending phone or map request before it reaches the pause menu. Only the current request may mount the road graph UI or reset its loading state. Keep the character switch focusable while the wheel owns input so it can receive focus synchronously on dismissal.

## Vehicle strikes · 26 December 2026

- Keep Rapier's low, simple chassis for driving. It stops below the side windows. For firing, bound the ray by the nearest street or transit obstruction, then test the full vehicle meshes, including when the renderer substitutes a distant shell. Use just the box for the per-frame arm pose. A second ray from the player stops the camera from shooting round corners.
- Use the connectivity of each car's own glass rather than an extra model per damage state. Side and rear panes drop out of the index. Laminated windscreens hold five stars; the sixth shot opens the pane. The coach's continuous wrap retains its cracks. Dark lenses reuse the original moving vertices. A damaged front light also reduces light thrown on the street.
- Project the Blender patches onto the struck triangles. Keep at most 24 patches in one extra draw per damaged car, moving with dents, and 48 instanced chips on static scenery. A puncture changes the Rapier wheel radius, traction and drag. Wheel, glass and panel state belongs to the live car, not the saved model and paint; retrieving a stored car or restoring a driving checkpoint repairs it.
- A garage repairs a damaged car without changing its paint for 40% of the respray price when the driver is not wanted. A wanted driver still needs to lose sight of the patrol and pay for a full respray. Hits on other people's cars can incur a witnessed crime in addition to the sound of the shot.
- The night sky reflection is already much darker than the daytime map. Multiplying it by 0.12 again made the bonnet read as black in the Praça. Increasing the ambient or hemisphere light washed out the paving before the car was legible. Instead, keep daylight reflections at 1 and ease up to 2.4 on vehicle materials at full night.

## Through traffic · 26 December 2026

- A marked lane is not proof of physical clearance. In Travessa das Mercês one lane centre came within a centimetre of a wall. Test a pitched corridor against the actual streamed facades and fixed landmarks, including immediately after a tile change. Moving trams still use the live hazard sweep. Sample the street under each lane at one-metre intervals for the first and last five metres: the Glória approach had a 0.69 m step at a deck edge. Reject steps over 0.32 m. This does not alter the ground or restrict the player.
- Automatic spawns need ten traversable links ahead, without reversing down the same edge or turning onto a footway. Check only requested streets and remember results by vehicle type and direction until the road index changes. When an index change leaves less road ahead, prefer the longest usable continuation. Keep explicit placements and responding police separate. The 12 m coach cannot climb out of the 18% breakover on Avenida da Liberdade once its driven wheels hang free: limit it to 14% grades and turns under 0.95 radians, compared with 1.9 radians for smaller vehicles.
- Keep the current lane through splits when possible. Choose the open exit lane before crossing short connectors and check the diagonal across a bend, using the outside lane if a tight inside corner would clip a building. Brake for the approaching change of heading, steer towards the next street and allow for the intersection of the offset lanes. The delivery van needs earlier and stronger steering because of its longer wheelbase. Neither the density target nor the 24 s stuck timeout changed.

## Cold landmark loading · 26 December 2026

- Install each construction perimeter before testing a landing. Contiguous hoarding panels on the same edge share one collider, with the posts retained. Assemble the steelwork and slabs nearest the focus first, using fence bounds rather than the centre of a large plot. Finish one site or upgrade one waiting landmark per game frame. If the harbour model arrives later, skip the fallback crane at the start of the draw range and add the Blender crane without rebuilding the fence or the site.
- Count unfinished frames in travel and fixed-view settle checks. Travel owns the landmark focus as well as tile streaming until the reveal ends. A pinned QA camera otherwise caused a second build of the destination while the old view was still active. Changes to visible geometry invalidate the staggered shadow updates without changing their cadence.
- Keep each JSON decode editable. Expand the quantised arrays directly. Bake GLB parts into independent shading slots without cloning unused attributes or recalculating bounds for every intermediate mesh. On warm arch swaps, install the same full-resolution passage and the three cached Blender levels, not the hidden fallback carvings. If any level is missing, keep the complete fallback.

## Travelling between streamed streets · 26 December 2026

- Do not integrate physics against the departing street while streaming replaces its colliders. Hold the simulation and camera, advancing the frame baseline so the next tick does not catch up the gap. Once placed, finish one queued worksite per tick under cover before resuming normal rendering. Keep the existing three-interval stability requirement and three-second timeout. A parked owned vehicle needs loaded terrain as well as proximity before it wakes.
- The wanted system owns the star count. The patrol's 0.2 s sight interval must not delay a changed level, a repaint, a mission alert or a cleared search. Expose the current wanted state without constructing a whole sorted gameplay snapshot for each check.
- Advancing a service moves all its cars. Place them on the same axle samples or ferry bob as live play. A distant QA stop can provide coordinates and heading without a height; never substitute the previous stop's height. For a passenger, stream the destination and place the stopped service again before returning the ride.

## Lit traffic at distance · 26 December 2026

- Rain and darkness must not bring every vehicle back to full detail. Reuse the painted shell and cheap tyres, grouping the two lenses last in the same buffer. Daylight uses one material over the entire buffer. At night the two extra groups reuse that vehicle's own live lamp materials and normalized byte UVs, including the tail texture. Keep the shared shell on the street reflection and lighting path: a diffuse-only proxy went almost black under lamps.
- Switch out at 74 m with the lights on, 56 m otherwise; switch back 8 m closer. Keep the full rig for riders, beacons, broken glazing or lamps, smoking vehicles and handover to the player. These are renderer thresholds, not simulation or collision distances.

## Swarm merge · 27 December 2026

- Fetch graded ground in regions of 8 × 8 tiles. `roadworks.bin` stays for tools and for city packs built before
  the regions. A region that fails to arrive fails its tile, and the next tile to need it asks again.
- Use continuous streets with this line's paint, stairs and kerbs. The supplement carries junction neighbours, street
  margins and curved deck profiles. The mesh costs more than the old strips and less than `main`'s.
- Arrive only where live decks and freshly streamed walls leave room, and refuse destinations over water.
  Distant landmarks are built in stages, but local collision is finished before landing.
- The player and single-track conflicts stop a tram outright. Behind other obstacles it creeps after a wait.
- Retry restores the stage, clock and search without refunding charges. Loading is refused aboard transit.
- Compare returns to the Praça after matching live vehicles that are present on only some visits. Detached
  buffers and extra copies always count, and the raw figures stay in the report.
- Check Bica for people nearby, not in the opening view. The crowd now walks, so the first frame may be empty.
- Lessons teach one step at a time on the current device. Help stays in the menu.
