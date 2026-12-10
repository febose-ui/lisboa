# `tools/dem` — Copernicus GLO-30 reader

Small, dependency-free reader for the Copernicus GLO-30 Cloud-Optimized GeoTIFF
used by W01.

- `fetch.ts` — builds the 1° tile name (`Copernicus_DSM_COG_10_N38_00_W010_00_DEM`
  for the LISBOA bbox), downloads it from the public Copernicus AWS bucket, and
  caches it in `.cache/dem/` with a SHA-256 sidecar.
- `geotiff.ts` — parses classic TIFF IFDs, georeferencing tags, tiles/strips,
  Deflate compression and the floating-point predictor (predictor 3), and
  samples elevations bilinearly. Predictor 3 accumulation spans the entire shuffled row. PixelIsPoint tiepoints are sample centres. The reader decodes only the requested lon/lat window.
- `tiff-fixture.ts` — deterministic writer used by the tests (predictor 1/3,
  Deflate/uncompressed, WGS84 georeferencing, no-data).

The uploaded tile is 3600 × 3600 at 1 arc-second, Float32, tiled 1024 × 1024,
WGS84 (EPSG:4326). Heights are Copernicus DSM orthometric metres (EGM2008) and
are passed through unchanged; they are not converted to ellipsoidal heights.

LICENCE: © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018,
provided under COPERNICUS by the European Union and ESA; all rights reserved.
Attribution is required. See `tools/osm/README.md` for the full source notes.

Tests: `tools/dem/geotiff.test.ts` (also checks the cached real tile when
present).
