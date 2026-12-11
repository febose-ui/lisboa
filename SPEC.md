# LISBOA

This working spec records the requirements supplied in the lead brief. The separately referenced full spec was absent from the source checkout when Phase 0 started.

LISBOA is an original open-world game using real geodata for Lisbon, Monsanto and Alfragide. It covers latitude 38.68–38.78 and longitude −9.25 to −9.12. Download and normalize OpenStreetMap and Copernicus GLO-30, build 250 m chunks and stream them at runtime. Use Vite, TypeScript, Three.js and Rapier. All game art and audio must be original or CC0. Credit the geodata separately under its applicable terms.

## Milestones

| Gate | Acceptance                                                                                                                                              |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1   | The full bbox streams with real elevation, roads and grey buildings. Drive Alfragide → A5 → Monsanto → Baixa. Compare top-down screenshots against OSM. |
| M2   | Lisbon facades, landmarks, trees, water and day/night are visible in-game.                                                                              |
| M3   | Traffic, pedestrians, rideable trams and funiculars, and road-based GPS are working.                                                                    |
| M4   | Eight story missions run from start to finish with wanted heat, police pursuit, checkpoints, rewards, radio and save/load.                              |
| M5   | Benchmark the route at 1080p on a 2020 laptop GPU and reach 60 fps. Verify zero console errors, README, ASSETS.md and credits.                          |

The workers' feature briefs and ownership boundaries are in [.agents/worker-briefs.md](.agents/worker-briefs.md). The lead reviews file ownership, contracts, performance reports, tests and visible integration before marking a worker done. After each merge round, build, run tests and smoke-check the Vite dev server in headless Chromium for 30 seconds.

## Shared conventions

- Horizontal coordinates use WGS84 / UTM zone 29N (EPSG:32629). Subtract the published Praça do Comércio easting from eastings for game X. Subtract northings from the published Praça do Comércio northing for game Z. Positive X is east, positive Z south and positive Y up. Use metres throughout. Preserve the source DEM's orthometric elevation on Y and record the vertical datum in source metadata.
- Game bounds are half-open in X/Z. Chunk IDs are integer column and row separated by a comma. Negative coordinates use floor division. Heightmap bounds are inclusive sample extents with one shared row or column on tile seams. Position objects use named axes. Heading is radians around +Y with zero facing −Z.
- The normalized dataset and chunk manifest carry `CONTRACT_VERSION`. The W01 emitter and W02 builder use the same normalized object shape. The W02 manifest's URLs are relative to the manifest. W04 builds the in-memory road graph from serialized data. The graph preserves junctions across chunk borders and only merges connected OSM ways at matching road layers.
- Sky and related effects consume the shared clock, with local civil time from 0 to 24 and normalized weather channels. Mission data uses the published JSON Schema and the `pt-PT` and `en` string keys.
- Use `src/contracts` for cross-worker types. The lead owns the executable entry point and wires approved worker exports. Worker demos may import the contracts and modules in that worker’s own scope.

Sources for the shared geographic frame are the [national heritage record for Praça do Comércio](https://imovel.patrimoniocultural.gov.pt/detalhes.php?code=70275) and [Direção-Geral do Território's UTM reference](https://smos.dgterritorio.gov.pt/ajuda/coscid/pdf/ajuda_coscid.pdf).
