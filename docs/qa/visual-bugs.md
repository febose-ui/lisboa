# Visual bug log — GTA Lisbon visual overhaul

Evidence baseline: `.cache/visual/baseline/cinematic` captured on Apple M4 Metal Chromium at 1920x1080, commit before renderer integration. Entries are ranked by visual impact.

## Open

1. **Blow-out limestone/calcada paving** — `praca-overview.png`, `alfama-lane.png`: Praça do Comércio and Alfama sidewalks are almost white in sunlight, with weak macro tone separation and little sun/shade shaping. Fix in Phases 1–3 through exposure, lower albedo, macro variation and lighting contrast.
2. **Repetitive flat facades** — `praca-overview.png`: Baixa blocks repeat identical shallow dark window rectangles and saturated yellow plaster; window depth, ironwork, weathering, shutters and district variation are insufficient.
3. **Broccoli vegetation** — `alfama-lane.png`: trees use oversized, clipped, saturated green foliage blobs on smooth cylindrical trunks; silhouettes repeat and species identity is absent.
4. **Toy hero vehicle** — `hero-car-three-quarter.png`: slab-sided teal body, flat glass, simple lamp stickers, no panel gaps, shallow arches, toy wheels and no visible interior detail.
5. **Crowded dated HUD** — all three captures: top-left panel combines branding, location, buttons and developer selects in small low-contrast text; bottom control strip is permanently dense; minimap and attribution are cramped.
6. **Weak shadow presence** — `praca-overview.png`/`hero-car-three-quarter.png`: people, props, building bays and the vehicle lack convincing contact and directional shadow separation despite bright sun.
