# LISBOA status

R3 bakes sky view into the Praça arcades and lands sunlit to shaded paving at 3.4–5.5:1. R16 adds colour-vision, caption, contrast, field-of-view and flashing settings, with a passing e2e audit.

F9.9 adds calçada rumble per grounded wheel and uses the same mapped setts for footsteps and tyre grip.

F9.8 raises the chase camera when reversing close to a wall. Seven keyboard routes now measure the lower rear bumper.

F9.7 guides the player to the car, then marks the print shop on the live map. Selecting the pin fits the route to the screen.

F9.6 connects the Cais do Sodré gangway to the ferry marker. The terminal check verifies the player stays on the marked landing and pontoon after streaming.

F9.5 reshapes passenger-car glass, pillars, grille, lamps and bumper returns. Both fixed views averaged 60 fps at 1080p Cinematic on M4. The story audit exposed a gap between the north-bank gangway and the Cais ferry landing.

F9.4 adjusts the player silhouette, eyes, collar and satchel. Both 1080p portrait views held 60 fps on M4.

The playable real-data preview is served at `http://127.0.0.1:5173/`. It opens at the title screen. `/?world=lisbon` starts at Praça do Comércio with street and city views.

F9.3 fills dense night streets with closer wall-bracket coverage and stronger warm lamp spill on
facades and calcada while keeping the analytic single-texture light field. The fixed Rua Augusta
view held 60 fps at 1920x1080 Cinematic on Apple M4 with zero browser errors.

F9.2 gives close-up passenger cars tapered nose/tail shells, taper-following arch lips,
framed rear glass, thinner pillars, visible side glazing, shoulder/trim breaks and open-spoke
wheels without raising the fixed-scene cost. The deterministic hatchback is 20 meshes and
4,540 triangles. Vitest baseline is 1005 passing plus one skip. See the
[current handoff](docs/handoff-gta-lisbon.md#f92-close-up-passenger-car-sculpture-c8cbe5a).

F9.1 breaks the hard black night-rain cloud slabs into warped multi-octave cloud shapes and
adds dim warm-grey city illumination. Photo-mode rain now composes wet cobblestones immediately
even while the clock is frozen. The fixed rainy Rua Augusta view still held 60 fps at
1920x1080 Cinematic on Apple M4.

F8 adds a cinematic photo mode on O with a free camera, time and weather control, focus/depth
of field, lens zoom, hidden interface and PNG capture. It uses one depth copy of the real scene
render rather than a second scene render. The driving chase camera now wraps and damps heading
changes smoothly. At 1920x1080 Cinematic on Apple M4 the five photo-mode district views held
60 fps (p95 16.7-16.8 ms); unit baseline is 1003 passing plus one skip. See the
[current handoff](docs/handoff-gta-lisbon.md#f8-cinematic-photo-mode-and-smooth-chase-camera).

R8 verified the C12 interiors in `6de9f64`. C13 adds automatic quality fallback, traffic
detail levels and conservative occlusion. The M4 held 60 fps across four native 1080p poses.
The recorded 6.55 km closed-road run had zero intervals above 50 ms, down from three.
All four final 3× CPU probes reached 60 fps after earlier misses in Baixa. A physical 2020
laptop remains unmeasured. The 30-minute memory run passed after releasing furniture instance
buffers and evicted pedestrian networks on 28E. Unit baseline is 858 passing, one skipped.
[Results and methodology](docs/history/lisbon-performance.md#r8-c13-performance)

C14 split runtime setup, car interaction, travel, interiors, police outcomes, camera, audio,
settings and QA from the frame loop. The split reduced the entry point from 2,619 to 1,003 lines.
D1 clears nearby signals, lamps, trees, signs and Praça furniture from the driving camera.
The reported red polygon came from the traffic light on the cross street. D2 replaces the flat
lamp discs with a local street-light field sampled by roads, terrain and façades, adds original
wall lanterns where central streets lack mapped lamps, and rebuilds vehicle lamp housings and
beam falloff. D3 grounds Torre de Belém in a masonry waterline apron, rebuilds its mapped access
footway as a stone bridge and concentrates afternoon visitors on real waterfront promenades.
D4 puts original seats, dashboard details and visible occupants inside enclosed traffic cars,
keeps parked cars empty until driven, adds rear-end detail and gives the instanced crowd an
occasional cap variant. Unit baseline is 874 passing tests plus one skip. See the
[current handoff](docs/handoff-gta-lisbon.md) for checks and the archived reports.

E6 The Cacilhas ferry now arrives at a paved quay with a covered, walkable route through Terminal Fluvial de Cacilhas to the street.

E5 The ferry view and radar agree at the east and south limits of the Tagus. The green terrain strip no longer cuts across either excursion.

E4 Ferries board within 30 m of a usable quay. The two scenic loops disclose the return pier in English and Portuguese. Story markers now lead to the quay, and April Crossing places its gates in the southbound carriageway.

E3 The Tagus fleet now has two decks, seating, lit cabins, passengers and an animated wake. Q switches between the bow and an exterior view.

E2 Shop, mission, phone and travel notices now follow the saved keyboard bindings. Remapped pause controls also resume play.

E1 Trams now wait outside occupied single track, reversing loops and crossing points. The existing slow fallback for blocked road traffic cannot bypass these limits.

D4+ A boxy saloon joins the compact fleet. Paint and body style persist in the garage. Scooter and tuk-tuk owners stay seated when driving. The chase camera clears the bus roof. Crowd photographers now grip a landscape phone with both hands.

D3+ The waterfront now includes the Forno da Rosa counter and terrace, a pastry queue, a 15E shelter, runners, cyclists and evening promenade lamps.

D14 `npm run playthrough` runs six fresh Chromium sessions and writes a [one-page report](screenshots/r8/d14/report.txt). The route and aerial Playwright checks now load real Lisbon data.

D13 The first launch recommends a graphics setting. The static production build includes the generated terrain, route graph and simulation files. `npm run capture` records one minute from the game canvas.

D12 Settings now support remapping, stick swap, sensitivity, invert, text scale, motion and shake controls, high-contrast symbols and captions in English and European Portuguese.

D11 The 25 de Abril bridge continues onto mapped roads in Almada. Cristo Rei stands on the Copernicus hillside. Supplemental routing connects both banks.

D10 Costa Lenta and Pátio join the three original stations. Five mixer controls cover ambience, music and effects. Police dispatch has English and Portuguese captions.

D9 Automatic weather cycles through clear spells, haze, rain, a storm and Tagus fog. Rain thins foot traffic, brings out umbrellas and activates windscreen wipers and lights.

D8 Press P for Inês, GPS contacts, gigs and a one-car garage. Visit the tasca, tailor, newsstand and mechanic with F. Register a stopped civilian car, including a stolen one, or buy a hatchback for €60.

D7 Six Low Tide missions link the river, Belém and the hill districts. Choose two handoffs, follow the story on 28E and photograph the launch from the ferry. The board supports unlocks, replay, introductions and chapter rewards.

D6 Travel and recovery check the car’s footprint against props, buildings, trees and static colliders. The tutorial points towards the starter car and the time selector follows URL and clock changes.

D5 Shop signs, café seating, bicycles, tiled panels, laundry and street furniture follow the rendered walls of Baixa, Chiado, Alfama and Bairro Alto.

Overnight R6 update: police consequences are live. Patrol cars deploy foot officers who can detain
the player; detention releases at real PSP stations with a fine, severe injury discharges at real
hospitals with a bill, and crash injury/health regeneration are wired through missions. The current
verification baseline is 725 passing tests plus one skip, with fixture, Lisbon and Bica browser
smokes green. A follow-up keeps civilians off pedestrian streets while allowing dispatched police
low-speed emergency access and cautious one-way contraflow; unmarked single-lane traffic is now
centred correctly. The test baseline is 736 passing plus one skip, including a traffic intersection handoff regression. Foot officers now follow streamed street routes around blocks instead of only wall-following.

The R6 visual pass adds a single skinned player mesh, revised crowds, limestone paving, a refitted
Bica cabin and a new title composition. Lane paint follows the road surface and Balanced loads a
smaller post bundle. Dev, production preview and browser QA use port 5173. The four Apple M4
samples reached 60 fps at 1080p with 8–22% fewer submitted triangles. The unit baseline is
739 passing tests plus one skip. [Visual report and captures](docs/history/lisbon-g1-r6.md#r6-visual-and-performance-pass-ceceb97)

The R6 frame-pacing pass adds weather reflections, softer contact shadows, interpolated walking
and paced tile attachment. Balanced adapts to sustained frame pressure on hardware. At the
matched 1080p Tagus view on M4, the 99th-percentile frame interval improved from 33.2 to 16.8 ms.
The unit baseline is 745 passing tests plus one skip. [Render captures and measurements](docs/history/lisbon-g1-r6.md#r6-frame-pacing-and-tagus-rendering-629f3ef)

The R6 street material pass adds projecting limestone sills and cornices, iron balconies, recessed
window shading, terracotta roof courses, smaller calçada setts and wind-animated grass in mapped
green spaces. Five matched 1080p Balanced views held approximately 60 fps on Apple M4, and the
371 m waterfront drive averaged 59.7 fps with no recoveries. The unit baseline is 746 passing
tests plus one skip. [Rendering report and captures](docs/history/lisbon-g1-r6.md#r6-street-materials-and-façade-detail-c9f332a)

The R6 street audit fixes vehicle dismounts and walking on elevated decks, including the 25 de Abril
bridge. Redrawn street and woodland trees use connected branches and lower-detail distant meshes.
The Monsanto views submitted about 13% fewer triangles, and four Balanced views held about 60 fps on
Apple M4 at 1080p. The software renderer uses a lower-cost building material and a framebuffer cap.
[Street audit and captures](docs/history/lisbon-g1-r6.md#r6-walkable-decks-trees-and-software-rendering-abfa0b9)

Overnight R7 (`overnight/gta-lisbon-dec11-r7`). C1 fixes the false "Recovered the car" at Praça do
Comércio. The tile-clipped west wing is now repaired and built with walls and a collider, and the
recovery watchdog ignores mapped passages through buildings. A recorded 1,368 m loop round the
square triggered 0 recoveries. C2 brings the square to life:

- time-of-day crowds (116 people at 15:00, 31 of them in view from the spawn camera, against 2
  before) who sit, talk and take photos;
- pigeons that scatter and gulls;
- café terraces under the arcades and market stalls;
- 28 kerbside parked cars and taxis;
- boats on the Tagus.

The Praça holds 59 fps at Balanced on M4.

C3 makes the ground readable:

- the square's mapped lozenge grid of gravel sections is laid out in limestone strips;
- blotchy noise on paving is removed, and setts stay sharp under anisotropic filtering;
- an arched laying pattern takes over at mid-distance;
- the miradouro terraces are paved;
- a road spike at tile seams is fixed.

C4 brings the landmarks at the spawn up to standard:

- the D. José I statue is modelled with its pedestal mouldings, medallion, a lofted horse and
  rider, and the allegorical groups (resculpted in Blender on 2026-12-24, see below);
- the castle hill's open ground reads as planted slopes rather than paving;
- the Castelo has a plinth, a string course and weathering;
- Santa Justa keeps its lattice against a low sun;
- the castle, statue and Santa Justa are floodlit at night, and the miradouro lamps now light.

All four perf spots hold 60 fps at Balanced.

C5 opens the arcades and lights the square:

- the Praça wings now have a real walk-through gallery with arches, a ribbed soffit, shopfronts and
  lanterns;
- 138 tile-clipped courtyard buildings that were never drawn are back, including both halves of the
  arch block;
- street and Praça lamps cast light pools after dark;
- the Arco and Torre de Belém are floodlit.

All four perf spots hold 60 fps at Balanced, by day and at 22:00.

C6 keeps people and cars apart:

- pedestrians walk round traffic, the player's car and the Praça's parked cars, and step aside
  for the horn;
- red-family shirt colours are down from 4 of 16 to 2 of 16;
- traffic now brakes for a car left across a curving lane instead of ramming it.

C7 cleans up the HUD:

- the radar shows blocks, streets by class, parks and the river, with blips for the car, the
  mission, police and the waypoint, and zooms out with speed;
- Missions, sound and radio moved into the pause menu, leaving the street view clear;
- the remaining English-only messages follow the PT/EN setting.

C8 onboards inside the first mission. A new game starts "Dispatch at Dawn" at once with the car
parked at the kerb in front of the arcade, not among the crowd. Five cards then teach walking,
getting in, driving to the radar marker, braking and the menus, each as the mission needs it.

C9 gives the city a daily rhythm:

- commuters in Baixa at the rush hours and crowds in Bairro Alto and Cais do Sodré after midnight;
- tuk-tuks in the sightseeing districts and delivery scooters at meal times, with riders;
- buses only on real bus streets;
- street musicians in Alfama, Baixa, Chiado and Bairro Alto, heard through the ambience;
- gulls along the whole river.

It also fixes the missing traffic in Baixa and Chiado. A 10-minute soak (`tools/play/soak-lisbon.mjs`)
runs eight district-and-hour stops with no deadlocks.

C10 deepens the chase:

- heat now depends on the district: the Baixa, the Avenida and Belém press harder, while Alfama,
  Mouraria and the Castelo lanes let go sooner; repeat trouble in one district builds notoriety that
  is saved with the game;
- escapes are about sight: breaking line of sight in the lanes, riding inside a 28E tram, or walking
  calmly instead of running;
- three invented back-street repaint garages: drive into the bay out of sight, pay €150, and the car
  leaves another colour with the heat cleared.

A scripted chase (`tools/play/chase.mjs`) reaches five stars in the Baixa, loses the police in
Alfama and repaints at a garage. There are no helicopters or river police (D097).

C11 adds ten missions: two story chapters ("A New Coat", which ends in a repaint, and "Fado at
Midnight") and eight jobs around Lisbon. The jobs are a taxi fare from the Rossio rank, a tuk-tuk
tour from the Sé, the Avenida street race, a 28E time trial, a three-miradouro photo challenge, an
Alfama azulejo hunt and two deliveries. Three more azulejos are hidden. `tools/play/jobs.mjs`
completes all ten in the real game and checks they survive save, reload and load.

C12 opens three kinds of door, each with a job to do:

- Casa da Inês, a safe house below the castle: hide there while wanted, sleep to save, heal and
  clear the heat.
- Café Ribeira Velha in the Baixa: a €1.50 bica heals, and the jobs board starts the next job.
- The repaint garages: the car is now driven inside for the repaint.

Each visit fades to black and back. The doors sit on real façades, and the rooms render without the
city above them. `tools/play/interiors.mjs` enters and leaves each place with real key presses.

The unit baseline is 845 passing tests plus one skip (115 files).
[R7 report](docs/history/lisbon-r7.md#r7-c12-interiors-and-enterable-places-2026-12-11)

| Worker          | Branch            | Round 1 state                      | Merged / blocker                                                                                                                                                                              |
| --------------- | ----------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W01 Geo data    | `w01-data`        | Merged and used in real preview    | `9de6fc6`. The control capture imports, verifies and reproduces the live road release offline.                                                                                                |
| W02 Streaming   | `w02-streaming`   | Merged and visible in real preview | `224a51b`. Seam-aware abutments and the connected A5 corridor. Road deck heights remain estimates.                                                                                            |
| W03 Terrain     | `w03-terrain`     | Merged and visible in real preview | `ab678fb`. Copernicus GLO-30 is now live. Mixed-LOD skirts are in use.                                                                                                                        |
| W04 Roads       | `w04-roads`       | Merged and visible in real preview | Serialized deck levels, grade-checked collision and mapped lane widths. Clears smoke at the tested A5 overpass. Underpasses and tunnels remain open.                                          |
| W05 Buildings   | `w05-buildings`   | Merged and visible in real preview | `46d0d01`. Building-local facades, night lighting and four pitched roof profiles from tags or footprint estimates.                                                                            |
| W06 Landmarks   | `w06-landmarks`   | Merged and visible in real preview | Rua Augusta Arch, Belém Tower, mapped Praça paving, trees and lamps. Overnight G2 adds the drivable 25 de Abril bridge, castle, Jerónimos, Padrão, Cristo Rei, Santa Justa and Praça arcades. |
| W07 Environment | `w07-environment` | Merged and visible in real preview | `ec44009`. Tagus water, Lisbon solar lighting and weather. Ferries and city-light reflections are pending.                                                                                    |
| W08 Player      | `w08-player`      | Merged and visible in real preview | `9d5212a`. Animated locomotion, jump, wall collision and orbit camera.                                                                                                                        |
| W09 Vehicles    | `w09-vehicles`    | Merged and visible in real preview | `7afe656`. Rapier hatchback with streamed terrain, building and tested A5 deck contacts. Final fleet art is pending.                                                                          |
| W10 Traffic     | `w10-traffic`     | Merged and visible in real preview | `6a530f2`. Bounded traffic, access filters and 302 mapped directional lane counts. G6 connects mapped signal heads to traffic phases, hazard yielding and district demand.                    |
| W11 Transit     | `w11-transit`     | Merged and visible in real preview | `80aaea8`. Local crowds and the Bica outdoor shuttle. Overnight G3 adds the 28E loop, Glória and Tagus ferries; Lavra and sidewalk stitching are pending.                                     |
| W12 Gameplay    | `w12-gameplay`    | Merged and visible in real preview | `e9b7ab1`. Five fixture-verified briefs and local save/load. G7 adds live pursuit and search. G8 adds eight story missions, checkpoints, rewards and collectible azulejos.                    |
| W13 UI          | `w13-ui`          | Merged and visible in real preview | `fbffd94`. Lazily loaded map, minimap and motor GPS with mapped access and via-node turns.                                                                                                    |
| W14 Audio       | `w14-audio`       | Merged and audible in real preview | `8a5d755`. G10 adds slip and impact cues, live sirens and tram motors, calçada steps, shoreline ambience and three original radio stations.                                                   |
| W15 QA          | `w15-qa`          | Merged and verified                | `16f660f`. Source-independent road centreline audit and loaded 3D surface and A5 wheel-contact checks. Full-bbox top-down screenshot comparison open.                                         |

Overnight branch `overnight/gta-lisbon-dec11-r5` (inheriting r1–r4) covers the play audit, landmarks, Lisbon transit and driving. G4 `9d63a73` adds wet-weather tyre grip, separate service and hand braking, hill starts, collision damage and drivable traffic vehicles. A 6.55 km Baixa to Belém drive finished without a fall-through or recovery. See [the overnight handoff](docs/handoff-gta-lisbon.md) for run instructions, test counts and the recording.

G5 `416513e` gives the Rua Augusta crowd varied animated figures and adds vaults, cover, punches and traffic-hit knockdown to on-foot play. All three Chromium smokes and 676 unit tests passed. G6 `3a5a876` adds live traffic lights, drivers that react to obstructions, pavement navigation and 28E passengers. A 600-second fixed-step simulation passed. G7 `d38849f` adds witnessed crimes, patrol pursuit, roadblocks and a search minimap. G8 `5fc748b` adds eight linked story missions, timed bridge gates and saveable rewards. G9 `0df7e2b` adds the title and pause menus, Portuguese and English settings, controller navigation and a persistent GPS minimap. G10 `cfbd177` adds procedural street audio and three original stations. G11 `a2aacce` moves binary tile decoding to a worker and reduces outer-city draw cost with building and vegetation LODs, camera culling and shared assets. Balanced reached 60 FPS in three of four Apple M4 district probes, with an 83 ms peak frame in Baixa. G12 adds a first-drive tutorial, a credits screen, reflective wet streets, a balanced night look, a speed-aware chase camera that stays out of walls and stronger fall-through recovery. A fresh-player Chromium playthrough covered the tutorial, the first mission, a police escape and the full drive to Belém with zero errors.

The production build now serves Rapier as a separate WASM file. Vite reports 1,372.50 kB gzip for the combined JavaScript and WASM, down from 1,805.58 kB for the inlined JavaScript bundle. These are build estimates for the Phase 0 fixture.

The updated fixture passed lint, formatting, build, all 9 Vitest tests and the 30-second dev smoke with 141 rendered frames and zero console or page errors. A production Chromium boot also verified WebGL rendering and the WASM response MIME type. Vite still flags the 544.49 kB entry chunk. The Alfragide–Baixa drive and target-GPU performance remain open.

Round 1 streaming integration passed lint, formatting, build and all 35 Vitest tests. The default and streamed Chromium smoke checks each ran for 30 seconds with zero console or page errors, rendering 536 and 708 frames respectively. In production the stream preview loaded four tiles totaling 42,421 bytes of tile data. The build finished without a chunk-size warning. The real bbox drive, OSM comparison and target GPU benchmark remain pending.

Round 1 terrain integration passed build, lint, formatting and all 75 tests. The default and streamed Chromium smoke checks ran for 30 seconds with 622 and 485 frames respectively and no console or page errors. The terrain demo rendered the Monsanto and Alfama Mapzen elevation fixtures, switched LOD and measured 0.00000 m at the sampled seams. M1 still needs full-bbox OSM/Copernicus data, drivable roads and grey building massing.

Round 1 QA passed four Playwright tests, with map and top-down gated. The strict fixture budget passed at 922 ms to ready and 1,360,570 bytes transferred. The offline top-down self-test passed, and the fixture could not satisfy the real-world comparison gate. These measurements do not establish M5.

Road and grey building integration passed lint, formatting, build and 149 tests. The default and streamed 30-second smokes passed against the live preview server, rendering 411 and 274 frames respectively with zero console or page errors. The road demo verified 17.2 m clearance in the synthetic bridge fixture. The playable preview loaded two building masses at its starting point. The full-bbox data and Alfragide–Baixa drive remain open.

The recovered baseline contained 52,395 road ways, 62,985 building footprints and 342 water polygons. Local regeneration from the cache produced the same SHA-256 with zero network requests. The current paving pass moves closed OSM highway areas into surface polygons and leaves 51,444 linear road ways. Published data contains 2,116 chunks at two LODs and is kept out of Git. The verified initial render loaded 20 tiles, displayed 1,105 building pieces and skipped the full road graph request.

Latest build, lint, formatting and all 183 Vitest tests passed. Real-mode Chromium smoke exercised street/city views and walk, enter, drive and exit for 30 seconds with zero console or page errors. It rendered 62 frames on the software rasterizer. This is a liveness check. The integrated Alfragide–Baixa drive, real top-down comparison and 2020 GPU benchmark remain open.

The real Lisbon preview uses W07’s tile-welded water, analytical sky reflections and clock-driven lighting and weather. It renders 15 nearby water tiles at the start. Chromium verified daytime, sunset, night, rain, fog and clear weather with zero console or page errors. Build, lint, formatting and all 234 tests passed. The 30-second smokes passed with 56 real-world frames and 300 fixture frames, with zero console or page errors in both runs.

W11 live integration adds pedestrians from OSM walkways and paved areas, with a cap of 72 people in six nearby tiles and one instanced draw. The Bica preview follows 230.4 m of mapped outdoor track from Largo do Calhariz to the lower station portal. Chromium boarded, rode to the portal and alighted with zero console or page errors, rendering 239 frames during its 30-second ride sample. Build, lint, formatting and all 265 tests passed. The real Lisbon walk/drive smoke rendered 414 frames, and the fixture rendered 676 frames. Both ran for 30 seconds with zero console or page errors.

The next merge round added W08, W09, W10 and W12. Chromium observed seven traffic cars and 28 pedestrians near Praça do Comércio. Cars use the streamed terrain and building colliders. Traffic reads loaded road tiles and the full 175 MB graph stays out of startup. All 436 tests, lint, formatting and build passed. The real Lisbon smoke verified jumping, acceleration, braking, moving traffic and mission save/load in 377 frames over its 30-second sample. The fixture rendered 1,104 frames in 30 seconds. The Bica regression verified the full ride and exit with 615 frames over 30 seconds. All three runs had zero console or page errors.

The landmark and audio round restarted the local preview. The Rua Augusta model and Belém Tower replace their generic building masses. The arch approach and collision use a corrected pavement surface, Praça do Comércio has 24 lamps, and the Montes Claros view loaded 805 trees from mapped woodland. Rádio Vaga and the spatial mix start from the sound controls.

The DEM decoder now accumulates TIFF predictor 3 differences across whole rows and georeferences PixelIsPoint samples at their centres. Warm-cache normalization and all 2,116 real chunks were regenerated. The normalized height range is −2.56 to 265.11 m with no missing samples. Montes Claros starts at 173.51 m in the corrected preview. Build, lint, formatting and all 501 tests passed, including independent libtiff sample comparisons.

Chromium verified the arch passage, night lamps, Belém Tower, the corrected Monsanto height and woodland, audio with a gesture gate, and radio output. The same real-city run exercised jumping, driving, traffic and mission save/load, rendering 214 frames over 30 seconds with zero console or page errors.

The fixture walk/drive smoke rendered 634 frames in 30 seconds. On the corrected terrain, Chromium boarded Bica, rode to the lower portal and alighted, with 190 frames in the 30-second ride sample. Both runs had zero console or page errors. The frame counts are headless smoke measurements.

The road fidelity round rebuilt all 2,116 real chunks. The source audit independently projected 285,715 cached OSM coordinates with less than 0.8 mm deviation, then checked continuity and attributes across 253,802 graph pieces covering all 234,271 source segments. The release includes 990 seam-aware bridge ramp pieces, 2,461 mapped widths, 302 directional lane counts and 2,665 access-filtered ways. The OSM control snapshot added 2,052 signal markers and 1,536 matched single-node turn rules. Incomplete, conditional and via-way restrictions remain open.

Chromium opened the lazily loaded map and displayed the motorway route from Alegro Alfragide to Rossio, 8,861.5 m with 2,501.1 m on the eastbound A5. The road test checked the streamed overpass mesh against mapped positions and drove the hatchback onto and off the deck with Rapier wheel contacts. Build, lint, formatting and all 565 tests passed. No full trip at the wheel has been signed off. Several modeled underpasses have insufficient clearance, and the precise deck, underpass and tunnel profiles are still required.

The three 30-second Chromium smokes passed with zero console or page errors. The fixture rendered 450 frames, real Lisbon rendered 106 and the full Bica ride rendered 187 in its 30-second sample. These were headless checks. The DeepSeek road-source capture follow-up was restarted after a DNS failure. Its first pass was recovered from the isolated checkout and tested in the primary tree.

The W01 capture follow-up merged in `9de6fc6`. The live release uses the OSM snapshot from 20:49:23 UTC on 10 December 2026. Its 1,077,495-byte raw response contains 2,052 signals and 1,616 restriction relations. Offline replay verified the raw checksum and reproduced the published road metadata and compressed graph byte-for-byte, including the 1,536 matched motor-vehicle turn rules. The capture guide documents explicit refresh and offline rebuilds.

The extractor and CLI review fixes are committed in `8cba80c`. Build, lint, formatting and all 598 tests passed. The 30-second smoke rendered 507 frames with zero console or page errors. The road check reconfirmed the 8,861.5 m GPS route and drove across the mapped A5 overpass and both approaches with Rapier wheel contacts.

The city detail pass anchors windows, stone trim, shopfronts and balcony patterns to the extruded building faces. A shared emissive uniform lights individual windows through the night with zero extra facade draw calls. Praça do Comércio uses OSM way/677181958 to classify its stone paving and preserves the mapped gravel areas inside it. The Portas do Sol start uses the OSM viewpoint in Alfama.

The Lisbon CC0 inventories produce 987 supplemental tiles containing 63,856 mapped trees and 34,174 modeled freestanding lamp positions (1,880,041 bytes total). Offline regeneration reproduced every tile byte. The Rua Augusta view streamed 215 inventory trees and 157 lamps around 1,629 building pieces. Same-camera Chromium rendering measured 188 draws and 127,641 triangles versus 175 draws and 112,708 triangles before the pass. These counts are from SwiftShader. The 2020 GPU benchmark remains open.

Build, lint, formatting and all 604 tests passed. The fixture and real-city smokes ran for 30 seconds with zero console or page errors, rendering 681 and 238 frames respectively. Chromium also verified the new Portas do Sol start, day and night facade lighting and keyboard-accessible source credits. [ASSETS.md](ASSETS.md) records the data and art provenance.

The W05 roof merge `46d0d01` and review commit `5bda964` put gabled, hipped, pyramidal and skillion profiles in the real renderer. Roof ridges preserve resolved building heights. Approximate OSM bearings select the nearer footprint axis, and gable fills use plaster without the window pattern. Buildings with courtyards, seam-clipped footprints and unsupported shapes retain flat caps. Rectangular estimates can still slightly extend across small notches in some footprints.

Chromium measured 563 pitched roofs among 1,629 loaded building pieces at Rua Augusta and 742 among 2,912 at Portas do Sol. The roof and facade tests passed, including tagged roof levels, orientation and gable coverage. Build, lint, formatting and all 625 tests passed. The 30-second real-city and fixture smokes rendered 237 and 751 frames respectively with zero console or page errors.

The visual fidelity pass corrected the terrain and updated city rendering. `scripts/build-lisbon-bare-earth.mjs` subtracts blurred OSM building mass from the Copernicus surface model. It lowered 2,704,909 of 5,294,601 lattice samples by up to 32.1 m and rewrote all 4,232 chunk files from a reversible DSM backup. Rua Augusta now runs from 3 m at the Praça to about 10–15 m in mid-Baixa, down from 17–40 m. The building-shaped mounds along the streets are gone, and Monsanto and the hilltops changed by less than 5 m. Absolute Baixa heights are estimates until the DGT LiDAR MDT-2m replaces them, which needs a free DGT login.

Hardware GPUs render through a Cinematic/Balanced/Fast pipeline: ambient occlusion, bloom, display grading and SMAA, 14 cm sun-shadow texels around the player, a 920 m stream radius and lighter haze. Facades use an authored Lisbon plaster palette with weathering, and the 265 surveyed `building:colour`/`roof:colour` tags. Those tags make the Praça do Comércio wings yellow. Calçada renders as pale limestone setts, and the Praça centre uses its mapped saibro. A night and dusk street-glow fill lights the streets. The D. José I monument replaces the OSM footprint that had been extruded as a roofed house.

Chromium with a Metal GPU captured the Rua Augusta, Praça, Alfama, morning, sunset and night views at Cinematic with zero console warnings or errors. Build, lint, formatting and all 627 tests passed. The fixture, real-city and Bica smokes each ran for 30 seconds with zero console or page errors. They rendered 1,026, 84 and 401 frames, and a repeat real-city run rendered 357, so these headless counts are liveness checks only. Character and vehicle models, DGT orthophoto ground, LiDAR terrain and Overture footprints remain open.

The vehicle and character pass replaced the box cars and the box player. Traffic and the player's hatchback, sedan, van and bus use extruded side profiles with wheel arches, a glass greenhouse, pillars, mirrors, bumpers, grilles, plates and lamps, merged to one mesh per material. Paint is clearcoat and reflects an original sky environment. Headlights switch on with dusk while driving (L cycles auto, on and off). Tail lamps brighten under braking, and a road spotlight is used on hardware GPUs. The player has jointed arms and legs, clothing, trainers and a satchel. The terrain splat no longer paints asphalt across pavements beside meshed roads.

Controls now match the Sete Colinas set: M map, click a street for a waypoint and T to travel there with the car, B to right the car and X to look behind. Chromium with a Metal GPU set a waypoint at (−728, −3040) and travelled there both driving and on foot, then cleared the route. Look-behind and reset also worked, with zero console errors. Build, lint, formatting and all 628 tests passed. The fixture, real-city and Bica smokes each ran for 30 seconds with zero console or page errors (863, 716 and 682 frames). Pedestrian models, the DGT orthophoto and LiDAR terrain, Overture footprints and bicycles remain open.

## Rendering and street detail

Cinematic now reconstructs normals from the scene depth and computes occlusion and denoising at half width and height. The colour buffer and SMAA stay at display resolution. Dry daylight skips bloom. Fast skips allocation of the post-processing pipeline. A 160 m shadow region trades distant shadow coverage for finer local detail and frequent refreshes. Nearby street trees cast shadows, and the Alfama start faces the Tagus to avoid parking inside a mapped tree.

The plaza has mip-filtered aggregate, staggered paving, brighter indirect light, recessed window shading and varied blinds. The player has shaped clothing and rounded shoes. The hatchback has exposed tail lamps, a hatch lip and rear wiper. The crowd uses one instanced colour draw with 704 triangles per person and a vertex shader for arm and leg swing. The shadow pass uses the standing silhouette.

At the default Praça start, uncapped Chromium on Apple M4 Metal at 1920 × 1080 Cinematic measured 90.35 → 153.59 fps, 376 → 192.45 WebGL draws per frame, median frame interval 11.1 → 6.5 ms and p95 15.4 → 8.0 ms. Both runs used 45 streamed chunks, 3,721 building pieces, a 4.5-second warm-up after ready and eight seconds stationary with traffic and pedestrians. The measurement used Playwright Chromium with `--disable-frame-rate-limit`, counting WebGL2 draw calls and sampling animation frame timestamps. The 2020 laptop route benchmark remains open.

Lint, formatting, build and 630 tests passed. Concurrent 30-second fixture, Lisbon and Bica software smokes passed at 998, 170 and 180 frames with zero console or page errors. Metal Chromium also exercised all three quality settings, resizing, rain, morning, sunset, night and afternoon in Alfama.

E8 realistic visual transformation is committed through `33017b2`: cinematic lighting, procedural cirrus, aged facades and reflective glass, denser architectural relief, sculpted player/crowd anatomy, irregular trees, grass and asphalt/terrain material upgrades. Lint, formatting, build and 987/987 unit tests passed; fixture/Lisbon/Bica smokes passed 1793/501/1001 frames. Apple M4 Cinematic held 60 fps at 1920x1080 in Praca, Baixa, Alfama and Belem.

Overnight R9 began the photographic-realism milestone on branch `overnight/gta-lisbon-dec12-r9`. F1 established a repeatable thirteen-view canvas baseline, played the core loop, ferry, interiors, pursuit and district driving, and ranked the ten largest remaining realism failures in the handoff. The generated city remains at 2,116 chunks and all art remains procedural/original.

R9 F2 (`385b2be`) added procedural 28E catenary, urban pavement fallback, weathered facade glass/plaster, flat-roof surface detail and instanced chimneys/dormers. Apple M4 Cinematic remained at 59–60 fps across the thirteen-view fixed baseline.

R9 F3 (`5ee1abd`) rebalanced Lisbon lighting and atmosphere, removed the obsolete shadow-map warning, naturalised cirrus and strengthened night lamp contrast while holding 59–60 fps in steady M4 Cinematic views.

R9 F4 (`12b9bda`) added procedural vehicle paint wear, more transparent glazing with visible cabins and recessed wheel detail while keeping the hatchback visual budget at 4,540 triangles.

R10 F5 shares planted-foot animation between the player and crowd. The bakery queue and
tram stop mix waiting, checking a phone and conversation. Clothing changes now stay on
the jacket. The restored Almada extension brings the local pack to 2,132 tiles.

R12 F6 opened the north-bank ferry approach at Cais do Sodré. The OSM terminal footprint no longer becomes a domestic extrusion in the river; an original procedural pier terminal now provides a walkable concourse and gangway, the ferry landing moved to (−801, 326), hull-internal boarding is rejected, Tagus waves/reflections/foam were rescaled, and overlapping elevated deck support was corrected. Browser proof on Apple M4 held 60 fps at the fixed terminal view with 174 draws and 500,516 triangles. Lint, formatting, build and 997/997 active unit tests passed (one skipped); fixture/Lisbon/Bica smokes rendered 1800/480/883 frames over 30 seconds with zero console or page errors.

R12 F7 scales streaming radius and LOD0 distance by quality tier. Apple M4 fixed district views held 60 fps at Cinematic 1920x1080; tuned Fast reduced the densest Praça view from 244 to 181 draws and Alfama from 129 to 93 draws while holding 59-60 fps at 960x540. Lint, formatting, build, 997/997 active tests and all three smokes passed.

Visual overhaul branch `overnight/gta-lisbon-visual-overhaul-dec12`: V0 regression rig and baselines, V1 grading/adaptive exposure, first V2 shadow/sky-light increment, and first V9 interface/typography increment are committed locally through `c950305`. Full gates pass. Cascaded shadows, runtime graphics presets, materials/geometry passes and final QA remain open.

## 12 December visual overhaul increment

The local branch `overnight/gta-lisbon-visual-overhaul-dec12` contains a substantial but incomplete visual overhaul increment: deterministic visual tooling, adaptive colour/exposure work, Fast-path anti-aliasing, time-aware sky IBL, initial design-system/typography work, small-screen HUD improvements, graphics-control additions, tree canopy improvements, cirrus cleanup and limestone paving corrections. Full gates passed before commit `668f8e8` with 1084 unit tests passing. See `HANDOFF.md`; do not treat the eleven-phase overhaul as complete.

## 13 December · Revolution branch

Local work on `overnight/gta-lisbon-dec13-r26-revolution` includes the
four-preset audit, GPU diagnostics, graphics controls, lighting, near
shadows, river reflections, Bica rails and Santa Luzia fixes. See HANDOFF.md
for measured failures. No R phase has passed its full acceptance gate.

## 13 December · r27

The local r27 branch includes frame and travel traces, a GPU profile,
presentation scaling, bloom, HUD and settings changes, and responsive
layout coverage. The remaining performance failures are tracked in HANDOFF.md.

## 23 December · Merge and Blender art

`main` now contains every `overnight/*` branch. They formed one linear history ending
at `r27-anmol-gh`, merged in `09b4221` with the outstanding main work (`60a3713`).
Conflicting rendering, crowd, rig, vehicle and terrain files keep the later overnight
versions. The river-facing Alfama start came from main. The local world pack was
extended to 2,132 tiles with `npm run world:almada`.

`tools/blender` adds a scripted art pipeline (see its README). It supplies the private
hatchback, the traffic, taxi and police shells, the player's head, hair and hands, the
café tables, and both river pavilions of Praça do Comércio. The pavilions replace two
28 m OSM footprints that the facade generator had cut into nine floors of flats.

Two older defects were fixed on the way. Photo mode inherited the chase camera's wall
fade, which could hide the player. Cached DEM tiles stored an absolute path that broke
when the checkout moved.

Checks: lint, formatting, build, 1,392 unit tests and 11 Chromium E2E tests passed. The
fixture smoke rendered 1,676 frames in 30 s. The Lisbon and Bica smokes on Metal each
rendered 1,800, with no console or page errors.

### Crowd, van and bus

Pedestrians, the delivery van and the city bus now come from `tools/blender` as well.
People vary by hairstyle, beard, glasses, cap, bag, sleeves and build, chosen from the
existing per-person data. Vans and buses have cut arches, real glazing, an interior and
a driver. The bus has two sets of doors on the kerb side and a destination sign.

The first version of the crowd broke the Low triangle limit in `hud-driving` (848,874
of 800,000). People beyond 28 m now use a 916 triangle figure. On `praca-overview`
the cost is 871,305 triangles on High and 483,953 on Low, down from 1,174,411 and
627,361 with the earlier crowd.

### Scooter, tuk-tuk and Belém Tower

The scooter and tuk-tuk come from `tools/blender/two_three.py`. Forks and mudguards
steer with the front wheel. Touring tuk-tuks in traffic carry a driver and two
passengers, and the player's own is empty until they get on.

Belém Tower was rebuilt on its mapped plan. The earlier model had the bastion and tower
turned a quarter turn from the OSM outline. The bastion now runs out over the river, the
tower stands at the landward end and the mapped footbridge reaches the bastion door. The
model is 19,709 triangles in one draw, inside the existing 20,000 limit. A low stone
landing covers one dry terrain sample beside the wall. That landing is not surveyed.

These checks ran on battery with Low Power Mode on. Under it the build that had held
60 fps (`4b1f1a5`) dropped to 54–56 fps on `hero-car-three-quarter`, the same as the new
build, so frame timing needs repeating on mains power.

### D. José I monument

`tools/blender/statue.py` replaces the stacked tubes in Praça do Comércio. The king wears
parade armour and a plumed helmet on a horse stepping over serpents. The flank groups are
now limestone: Triumph with a palm leading a horse on the west side, Fame with a trumpet
leading an elephant on the east. The pedestal has the crowned arms, a laurelled medallion
and a relief towards the arch. Poses and carving are an interpretation, not a survey.

The full sculpt is 61,672 triangles and a light casting of 8,563 replaces it beyond 75 m.
Physics uses plain blocks. A walker from the east, west, river and a corner stopped at the
first step each time.

Checks on 2026-12-24, on mains power: lint, format, build, 1,401 unit tests, 11 browser
tests, and the fixture (1,534 frames), Lisbon (1,800) and Bica (1,800) smokes pass. Eight
views pass every limit on Low, Medium and High at 60 fps. The 87-view High sweep had no
errors and averaged 56 fps or better everywhere, but seven views missed a frame-pacing
limit. An unrelated Xcode build was loading the machine by the reruns. Five passed both
reruns or missed only by a single frame; `wanted-stars` missed once and `photo-mode-ui`
twice. Alternating three runs with the build before the statue gave the same drops on
`photo-mode-ui` (old 60, 51, 48 fps; new 59, 60, 48), so the statue is not the cause.
Repeat the sweep on an idle machine. Ultra is untested.

## 26 December · Cloud integration branch

`lisboa/8h-loop-20261225` starts at `combine` (7374bd3). It integrates transit
through 649b536 and ports the landmark and sound work from fa7571f and 4c1d188
alongside the local characters, weapons, terrain grading, vehicles, story, Belém
Tower, D. José I and river pavilions. It does not change `combine` or `main`.

- Rebuilt 2,132 Lisbon tiles and the roadworks grid locally. Rode the 28E,
  Lavra, Glória and the Cacilhas ferry. Bica boarding, travel and exit run in
  the smoke test. Corrected rail height, pedestrian support and cab framing.
- Walked into Jerónimos and São Jorge and rode Santa Justa in both directions.
  Compared Low and High day and night with and without GLBs. Checked both
  lanes of the 3.26 km bridge at 10 m intervals, 62 worksites, two museum ships,
  seven column monuments and 79 fuel sign placements. A 435-chunk probe
  released every landmark collider on unload, with and without the sculpts.
- The seven radio stations measured −23.60 to −22.75 dBFS in Chromium.
  The offline stress mix peaked at −3.17 dBFS with zero clipped samples.
  Checked foot and riding cues, Alfama night ambience, remapped touch walking,
  a virtual standard controller and the pixels of a downloaded Noir photo.
- The first combined regression passed lint, formatting, build and all 1,666
  unit tests in 279 files. The three 30-second smokes rendered 425 fixture,
  44 Lisbon and 75 Bica frames with no console or page errors. The first
  Chromium run passed 24 of 25, with only touch wheel focus restoration failing.
  The touch overlay was hiding the Switch button during focus restoration.
  After keeping it focusable, all three touch cases passed on rerun, including
  Escape followed by opening the wheel again and switching to Inês. Lint,
  formatting, build and all 1,666 unit tests passed again. The remaining 22
  browser cases and the smokes were not repeated after this touch-only fix.
- These are Linux **SwiftShader** results, not hardware timings. Local cold
  refresh p95 fell from 161 to 140 ms with sculpts, but the worst load still
  took 240 ms. Recheck streaming near the pavilions and large worksites, traffic
  stalls near Calhariz and Glória, and sustained GPU and memory budgets on
  reference hardware. The starter car's body origin was 0.579 m above the road
  with all four wheels supported; that does not identify the earlier reported car.

The production Praça and photo-mode captures on each preset reported the
requested quality, zero browser errors and no resource or texture policy misses.
These are two views, not a citywide sweep. SwiftShader used 910×569 on Low and
Medium and 960×540 on High and Ultra. GPU timings were unavailable. **None of
these runs establishes a pass on the reference frame budget.**

| Preset | Draws (Praça / photo) | Triangles (Praça / photo) | Peak texture MiB | Software fps (Praça / photo) |
| ------ | --------------------- | ------------------------- | ---------------- | ---------------------------- |
| Low    | 127 / 135             | 418,005 / 486,406         | 24.95            | 1.89 / 0.88                  |
| Medium | 143 / 149             | 429,037 / 495,600         | 37.83            | 1.19 / 0.79                  |
| High   | 175 / 182             | 512,790 / 586,597         | 44.84            | 1.08 / 0.60                  |
| Ultra  | 175 / 181             | 509,693 / 589,350         | 44.84            | 1.09 / 0.60                  |

The full playthrough, 30-minute soak and teleport stress test remain to run.
Do not infer memory stability from the short captures. Further work includes
vehicle part damage from gunfire, character benefits, rendering and street
detail, handling, traffic, chapters and longer profiling runs.

## 26 December · Vehicle damage and regression

On `lisboa/continue-20261226`, the baseline at `8d33215` passed lint,
formatting, build and all 25 Chromium tests. The first unit run passed
1,665 with one missing DEM skip. Linking the cached DEM and rerunning its
file passed all seven cases. Baseline 30 s smokes: 443/49/96 frames.

Shots now hit the visible vehicle parts. Tyres lose grip, lamps go dark,
side glass breaks and windscreens crack. Engine hits can disable the car.
Garages repair damage without repainting when the police are not after you.
The workshop at Pinturas Martim charged €60, kept the paint, restored
integrity and cleared all marks and the flat. A live headlamp strike cut
the projected beam by half; repair restored it. Dispatch no longer hides
the captions for the sound of breaking glass or a tyre bursting.

The starter at Praça had four tyre contacts. Its body centre was at 3.31 m
with the road at 2.743 m, consistent with the 0.58 m ride height, not a
floating car. This does not rule out another site. Switching actual tabs in
Chromium under Xvfb paused the shared audio context, resumed the same radio
station on return and stayed paused when the phone was open.

Lint, formatting, build, 1,686 unit tests in 281 files and 26 Chromium tests
passed with no skips. Fixture, Lisbon and Bica passed at 394/38/69 frames
in 30 s with no console or page errors. Frame counts were below the earlier
run on this software renderer; they do not establish hardware performance.
At 1440×900, Low vehicle views peaked at 135 draws and 488,251 triangles,
including the `?models=0` comparison. Checked day and night on Low and High.
The matched side view with sculpts changed from 116 draws and 454,404
triangles to 117 and 454,170 after damage. No browser errors; SwiftShader
reported readback stalls during captures.

## 26 December · Through traffic on narrow streets

In Chromium at the same two landings, 132 frames per site, count a car as
stalled for a sample if its speed is below 0.15 m/s, its target above 1 m/s
and its wait reason `none`. Calhariz went from 459/924 to 0/924 samples,
Glória from 132/1,181 to 4/1,181. The four were all first samples of new
cars that pulled away. No repeat of the overturned car at Restauradores.
Low at 1440×900 peaked at 147 draws and 303,425 triangles across the
captured views. No console or page errors. SwiftShader reported readback
warnings and 1.08–1.62 fps, not a hardware performance pass.

Replayed each district for 90 seconds at 60 Hz with ten seeds, real graded
tiles, walls, vehicles and signals, without the player or transit. Sampled
at 10 Hz, 106 cars at Calhariz and 39 at Glória stayed below 0.15 m/s for
at least three seconds with a target above 1 m/s before the fix. None did
afterwards. Average populations stayed within 0.02 vehicles of baseline.
The extra route checks cost CPU: traffic update p99 went from 0.28 to
0.40 ms and 0.36 to 0.50 ms respectively. Cold first steps reached 16.8 ms.
The slowest update took 64.3 ms including 63.8 ms of Node garbage collection
while retaining traces. These checks cover two districts, not all of Lisbon.

## 26 December · Cold landmark loading

Repeated the same five arrivals in Chromium at 1440×900 Low with traffic
off. Times below are instrumented CPU work, not whole frames. Compared with
`3d6bca9`, the first Praça landmark refresh fell from 134 to 31.7 ms.
Individual river pavilions took 4.8–5.5 ms instead of 48.1–56.2 ms. The
first refresh at each construction cluster took 26.8/23.2/26 ms instead of
66.9/81.5/75.6 ms. During QA travel the pinned camera no longer evicted
the new sites. At most one building frame finished per tick instead of
twelve. Its assembly took up to 18.3 ms. All five views settled with the
same landmark IDs and no pending tiles or frames, also with `?models=0`.

Across 83 tile installs including startup, p95/peak went from 66.6/118.1
to 47.8/102.9 ms. Across 39 GLB bakes p95 fell from 17 to 8.9 ms but the
peak rose from 27.9 to 31 ms. The 435-tile offline route with Rapier went
from 139.9/240.1 to 34.8/176.7 ms for synchronous landmark refreshes;
the deferred work separately took 3.7/13.5 ms. Fallback refreshes took
49.7/211.3 ms and deferred work 4/48.7 ms. Large spikes remain, notably
at first load and around the bridge. End-to-end arrivals including the
fixed camera still took 6–12 seconds on this machine.

On all 62 sites, 111,771 paired Rapier probes agreed with the old fences,
including 57,508 contacts. All 385,010 fallback triangles matched by
position, normal and colour. The complete and distant model counts were
unchanged. The two art decoders matched all 158 JSON parts byte for byte.
Across 17 GLBs, the new bake matched the previous geometry, colours and
bounds on 397 surfaces. No stranded colliders after leaving the route.

The Low captures peaked at 135 draws and 488,251 triangles across both
paths. No page or console errors. SwiftShader showed readback warnings,
1.49–2.67 fps, p95/p99 of 400–717 ms and 98–164 MiB of JS heap. These
short runs do not establish sustained memory stability or hardware speed.

Lint, formatting, build, 1,702 unit cases in 286 files and all 26 Chromium
cases passed without skips. Fixture, Lisbon and Bica passed at 500/48/93
frames in 30 seconds without console or page errors.

## Cross-city travel, pursuit and transit checks · 26 December 2026

Leaving Praça on foot could drop the parked hatchback from 3.31 to −12.54 m
while the game still drew the old square. Recovery then moved it 55.1 m on
return. Two live circuits including night storms now leave it within 0.13 m
of its starting position. After another six walking jumps, the player could
enter the same car, reach 7.88 m/s, brake and exit without damage or recovery.

Six matched Low trips (Alfama, northern sites, Belém, Bica, Praça and a
map-button trip) took 65.52 → 26.16 seconds in total on SwiftShader. During
tile replacement, old-scene submissions fell from 17–23 per trip to zero.
Same landing points and final worksite sets; no unfinished frames at reveal
instead of four in the north and two in Bica. This does not establish smooth
presentation: the software renderer still triggers the reveal timeout.

The second pursuit reproduced a three-star display when the wanted system
already held five. Four report and clear cycles now agree with the current
level immediately, with the HUD following on the next frame. On a Glória
round trip the service clock's returned stop height was off by about 38 m
each way; both now agree with the car and front/back street samples.

The initial 30-minute Low soak at d63586c completed 22 transfers, Alfama,
28E and the ferry, but not the coastal drive or full day. It failed timing
and first-return resource limits: 114 → 245 geometries and 34 → 41 textures;
heap 151.19 → 161.22 MiB. In a separate five-circuit fixed-state check the
same Praça view held 197 geometries, 34 textures and 789 GL buffers on every
return. Live laps include additional cars, signs, tile and transit models.
The fixed-state result does not supersede the soak. The initial playthrough
passed interiors, ferry and the ten-minute district run, not tutorial, chase
or coastal drive. The starter had run 25 m at the wall-clock timeout; the
coastal car had moved 10.6 m with all tyres down but was still closest to
route point zero.

Lint, formatting, build, 1,706 units in 286 files, 27 Chromium cases without
skips or retries and all three smokes passed. Fixture/Lisbon/Bica recorded
633/66/104 frames in 30 seconds and no console or page errors. Low diagnostic
captures were within draw and triangle budgets; software timings are not
reference GPU results.

The unchanged High travel stress test still failed on SwiftShader. Median
arrival across 34 jumps dropped from 21.24 to 4.59 s, maximum 31.26 to
5.46 s. No unfinished sites or chunks on return, wrong travel modes or
browser errors. All 34 reveals timed out. One Cais stop had no visible
sample; the other 33 recorded 73 visible intervals, all over 50 ms. The
second playthrough passed four of six, now including five stars, three
responders, an escape in Alfama and a second pursuit cleared by a paid
repaint. The tutorial and coastal drive again exceeded their wall-clock
limits. The latter was accelerating at 10.65 m/s on all four tyres.

## Coastal drive · 26 December 2026

The QA driver used to brake as soon as the penultimate vertex was closest.
On the return trip it braked 49 m from the end and stopped 29.22 m short.
It also cut across long bends in Belém. It now projects onto the current
street, looks ahead in metres and brakes for bends and the actual end of
the route. Player handling, route points and test limits are unchanged.

In a separate closed-road Chromium diagnostic, the same 6,548 m route ran
both ways with the real vehicle, Rapier and streamed Lisbon tiles. Inputs
and physics ran at 60 Hz in batches, waiting for tiles between batches;
this is not a wall-clock benchmark. At 10 Hz sampling, peak lateral error
from the requested lane fell from 23.42/17.15 m outbound/return to
2.40/2.24 m. Both reached the last point and stopped within 1.30 m of
its centre with a 1.20 m lane offset. No damage or recoveries. One of
8,683 samples lost all tyre contacts near (−1908, 259). The Belém bend
also showed small gaps between successive lengths of kerb and asphalt.

Lint, format, build, 1,710 unit cases in 287 files and all 27 Chromium
cases passed. Fixture/Lisbon/Bica smokes ran 462/48/79 frames in 30 s
without console or page errors. The seven Low diagnostic views peaked
at 133 draws and 488,251 triangles. SwiftShader ran at 1.42–2.00 fps.

## Traffic lights and rain · 26 December 2026

The 30-minute Low run on 7137b30 still failed on SwiftShader. It missed
22 arrival stability checks, timed out on the outward drive, did not
complete the return or the day, and failed frame, GPU, program and
resource checks. It also hit 353 draws in rain (limit 350). A separate
wet drive reached 352, including 247 for ten traffic rigs.

After retaining the distance models when lights are on, the same six cars
at a pinned camera cost 70 instead of 206 Low scene draws by night and
58 by day. Night triangles fell from 137,866 to 127,978. On High at
night the scene went from 279 draws and 195,384 triangles to 93 draws
and 172,449 triangles. The separate Low street drive peaked at 227
draws in 661 samples, with varying traffic. This does not establish a
30-minute pass or hardware frame rates.

Lint, format, build, 1,716 unit cases in 287 files and all 27 Chromium
cases passed. Fixture/Lisbon/Bica smokes ran 571/63/97 frames in 30 s
with no browser errors.

## Swarm merge of the dropped `main` work · 27 December 2026

`lisboa/swarm-20261227` joins seven lanes on top of `lisboa/continue-20261226`, which already
contains GitHub `main` (35 pull requests) but had kept its own tree. Each lane compared its area
with `main` and ported, kept or replaced the behaviour. Everything below was measured on cloud
machines without a GPU.

- **Streets.** Streets join across bends, junctions and tile lines, and grading follows curved decks.
  Sampled buried carriageway fell from 177,665 to 6,649 m². The fixed-step Baixa to Belém drive
  completed both ways without losing all wheel contact. A different return route still lost contact for five
  steps near (−5870, 1156). Tile gaps rose from 18 to 121 and steep road triangles from 325 to 1,498.
- **Travel.** Two offline sweeps made 14,636 landings with none in water, inside a wall or on the wrong
  level. Map travel is refused while wanted or riding.
- **Transit and people.** Every mapped call is ridden in order: 79 landable stops and two offshore turnarounds.
  Vehicles brake for the whole footprint of what is ahead. People keep apart, walk round the player and
  no longer stand inside rail cars.
- **Traffic and police.** The all-districts replay passed 12 of 12 with no overturned cars and no
  jam of 20 s away from signals.
- **Missions.** 29 missions and 34 routes pass stage, failure, retry and save checks. Three azulejos moved
  to ground the player can reach. Prompts say what a marker still needs.
- **Interface.** First-visit language, retry after a failed load, How to play, a warning before New game replaces
  a save, frozen time in photo mode, and phone layouts that keep Switch and ••• reachable.
- **Memory and drawing.** Ten rainy drive segments peaked at 267 of 350 draws. Three returns to the Praça held
  232, 234 and 235 geometries after setting aside a passing motorbike. The raw counts were 251, 234 and 235,
  which is 6.8% against a 5% limit. No growing leak was found.
- **Start-up.** Graded ground now arrives by region. The download before play fell from 10.9 to 8.1 MiB. On a
  simulated 20 Mbit/s line the city was ready in 6.8 s instead of 7.9 s. The 6 MB scaffold budget is still missed:
  the arch model alone is 4 MB.

Not verified: frame rate on real hardware, the 30-minute soak, and a continuous coastal drive in the browser.
`node scripts/check-lisbon-roads.mjs` stops at Alfragide because this pack has no signal within 469 m of
its test point.

Lint, format, build and 2,013 unit cases in 315 files passed. All 57 Chromium cases passed in 26.7 minutes on one
worker. Fixture, Lisbon and Bica smokes ran 592, 120 and 176 frames in 30 s with no browser errors, and the audio
check passed. `npm run build:lisbon` completed in 3 minutes from cached downloads before the region files were added.

Still missing from `main`: the 4 to 5 km view of the bridge and Cristo Rei, the binary road-graph worker,
radar rotation and unit choices, the F2 clean view, erase-all-progress and the five-minute browser soak.
