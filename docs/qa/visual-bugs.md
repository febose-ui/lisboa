# Visual bug log — GTA Lisbon visual overhaul

Evidence baseline: `.cache/visual/baseline/cinematic` captured on Apple M4 Metal Chromium at 1920x1080, commit before renderer integration. Entries are ranked by visual impact.

## Current audit — 2026-12-13, commit `e4c96e8`, Apple M4 Metal Chromium, 1920×1080 High/cinematic

Evidence: `.cache/visual/current/*.png` captured with `node tools/visual/capture.mjs .cache/visual/current --preset=cinematic --size=1920x1080 --only=praca-overview,rua-augusta-day,alfama-lane,hero-car-three-quarter,player-portrait,hud-driving,title-screen,calcada-close,graca-skyline,tagus-sunset` on the cloned generated city pack. These observations supersede the older punch list where they disagree.

1. **Hero vehicle remains the largest realism break** — `hero-car-three-quarter.png`, `hud-driving.png`: the body is still a slab-sided teal toy with no door shut lines, painted-on lamp blocks, shallow wheel arches, flat glass and oversized simplified proportions. The paint now has some reflection, but the underlying silhouette and fittings are not credible at one to eight metres.
2. **Vegetation still reads as clipped broccoli** — `alfama-lane.png`, `graca-skyline.png`: crowns are repeated dark clumped spheres with hard silhouettes, no branch-level structure, little colour variation and weak shadow casting. Trunks are smooth vertical cylinders.
3. **Close-up people remain mannequins** — `player-portrait.png`: the player face is smoother than the baseline but eyes, mouth and hair are flat decals/volumes; the hands split into stick-like fingers; crowd bodies are rigid dark simplified figures with little cloth or skin material separation.
4. **Paving detail improved but sunlit ground is still too pale** — `calcada-close.png` shows convincing small sett scale and joints, while `praca-overview.png` and `alfama-lane.png` still lose macro variation at distance and read as near-white paper rather than sunlit limestone.
5. **Facades have gained depth but remain repetitive and clean** — `rua-augusta-day.png`: shutters, reveals, wrought iron and awnings are visible, but bays repeat mechanically, plaster weathering is faint, ground floors are flat saturated panels, and distant blocks in `graca-skyline.png` collapse into grey grid miniatures.
6. **Lighting lacks photographic separation** — all scene captures: shadows are weak or diffuse, shaded streets are flat, sunlit limestone and shaded walls do not separate enough, and there is no convincing aerial perspective into the river/skyline distance.
7. **Sky and distance are empty** — `graca-skyline.png`: clear sky is a nearly featureless gradient; distant roofs and hills are bright grey paper cutouts rather than blue-grey haze layers.
8. **HUD captures include QA controls and are not the shipping layout** — the capture harness runs `qa=1`, so the crowded developer selects in these images overstate the shipping HUD. The minimap, bottom hints and small mission controls still need redesign, but future UI before/after evidence must separate player mode from QA diagnostics.
9. **One texture-policy violation remains** — every capture reports a generated colour texture named `5bd2feae-f8c0-4fa2-8097-910449043cde` with an empty colour space in slot `map`; find and fix its creation site.

Performance note for these fixed views: most frames sit at the 16.7/16.8 ms vsync bucket, but several views include isolated 33.3 ms frames during the short post-teleport measurement (`rua-augusta-day`, `calcada-close`, `hero-car-three-quarter`, `hud-driving`). Treat this as a teleport/warm-up warning, not final proof; use the new teleport stress harness after streaming work.

## Open

1. **Blow-out limestone/calcada paving** — `praca-overview.png`, `alfama-lane.png`: Praça do Comércio and Alfama sidewalks are almost white in sunlight, with weak macro tone separation and little sun/shade shaping. Fix in Phases 1–3 through exposure, lower albedo, macro variation and lighting contrast.
2. **Repetitive flat facades** — `praca-overview.png`: Baixa blocks repeat identical shallow dark window rectangles and saturated yellow plaster; window depth, ironwork, weathering, shutters and district variation are insufficient.
3. **Broccoli vegetation** — `alfama-lane.png`: trees use oversized, clipped, saturated green foliage blobs on smooth cylindrical trunks; silhouettes repeat and species identity is absent.
4. **Toy hero vehicle** — `hero-car-three-quarter.png`: slab-sided teal body, flat glass, simple lamp stickers, no panel gaps, shallow arches, toy wheels and no visible interior detail.
5. **Crowded dated HUD** — all three captures: top-left panel combines branding, location, buttons and developer selects in small low-contrast text; bottom control strip is permanently dense; minimap and attribution are cramped.
6. **Weak shadow presence** — `praca-overview.png`/`hero-car-three-quarter.png`: people, props, building bays and the vehicle lack convincing contact and directional shadow separation despite bright sun.

## 2026-12-13 · R0 inspection

High (legacy cinematic), 1920×1080 at fad0afb, before counter changes.
The Praça overview has an almost uniform grey sky, a blurred foreground strip
and an abrupt change in paving detail across the road. The car's rear lights
look flat, the rear bumper is angular and the door reflections form long
triangles. Both captures include a permanent keyboard strip. Local originals
are under `.cache/before/`.

R0.6: the first interior framing intersected a passenger's head. The revised
view shows the dash and steering wheel, which need dimensional detail. The
wheel close-up shows the caliper but angular arches. The chase test reads
80 km/h at the frozen physics pose and still shows the interaction hint.

The High baseline montage at 5a7779a showed the old kerb camera inside a
building, the long-shadow lookout facing a wall, a crowd too far from the
camera, and only open water in the Tagus view. Santa Luzia's anchor was
roughly a block from the mapped pergola. Reframe the kerb on the local road
centreline, target the two mapped terraces, and use the actual stopped 28E
and Praça crowd positions. Check the corrected frames before blessing them.

High first sweep, 68 frames (docs/screenshots/rev/R0/baseline/high-contact.jpg).
The player portrait and close-up showed a car because the storm shot left
the player driving. The tree camera saw a tile wall. The night car was too far
away. The cab stayed in motion across UI states after the chase. Changed the
rig to isolate walking shots, assert actor mode and vehicle type, move the
chase after the other UI views and target a sampled tree from the municipal
inventory. The original sheet is retained as defect evidence only.

## 2026-12-13 · R3 lighting inspection

Inspected the original High frames from the R0 production build in .cache/r0/high.
Praça has little grounding at the lamp feet and an almost featureless sky. The
right side of Rua Augusta has deep shade but the glass on the ground floor
is uniformly blue even in recesses. Alfama has a sharp discontinuity between
dark tree crowns and bright paving, with no distinct trunk shadow. The Graça
roofscape dissolves into a narrow grey band and many roof planes have the same
flat membrane. The original scene screenshots also contain the HUD.

## 2026-12-13 · R0 Low and R4 shadow inspection

The Low run still carried the car into Santa Luzia, where the dashboard
occluded the lookout. Tree-close faced a patterned exterior wall. The new
walking restart and tree coordinates need a clean repeat. The tram at Graça
is visible, though the roof and windscreen are plain boxes. The wheel has
a clear silhouette, but a very dark ungrounded tyre. The Praça crowd appears
to stand above the paving. Rua Augusta's arcade shadow has a hard boundary
even far from the caster.

## 2026-12-13 · Medium scene inspection

The walking restart restores the portrait and the corrected tree close-up
frames a trunk with a severely clumped canopy. Santa Luzia still clips the
player, and a nearby building blocks the river. The Bica view follows the
surveyed street downhill but shows bare paving. Bridge-sunset now frames
the suspension bridge. Its tower disappears at the waterline with no
reflection. The ferry in tagus-sunset has the same problem. Night-river
shows broad, unrelated patches of light across the foreground. The separate
minimap root remains visible in this audit.

## 2026-12-13 · High dynamic resolution regression

A High run at 97a07b9 returned nearly black output after reducing render
scale, even while the frame sampler reported normal throughput. Chromium
reported GL_INVALID_FRAMEBUFFER_OPERATION on the multisample resolve.
The depth texture had been detached from render-target ownership, so
resizing disposed only the colour storage. Keep it owned, use integer
drawing-buffer dimensions, and treat invalid GL operations as capture
failures. The repeated Praça and Rua Augusta shots show the city again.

### R0 review of all four contact sheets · 2026-12-13

The Low portrait contains the vehicle. The early scene stills show HUD chrome.
The long-shadow view intersects a post and the Santa Luzia shot has an objective
diamond over the terrace. Several car shots need closer framing, especially
the interior, which looks through the windscreen. Reject these as regression
fixtures. Preserve their original performance measurements in the audit.

### R3–R6 High review · 2026-12-13

The Praça arcade loses depth in blue haze while the shaded Rua Augusta paving
turns navy. The bridge now has a recognisable tower and cable reflection but
the waves form interference bands. Bica shows both rails and the descent.
Santa Luzia remains blocked. Recheck the terrace with the HUD geometry hidden.

### R7 roof review · 2026-12-13

High captures at 259aaad in .cache/roof-before/high show grey flat roofs
covering most of Graça. Many older parcels have a slanted party wall or
a recessed corner. The rectangular planner excludes these parcels even
when they have no mapped roof shape. Preserve mapped flat roofs and
courtyards. New roof planes must stay within the surveyed footprint.

## 2026-12-13 · R0 reference review and R7–R8 streets

The High reference sheet exposed a standing avatar across the asphalt
transition and a nearby trunk across the long-shadow overlook. The Alfama
stair views showed an open terrace. The pack collapses stairs to ordinary
paths. Escadinhas do Terreiro do Trigo has named sloping segments suitable
for a matched dry/wet pair. Inspect tread continuity and ground penetration
before approval. The Alfama trees shot includes a distracting overhead slab.
The obstructed view at Santa Luzia is an original scene defect documented
by the matched camera trial. Preserve that comparison. The car interior
has a solid teal dash and only a sliver of cabin trim.

Graça gained terracotta roofs in the parcel trial. Check the large roof
near the Alfama kerb for overhang. The street lamps light the rainy car but
the rear glass has a strong highlight. Night river reflections are
repeatable after freezing ferry heave and wake motion.

## 2026-12-13 · R14 Ultra presentation audit

At e1f9008 the Praça overview shows an abrupt transition from mottled setts to smooth
cream paving in the foreground and weak grounding under the people. Retain the
paving and distant arcade detail when testing presentation changes. The scene
uses post AA but the canvas multisamples the final full-screen triangle too.

## 2026-12-13 · R12 bloom audit

The Ultra car-night-rain view at e1f9008 has a solid yellow windscreen reflection,
a tiny intense red core on each tail lamp and little light spreading onto the
surrounding metal. The Praça view of the same car has white highlights on the
wheels. Check both scenes for loss of edge detail or broad veiling glare.

### R12 comparison · 2026-12-13

Reviewed docs/screenshots/rev/R12/compare.jpg and the full car-night-rain
capture. The reconstructed lamp cores retain colour, the street still has
long gold reflections, and Rua Augusta's awning no longer blooms into the
next shop. The bright rear glass remains too opaque and the grille, rear
hatch and body still read as flat panels. The comparison also includes a
warm-up change and different dynamic scales. The large difference on the
hero-car paving needs a repeat at matched dimensions before blessing.

## 2026-12-13 · R15 navigation

The archived High sheet and r27 driving capture show a tiny navigation circle
and a narrow speed readout. The renderer holds the same radius at all speeds.
Map drag stops abruptly on pointer release. Inspect route anchoring, north
orientation and phone-sized legibility during the viewport sweep.

### R15.7 · 2026-12-13 · Settings

Inspected all four High settings PNGs from d258a1d in .cache/menu-before/high.
General mixes graphics, audio, language and input. No slider values appear
on that page. Field of view sits apart from sensitivity. The controls list
extends below the panel with no persistent navigation. The green and peach
theme differs from the blue and limestone menu palette.

Reviewed the R15 sheet and all seven High pages. The category list stays put
while the bindings scroll, and range values are now visible. Display and
Language still have excess empty space. On the smaller screens, check that
the horizontal category list scrolls to the focused control. The four old
settings views changed beyond their thresholds and remain unapproved.

### R15.2 · 2026-12-13 · Player HUD

Inspected the Low 1024×640, 390×844 and 844×390 on-foot PNGs in .cache/layout
from 20f76d2. The header duplicates the title and is oversized on phones.
The long faded control strip is unreadable over stone, the radar attribution
is tiny, and the empty cash display distracts from the action. The noticeboard
prompt meets the radar at the portrait size.

### R7 and R8 · 2026-12-13 · Ultra review

The d9f7b7c Ultra images from the four-preset verification run show broad
areas of low contrast across the foreground paving in praca-overview and
calcada-close. Preserve the dark border detail while distinguishing worn
limestone from compacted gravel. Rua Augusta has strong colour separation
but repeated cafe furniture, awnings, bottles and pastries along both
frontages. Square windows form identical rows even on adjoining buildings.

### R11.5 · 2026-12-13 · Graça

Ultra tram-28e-close at d9f7b7c shows a blank solid windscreen, rectangular
headlight, hidden destination panel, slab sides and a largely invisible
undercarriage. A roof pole runs through a gap in the skyline. Keep the
track, bell, service, camera and boarding behaviour unchanged for comparison.

### R11.1–3 · 2026-12-13 · Ultra car close-ups

At d9f7b7c the hatchback side is nearly flat between angular wheel wells.
A painted horizontal surface runs right through the cabin, hiding the seats
and steering column. The back window looks opaque in rain. The tyre and
outer rim are visibly polygonal and a red brake part uses the tail light
material. Review the same exterior, wheel, cabin and rain cameras after edits.

### R13.5 · 2026-12-14 · Streets the car cannot drive

Found while planning the camera routes (`tools/play/camera-routes-plan.mjs`),
on the 373aa27 tree with High at 960×540.

- **Rua Marechal Saldanha is walled off.** A generated building closes the
  top of the street at about (−842, −360), next to Largo do Calhariz. The
  QA car stops against the facade, so the Bica lanes (Travessa do Sequeiro,
  Rua da Bica de Duarte Belo) cannot be reached by car. The R13.5 descent
  route uses Rua do Alecrim instead.
- **Escolas Gerais is narrower than the car.** At (688, −676) the hatchback
  wedges between balconies. The 28E squeezes through this street in real
  life. The Alfama route climbs by Rua de São Tomé instead.
- **Limoeiro bend facades crowd the centreline.** At (525, −472) the car hits
  the right-hand facade when following the mapped centreline. With a 1.2 m
  left offset it passes cleanly.

### R18 · 2026-12-14 · alfama-trees

The fixed view `alfama-trees` (eye 1.75 m above ground at (465.4, −410))
has a large beige slab with a white edge across the top third, on every
preset. The tree crown above it shows that the camera sits under a raised
structure. The capture is not representative of the street.
