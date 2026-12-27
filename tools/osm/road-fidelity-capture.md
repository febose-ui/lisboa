# Road-fidelity capture (`tools/osm/road-fidelity-capture*`)

Repeatable acquisition and provenance for the two OSM layers that the road
cache does not contain: mapped traffic-signal nodes and turn-restriction
relations over the contract bbox (**38.68–38.78 N, −9.25 to −9.12 E**).

The road cache and `NormalizedWorldData` are way-only. `road-fidelity.ts` can
parse signal nodes and restriction relations, but something has to fetch them,
prove the response is real and current, and keep it reusable offline. This tool
does exactly that and stops there: it does not parse the sidecar, touch the
shared fetcher, or write into Git.

Owned paths: `tools/osm/road-fidelity-capture.ts`,
`road-fidelity-capture.test.ts`, `road-fidelity-capture-cli.ts`,
`road-fidelity-capture-cli.mjs` and this guide. The recovered parser
(`road-fidelity*` without `-capture`), `fetch.ts`, `normalize.ts`, contracts,
package files and branch setup are unchanged.

## Run it

```bash
# Fetch once, validate, and cache with provenance (default cache: .cache/osm)
node tools/osm/road-fidelity-capture-cli.mjs

# Reuse the cache; never touch the network
node tools/osm/road-fidelity-capture-cli.mjs --offline

# Treat a snapshot older than six hours as stale, then fetch
node tools/osm/road-fidelity-capture-cli.mjs --max-age-hours 6

# Import an existing response (for example the lead's recovered capture)
node tools/osm/road-fidelity-capture-cli.mjs \
  --import /path/to/controls.json \
  --cache .cache/osm

# Inspect the plan without network or writes
node tools/osm/road-fidelity-capture-cli.mjs --dry-run

# One summary line, or the full provenance record as JSON
node tools/osm/road-fidelity-capture-cli.mjs --quiet
node tools/osm/road-fidelity-capture-cli.mjs --json
```

Options:

| Flag                  | Default      | Meaning                                                      |
| --------------------- | ------------ | ------------------------------------------------------------ |
| `--cache <dir>`       | `.cache/osm` | Cache root; output is `<dir>/supplemental/controls.json`     |
| `--import <file>`     | —            | Validate and cache an existing Overpass JSON response        |
| `--refresh`           | off          | Fetch even when a valid cache exists; no stale fallback      |
| `--offline`           | off          | Never use the network; require a valid cached capture        |
| `--max-age-hours <n>` | no limit     | Mark a cache entry stale when the OSM base is older than n h |
| `--endpoint <id>`     | both         | Declared endpoint id to try; repeatable                      |
| `--dry-run`           | off          | Print endpoints, query and paths; no network, no writes      |
| `--json`              | off          | Print the provenance record instead of the report            |
| `--quiet`             | off          | Print one summary line                                       |

The CLI runs TypeScript through Node's type stripping, using the existing
`tools/osm/ts-loader.mjs` for extensionless imports. No build step is needed.

## One bounded query, declared endpoints

The capture is a single request with exactly two statements. It does not
recurse, split or fetch relation members:

```text
[out:json][timeout:300];
(
  node["highway"="traffic_signals"](38.68,-9.25,38.78,-9.12);
  relation["type"="restriction"](38.68,-9.25,38.78,-9.12);
);
out body;
```

`out body` is deliberate: signal nodes need coordinates and tags, restriction
relations need member ids and roles, and neither needs expanded geometry. The
bbox is taken from `GEOGRAPHIC_BOUNDS` in `src/contracts/coordinates`, so the
capture cannot drift from the game frame. Only these endpoints are declared:

| Id                   | URL                                                       | Note                                                                                                    |
| -------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `ovp-dresel-systems` | `https://ovp.dresel.systems/api/interpreter`              | Europe extract from Geofabrik, updated nightly; served the capture while the main cluster was full.     |
| `overpass-api-z`     | `https://z.overpass-api.de/api/interpreter`               | Overpass API companion host; served the 2026-12-22 Lisbon capture in under a second when not saturated. |
| `overpass-api-de`    | `https://overpass-api.de/api/interpreter`                 | Main Overpass API host; requires a descriptive `User-Agent`, may queue or return 502 at capacity.       |
| `maps-vk-com`        | `https://maps.vk.com/osm/tools/overpass/api/interpreter`  | Mirror alongside `maps-mail-ru`; intermittently returns nginx 504.                                      |
| `maps-mail-ru`       | `https://maps.mail.ru/osm/tools/overpass/api/interpreter` | Served the 2026-12-10 captures; intermittently returns nginx 504.                                       |

Measured on 2026-12-22 from the cloud build machine:

- `overpass-api.de` and `z.overpass-api.de` serve the full-bbox query with a
  `User-Agent` header; omitting it returns HTTP 406. Both carry the same OSM
  database, but the public cluster intermittently returns 502 or resets
  connections while at capacity.
- `ovp.dresel.systems` (Europe) served the full capture query and a 10 MB
  building query in a few seconds, with a nightly-updated 2026-12-21 snapshot.
- `maps.mail.ru` and `maps.vk.com` mostly answered HTTP 504; `maps.vk.com`
  occasionally served the query after several seconds.
- `overpass.private.coffee` and `overpass.kumi.systems` returned an Overpass
  XML error (`runtime error: open64: … osm3s_osm_base`): database unavailable.
- `overpass.osm.ch` answers but is a Switzerland-only extract (zero Lisbon
  elements).
- Declared endpoints are tried in order; a bad or failed response moves to the
  next endpoint, with one retry and linear backoff per endpoint.

The first valid response completes the capture. Each endpoint allows one
retry with a 5 s backoff. Requests run sequentially with a `[timeout:300]`
server limit and a 330 s client timeout. The `User-Agent` identifies the local
build and the OSM licence. Use `--offline` to reproduce a cached snapshot.

## Cache and provenance

```text
.cache/osm/supplemental/
  controls.json        # raw Overpass body, byte-for-byte, never rewritten
  controls.meta.json   # provenance and measured element counts
```

Both files are written atomically (temp file plus rename), data first and
metadata last. A crash or failed validation leaves the previous good pair in
place; the loader compares the SHA-256 and byte count and refuses a mismatch.
`assertGeneratedPathOutsideGit` rejects any target inside the repository that
is not under `.cache/`, regardless of `.gitignore`. Nothing generated is
committed.

The metadata record (`lisboa.road-fidelity-capture/1`) carries:

```jsonc
{
  "schema": "lisboa.road-fidelity-capture/1",
  "cacheKey": "controls",
  "queryVersion": 1,
  "capturedAt": "2026-12-10T21:05:46.375Z", // when this entry was written
  "origin": "network", // or "import"
  "endpoint": { "id": "maps-mail-ru", "url": "https://…", "note": "…" },
  "query": "[out:json][timeout:300];\n(…);\nout body;",
  "bbox": { "south": 38.68, "west": -9.25, "north": 38.78, "east": -9.12 },
  "response": {
    "bytes": 1077495,
    "sha256": "a533be9e…",
    "version": 0.6,
    "generator": "Overpass API 0.7.62.4 2390de5a",
    "osmTimestampBase": "2026-12-10T21:03:37Z",
    "copyright": "The data included in this document is from www.openstreetmap.org…",
  },
  "elements": { "total": 3668, "signals": 2052, "restrictions": 1616, "…": "…" },
  "gaps": ["…source-data and scope gaps…"],
  "attribution": "© OpenStreetMap contributors, ODbL 1.0 — …",
  "license": "ODbL-1.0",
}
```

The record's `sha256` is over the raw response bytes, so a parser run and a
capture run can be tied to the same source file without trusting a mutable
cache.

## Validation

A response is accepted only when all of these hold:

- the body is a JSON object with a numeric `version`, a non-empty `generator`
  and an `elements` array (HTML/XML error pages, `{"error": …}` bodies and
  Overpass `remark` errors are rejected);
- `osm3s.timestamp_osm_base` is present, matches ISO-8601 UTC (`…Z`) and is not
  more than five minutes in the future;
- every node has finite coordinates inside the declared bbox and is tagged
  `highway=traffic_signals`;
- every relation is tagged `type=restriction` and has a members array;
- no duplicate `type/id`, no `way` elements (which would mean the query drifted)
  and no silently empty result: at least one signal and one restriction are
  required by default;
- incomplete membership (missing `from`, `to` or `via`) is preserved and
  counted, not repaired.

The same validation runs on `--import` files and on every cache load, so an
edited, truncated or stale-query cache cannot pass as valid.

## Measured runs (2026-12-10, Node 24.22.1)

| Run                   | Endpoint       | OSM base               | Bytes     | SHA-256 (first 12) | Time    |
| --------------------- | -------------- | ---------------------- | --------- | ------------------ | ------- |
| Network capture       | `maps-mail-ru` | `2026-12-10T21:03:37Z` | 1,077,495 | `a533be9ee3c3`     | 15.07 s |
| Import lead's capture | file           | `2026-12-10T20:49:23Z` | 1,077,495 | `2e970d225daa`     | 0.13 s  |
| Offline reuse         | cache          | `2026-12-10T21:03:37Z` | 1,077,495 | `a533be9ee3c3`     | ~0 s    |

Both snapshots contain 3,668 elements: 2,052 signal nodes and 1,616
restriction relations. Element counts are identical; the checksums differ
because the OSM base timestamp (and any changed element) changed between the
two captures.

Restriction membership measured from the fresh capture:

| Measure                   | Count         |
| ------------------------- | ------------- |
| with `from` / `to` way    | 1,600 / 1,597 |
| without `from` / `to`     | 16 / 19       |
| via node / via way        | 1,579 / 31    |
| without any `via`         | 6             |
| `except` present          | 28            |
| `implicit=yes`            | 4             |
| `restriction:conditional` | 0             |
| unexpected member roles   | 0             |

The recovered parser accepted the fresh capture next to the roads cache
(108 response files, 4 skipped, 4.4 s) and produced a 2,506,248-byte sidecar
with 2,052 signals, 1,616 restrictions, 0 unresolved via nodes and 3 `to` ways
newer than the roads snapshot. That check read the primary cache and the
capture file read-only and wrote its sidecar outside Git.

## Source gaps this capture cannot close

- The roads cache layers remain way-only (`out body geom`); there are no signal
  nodes or relations in the cache itself.
- Referenced restriction ways are not fetched here. Resolution against the
  roads cache is measured by `road-fidelity.ts`; 3 `to` references were newer
  than the 2026-12-10T12:22Z roads snapshot.
- 16 relations lack a `from` way, 19 lack a `to` way and 6 lack either kind of
  `via`. This is source data quality and is preserved, never repaired.
- Signal nodes are not assigned to controlled edges, phases or controllers, and
  `except` / `restriction:conditional` vehicle legality is not evaluated.
- Road tag coverage remains a roads-cache property: `lanes` 7,142/52,540
  (13.6%), directional lanes 307 (0.6%), `turn:lanes` 860 (1.6%), `width`
  2,479 (4.7%). This tool adds no width or lane data.
- The capture is bounded to the contract bbox and does not recurse, so
  features outside it are not requested.

## Use it with the recovered parser

```bash
# Capture (or reuse) first, then parse the cache with the roads layers
node tools/osm/road-fidelity-capture-cli.mjs --cache .cache/osm
node tools/osm/road-fidelity-cli.mjs \
  --osm-cache .cache/osm \
  --input .cache/osm/supplemental \
  --out .cache/world/road-fidelity.json
```

`road-fidelity-cli.ts` scans `--input` directories for `*.json`, skips
`*.meta.json` and ignores files without an `elements` array, so the supplemental
directory is read as one more response file. The sidecar then joins
`signals[].id` and `wayTags[].id` to the road graph in the usual way.

## Licence

The captured OSM ids, tags and coordinates are © OpenStreetMap contributors,
available under the Open Database Licence (ODbL) 1.0. The metadata keeps that
attribution and the ODbL licence string. Derived databases remain ODbL. The
raw response and its provenance stay in `.cache/` and are not committed.
