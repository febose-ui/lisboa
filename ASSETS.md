# LISBOA assets and source data

## Vehicle and street impacts · 26 December 2026

`tools/blender/gunfire.py` generates the three original vertex-coloured
patches in `src/art/gunfire.json`: a torn metal lip (99 triangles), a laminated
glass star (91) and a stone chip (77). No photographs, scans, textures or
third-party geometry. The panel strike, fracture, falling glass and tyre
sounds in `src/audio/cues.ts` are original Web Audio synthesis.

## Ball practice and sound · 26 December 2026

`tools/blender/glb/bola.py` generates the original panelled ball and wrist reel in
`src/assets/models/bola.glb` in Blender. The model uses vertex colours and baked
occlusion. The tether follows a simulated arc. The fallback uses a locally drawn
panel texture. No third-party models, textures or recordings are involved.

Rádio Fanal 95.7 and Rádio Tasca 102.8 extend the five original stations with
procedurally composed programmes. Short action cues, surface footsteps and ride
motors are original Web Audio synthesis, not recordings of Lisbon.

## Lisbon landmarks and interiors · 26 December 2026

Original geometry authored in the project's scripted Blender pipeline, not surveys,
scans or manufacturer models. `tools/blender/glb/skyline.py` builds the Santa Justa
tower and its moving wood-panelled cabin. `harbour.py` builds the frigate Dom Fernando
II e Glória, the Barracuda submarine, their fitted museum docks and the tower crane.
`fittings.py` builds the gilded reredos for Jerónimos, the armoured display and bound
chest for São Jorge, and a two-sided filling station sign. The GLBs are `santa-justa`,
`harbour` and `fittings` under `src/assets/models`. Colours and occlusion are baked.

The original `arch`, `columns`, `bridge`, `castle`, `jeronimos`, `padrao` and
`cristo-rei` GLBs now decorate their mapped sites. The visitable rooms are fictional.
Ship ways 155449351 and 232222207, construction footprints, station names and locations
are from © OpenStreetMap contributors (ODbL 1.0), on the existing Copernicus terrain.
Names are plain text; no company marks, art or third-party textures were imported.

## Rail and ferry vehicles · 26 December 2026

The yellow 28E, Bica, Glória, Lavra and the fictional **Maré Clara** ferry are original
scripted Blender models. `tools/blender/glb/funicular.py` builds each three-compartment
car with separate cabin pivots, glazed doors, brass-framed illuminated name boards,
wipers and grab rails. `tools/blender/glb/transit.py` builds the tram with its route
blind, mirrors, roof vents and collector, and the ferry with its open deck, mooring
heads and coiled lines. These are interpretations, not operator assets or surveys.
The GLBs under `src/assets/models` include baked vertex occlusion and separate distant
meshes. No external model, photograph or texture was used.

The 28E and Lavra alignments and stops are derived from © OpenStreetMap contributors
under ODbL 1.0. See [the transit source notes](src/transit/README.md) for the source
identifiers, derivation and limits of the simulated services.

The game models, textures, facade patterns, vehicle and character geometry, atmospheric effects, audio synthesis and radio programme are original to LISBOA. The city renderer combines those assets with the following geographic data.

| Source                                                                                                  | Used for                                                                                                                                                                                            | Terms                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [OpenStreetMap](https://www.openstreetmap.org/copyright)                                                | Roads and traffic controls, building footprints and tags, parks, water, rail, Bica, Glória and 28E tram tracks and stops, ferry terminals, viewpoints, landmark siting and Praça do Comércio paving | © OpenStreetMap contributors, ODbL 1.0                                                                                                      |
| [Copernicus DEM GLO-30](https://spacedata.copernicus.eu/collections/copernicus-digital-elevation-model) | Surface elevations for the live city                                                                                                                                                                | GLO-30 licence. © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA |
| [Arvoredo](https://dados.cm-lisboa.pt/en/dataset/arvoredo)                                              | Mapped street-tree coordinates and species codes                                                                                                                                                    | Município de Lisboa, CC0 1.0                                                                                                                |
| [Candeeiros de Iluminação Pública](https://dados.cm-lisboa.pt/dataset/candeeiros-de-iluminacao-publica) | Mapped locations of freestanding streetlights                                                                                                                                                       | Município de Lisboa, CC0 1.0                                                                                                                |
| [Mapzen Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)                | Elevation fixtures in the standalone terrain demo                                                                                                                                                   | See Tilezen source attribution                                                                                                              |
| [Fraunces](https://fonts.google.com/specimen/Fraunces)                                                  | `Lisboa Display` interface and title typeface, self-hosted Latin/Latin Extended WOFF2 subsets                                                                                                       | Undercase Type, SIL Open Font License 1.1                                                                                                   |
| [Inter](https://fonts.google.com/specimen/Inter)                                                        | `Lisboa UI` interface typeface, self-hosted Latin/Latin Extended WOFF2 subsets                                                                                                                      | Rasmus Andersson, SIL Open Font License 1.1                                                                                                 |

Terrain heights are a bare-earth estimate derived from GLO-30 and OSM building mass. The D. José I monument, the Lisbon landmark models (Ponte 25 de Abril, Castelo de São Jorge, Jerónimos, Padrão dos Descobrimentos, Cristo Rei, Elevador de Santa Justa and the Praça arcades — procedural geometry sited from OSM ways and relations, no textures or third-party models), the tram, funicular and ferry models, the miradouro furniture, the azulejo motifs (procedural canvas and shader patterns), the tram bell synthesis, the sculpted vehicle bodies and wheels, the clothed player rig, the reflection sky gradient, the calçada sett pattern, the plaster palette and the post-processing grade are original. Surveyed OSM `building:colour` and `roof:colour` values override the palette where mapped. Real footprints and locations follow the source geometry. Facades, roof finishes, trees and lamp bodies use simplified original models. The source inventories give street-object coordinates. Lamp dimensions and aiming, tree height and canopy size are estimated for rendering. The source notes and build commands are in [README.md](README.md) and [the OSM pipeline guide](tools/osm/README.md).

Crash deformation, the scooter body and bonnet smoke are procedural LISBOA assets. The
coastal-drive reference route uses OSM road geometry. Tyre grip uses game-authored
coefficients over the streamed carriageways and paving classes.

Crowd models, clothing palettes, gait animation and the player's vault, cover, punch and
knockdown poses are original procedural assets. Rua Augusta crowd paths follow the mapped
pedestrian street.

Traffic signal posts use mapped OpenStreetMap coordinates. Signal meshes, lens colours,
phase timings, driver horn sounds and simulated pavement links are original to LISBOA.

Police cars use original white and blue bodywork, stripe geometry and alternating blue
beacons. The in-game search radar draws the streamed OpenStreetMap road centre lines.

The story, mission text, objective pointers and collectible azulejo pattern are original.
Mission placements use the streamed Lisbon roads, transit routes and landmark alignments.

The title screen uses the live Praça do Comércio scene. The HUD artwork and title and
menu layout are original LISBOA assets.

The engine, tyres, impacts, horns, sirens, tram motors, Tagus wash, gulls, crowd,
weather and calçada footsteps are synthesised LISBOA effects. Rádio Vaga 98.6,
Rádio Mirante 91.3 and Linha Noite 104.2 use original compositions, station names,
advertisements and DJ copy generated in the browser. The game ships no audio samples.

The four azulejo masks in the runtime texture atlas and the distant building and
tree silhouettes use original LISBOA geometry and patterns. Building placement
and surveyed colours still come from OpenStreetMap.

The first-drive coach, credits screen and wet-street reflection shader are original
LISBOA work. The credits screen lists the map and elevation sources from the world
manifest with their licences. G12 screenshots in `docs/screenshots/g12/` are captures
of the game canvas.

The skinned player, revised pedestrian silhouettes, Bica cabin and limestone sett texture are
original procedural art. Praça do Comércio retains the mapped fine-gravel centre and uses an
original dark stone border inspired by the documented central esplanade. Bica’s car uses its
historic yellow and cream palette and stepped body. [Lisbon municipal Baixa survey](https://www.lisboa.pt/fileadmin/portal/temas/urbanismo/planos_pormenor/baixa_pombalina/pecas_escritas/relatorio_anexos/pp_baixa_pombalina_relatorio_05_relatorio_setorial_carac_espaco_publico.pdf#page=13) · [Ascensor da Bica heritage entry](https://imovel.patrimoniocultural.gov.pt/detalhes.php?code=70154)

The Tagus wave slopes, moving cloud fields and actor contact shadows use original procedural
textures. The river follows the mapped water geometry and borrows cloud colours and sunlight from
the in-game atmosphere.

The stone sills, cornices and iron balconies use original modelled geometry. Painted shutters,
window reveals, glazed azulejos, terracotta roof courses and limestone paving use original
procedural materials. Grass geometry and its green and dry turf variation are original. Mapped
OpenStreetMap landuse limits where grass grows, and mapped footprints and colour tags guide the
buildings. The municipal surveys informed the architectural features and the scale of the paving.
[Baixa building typologies](https://informacao.lisboa.pt/fileadmin/portal/temas/urbanismo/planos_pormenor/baixa_pombalina/pecas_escritas/relatorio_anexos/pp_baixa_pombalina_relatorio_07_tipologias_arquitetonicas_construtivas.pdf#page=2) ·
[Lisbon public-space pavement specification](https://informacoeseservicos.lisboa.pt/fileadmin/download_center/normativas/regulamentos/espaco_publico/RInfraEspaPub_DR18_Av14828_2015.pdf#page=15)

The tapered trunks, forked branches, lobed crowns, and shared bark and foliage atlas are original
procedural assets. The municipal tree inventory supplies the mapped street positions and species
classes. The tree guide informed the umbrella-shaped stone pines and the flowering jacarandas.
[Lisbon tree guide, stone pine](https://cidadania.lisboa.pt/fileadmin/atualidade/publicacoes_periodicas/ambiente/Guia_das_25_arvores_de_Lisboa.pdf#page=27) ·
[Lisbon tree guide, jacaranda](https://cidadania.lisboa.pt/fileadmin/atualidade/publicacoes_periodicas/ambiente/Guia_das_25_arvores_de_Lisboa.pdf#page=22)

The Praça do Comércio square life is original procedural work:

- café tables, bistro chairs and parasols;
- striped market stalls with produce crates;
- the fishing boats, launch and sailing boats;
- the pigeons and gulls;
- the seated, talking and photographing poses.

The stall valances carry no lettering or brands. Parked cars and taxis reuse the game's own
original vehicle models. The black-and-green taxi follows the city's traditional livery colours
and carries no operator marks. Bench, lamp and kiosk positions come from the existing
`pracaFurnitureLayout`. The mapped OpenStreetMap paving polygon (`way/677181958`) bounds where
people walk.

The arched calçada laying pattern and the limestone strips on Praça do Comércio are original
procedural shading. The strip layout follows the OpenStreetMap areas that map the square's
compacted-gravel sections (`highway=pedestrian`, `surface=fine_gravel`).

The castle plinth and weathering, and the night floodlight shading are
original procedural geometry and shading. No photogrammetry, scans or third-party models are used.
The flag on the castle keep is a simple two-field banner.

The R7 Praça arcade gallery (arches, soffit, shopfronts, lanterns) and the lamp light pools are
original procedural geometry and textures. The gallery follows the mapped OSM wing footprints.

The R7 pedestrian clothing palette is an original choice of flat colours.

The R7 radar is drawn at runtime from the streamed OpenStreetMap data (ODbL).

The R7 C10 repaint garages ("Oficina do Chafariz", "Garagem Boa Hora", "Pinturas Martim") are
invented businesses. Their roller doors, posts, lamp and painted sign boards are original geometry and
canvas text built in code; the repaint palette is a set of plain flat colours.

The R7 C11 jobs use invented businesses (a Belém bakery, a Bairro Alto kitchen, a postcard printer, a
fado house) and real public places from OpenStreetMap (ODbL): street names, miradouros and 28E stops. It carries an
"© OpenStreetMap" line under it, and the full source list is in Pause → Credits.

The R7 C12 places ("Casa da Inês", "Café Ribeira Velha") are invented. Their street doors, awning
and sign boards, and the safe house, café and garage interiors (furniture, the azulejo and chequered
tile patterns, the paint cans) are original geometry and canvas drawings made in code. No textures
or models were imported.

The R7 tuk-tuk, scooter riders, delivery boxes, street musicians (guitar, accordion, open case) and
their sway are original low-poly models built in code. The busker music is the existing procedural
guitar synthesis in `src/audio/ambience.ts`; no recordings are used. Bus-route street names come from
the streamed OpenStreetMap data (ODbL).

R8 traffic at a distance uses a reduced mesh baked from the original LISBOA vehicle bodies
and simple tyres. The C13 benchmark uses the existing OpenStreetMap road graph and game
canvas. No external models, textures or audio were added.

The D1 recordings show the game canvas and the existing OpenStreetMap signal placements.
All camera tests use LISBOA geometry. No models or external footage were imported.

The D2 wall lanterns, lamp housings, segmented vehicle light clusters, light-field falloff and
headlamp footprint are original procedural geometry and shading. Municipal lamp coordinates remain
open data as credited above; no lamp textures, vehicle references, models or audio were imported.

The D3 Belém waterline apron, footings, stone access bridge, piers, parapets, landing and
plinth doorway are original procedural geometry. Only the access path alignment and monument
outline come from OpenStreetMap (`way/118490306` and `way/24341353`, ODbL); no photographs,
textures, scans or third-party models were imported. Waterfront visitors reuse the existing
original pedestrian models.

The D4 dashboards, seats, steering wheels, occupants, caps, tailgate details and exhausts are
original procedural geometry. They use no photographs, scans, manufacturer references, textures
or third-party character/vehicle models.

D5 uses original procedurally drawn shop signs, tile panels, graffiti, textile patterns and eleven instanced families of street props. All twelve shops are fictional.

D6 adds no external artwork. The directional hint uses text arrows.

D7 adds the original Low Tide story, bilingual captions, noticeboard art, map pins and camera moves. No licensed media was added.

D8 uses original room geometry, jackets, counter displays and signage for Tasca da Candeia, Linha do Chiado, Folha do Rossio and Oficina Pistão.

D9 adds original procedural umbrella and wiper geometry and wet-weather shading.

D10 adds original synthesized music for Costa Lenta 87.9 and Pátio 101.5, wind, crowd and fado textures, and original stylised Portuguese radio syllables. No imported recordings.

D11 uses © OpenStreetMap contributors (ODbL, 12 December 2026 Almada extract, ways 10073105, 22286596, 683823411, 22635104 and 1107958191) and the existing Copernicus DEM GLO-30 attribution for the southern approach. No new proprietary material.

D12 uses original radar symbols and bilingual labels.

D13 uses an original camera path and game-only footage. The capture script writes map attribution into indexed WebM files when FFmpeg is installed.

D14 includes game-only ferry captures with existing map attribution.

D3+ adds original Forno da Rosa signage, terrace, stop furnishings, bicycles and visitor poses on OSM way/664870776, node/4379567943, way/591788019 and way/181368967. Existing map attribution applies.

D4+ adds an original procedural saloon shell, glass, light details and paint variants. The fleet and pose sheets use only in-game geometry. The handset, screen and lens share the pedestrian draw.

E1 derives shared-track intervals from the existing ODbL 28E alignment. Regenerate with `node --experimental-strip-types tools/osm/build-tram-blocks.mjs` after changing the route.

E2 includes original Portuguese and English prompts and viewport captures.

E3 adds original procedural vessel, passenger and wake art. All colours, shapes and foam noise are authored in code.

E5 uses existing OpenStreetMap river relation 22661194. The extra 750 m is a visual continuation beyond the survey cut, with no added roads or destinations.

E6 adds original procedural quay paving, railings, life rings, iron and timber hall geometry, benches, tiled walls, lamps and canvas lettering. OpenStreetMap way/39627722 supplies only the terminal outline; existing map attribution applies.

E7 adds no external artwork. The cinematic change uses renderer-side procedural grading, antialiasing, occlusion and bloom.

E8 adds original procedural cirrus noise, facade weathering, reflective window treatment, asphalt/calcada/grass detail, tree bark and foliage cards, player anatomy/clothing and crowd anatomy. No external models, textures or licensed media were added.

R10 F5 adds original procedural walking and running cycles, waiting gestures, garment cuts,
wrist geometry and crowd contact shadows. The phone pose reuses the existing handset.
The screenshots show LISBOA in Chromium. No new external artwork or recordings were used.

R12 F6 adds original procedural Cais do Sodré quay, transport halls, concourse canopy,
ticket readers, benches, rails, gangway, pontoon, lamps and canvas lettering. OpenStreetMap
way/39658869 supplies only the terminal outline and existing map attribution applies. The
Tagus water changes use existing generated noise plus new shader math; no external textures,
models, photographs or recordings were added.

R12 F7 adds no external assets; it only tunes procedural world streaming budgets.

R13 F8/F9.1 adds no external assets; photo mode and cloud shading use only renderer-side
procedural geometry, noise and composition.

R14 F9.2 adds original procedural passenger-car sculpture: plan-tapered shells, arch lips,
rear screens and wipers, thinner pillars, shoulder/rubbing strips, revised light clusters,
open-spoke wheels and procedural paint-wear shading. No manufacturer references, vehicle
models, textures, scans, photographs or recordings were added.

R14 F9.3 adds no external assets; it tunes the original procedural bracket-lamp placement and analytic light-field shading.

F9.4 reshapes the original procedural player and clothing. No new external assets.

F9.5 uses original procedural car meshes and the existing paint and glass materials.

F9.6 realigns the original Cais do Sodré gangway and railings with the existing pontoon. No new assets.

F9.7 uses an original CSS map pin and bilingual prompts. No external assets.

The F9.9 calçada sound filters the original synthesized tyre noise according to the existing OpenStreetMap paving grid. It uses no new recordings.

The December 23 Blender models (`tools/blender`, exported to `src/art`) are original scripted
geometry: the private hatchback, traffic shells, the player's head, hair and hands, café
tables and the Praça do Comércio pavilions. No scans, base meshes, manufacturer drawings,
photographs or downloaded models were used. The number plate is set in Blender's bundled
default font and baked to triangles. The pavilions stand on OpenStreetMap ways 96315907 and
96313047, under the existing map attribution.

The crowd figures, delivery van and city bus added on December 24 are original scripted
Blender geometry under the same terms. The bus colours and destination text are generic;
no operator livery, logo or timetable was copied.

The scooter, tuk-tuk, riders, Belém Tower and D. José I monument models are original scripted Blender geometry
under the same terms. The tower stands on OpenStreetMap way 24341353 and its footbridge on
way 118490306. Its heights and carving are an interpretation, not a survey.
