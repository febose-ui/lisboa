# Road-fidelity OSM sidecar (`tools/osm/road-fidelity*`)

Extraction of the road detail that `NormalizedWorldData` cannot carry: mapped
traffic-signal node ids and coordinates, typed directional lane/width tags,
turn-restriction relation summaries, roundabout summaries and measured source
gaps. It reads cached Overpass responses offline and never writes to the cache.

## Run it

Use the [capture tool](road-fidelity-capture.md) to acquire or import the
signal and turn-restriction response and verify its raw checksum. Pass
`.cache/osm/supplemental/controls.json` as `--input` for the real preview.

```bash
# Against the primary checkout cache (read-only)
node tools/osm/road-fidelity-cli.mjs \
  --osm-cache .cache/osm \
  --out .cache/world/road-fidelity.json

# Add one targeted probe response without touching the cache
node tools/osm/road-fidelity-cli.mjs \
  --osm-cache .cache/osm \
  --input /path/to/signals-restrictions.json \
  --out .cache/world/road-fidelity.json
```

The CLI accepts any number of `--input` files or directories. Directories are
scanned for `*.json` response files; `.meta.json`, recursive split-bbox lists
and HTML error pages are skipped. Only files with an `elements` array are read.
The sidecar is written compact; `--generated-at` makes the run reproducible.

Measured on 2026-12-10 (Node 24.22.1, this workstation):

| Run                    | Inputs                                      | Time   | Sidecar bytes |
| ---------------------- | ------------------------------------------- | ------ | ------------- |
| Cache only             | 107 response files, 164,782 unique elements | 1.92 s | 1,390,249     |
| Cache + targeted probe | 108 response files, 168,450 unique elements | 1.90 s | 2,506,099     |

## Sidecar shape

`schema` is `lisboa.road-fidelity/1`. This is a worker-local data structure, not
a `src/contracts` type; the lead decides whether to promote it.

```jsonc
{
  "schema": "lisboa.road-fidelity/1",
  "osm": {
    "generatedAt": "ISO-8601",
    "timestampBase": "2026-12-10T17:44:19Z", // OSM base of the newest input
    "layerKeys": ["roads-38_68...", "..."],
    "elementCount": 168450,
    "duplicateElements": 7480, // identical type/id seen in more than one layer
    "wayCount": 137444,
    "nodeCount": 28222,
    "relationCount": 2784,
  },
  "signals": [
    {
      "id": "node/27092133", // OSM id, never renumbered
      "latitude": 38.7784958, // exact WGS84 from OSM
      "longitude": -9.1642649,
      "position": { "x": -2400.834, "z": -7869.231 }, // EPSG:32629 local metres, mm
      "tags": { "highway": "traffic_signals", "crossing": "traffic_signals" },
    },
  ],
  "wayTags": [
    {
      "id": "way/4278608",
      "highway": "residential",
      "roadClass": "residential", // omitted when the value has no contract class
      "lanesTag": "2", // raw tag is always kept when present
      "lanes": 2, // present only when the raw tag is an integer 0-12
      "lanesForwardTag": "1",
      "lanesForward": 1,
      "lanesBackwardTag": "1",
      "lanesBackward": 1,
      "turnLanesTag": "left|through|right", // pipe scheme kept verbatim
      "widthTag": "7,5 m",
      "widthMetres": 7.5, // present only for plain metric values
      "onewayTag": "yes", // raw; no direction is inferred
      "junctionTag": "roundabout",
      "issues": ["width: not a metric value: 'narrow'"], // only on bad tags
    },
  ],
  "turnRestrictions": [
    {
      "id": "relation/1925067",
      "restriction": "no_right_turn",
      "restrictionKey": "restriction",
      "restrictionKind": "no", // no | only | unknown
      "fromWayIds": ["way/232833881"],
      "toWayIds": ["way/684028125"],
      "viaNodes": [
        {
          "id": "node/207720317",
          "latitude": 38.7242293,
          "longitude": -9.160353,
          "position": { "x": -2071.591, "z": -1846.869 },
        },
      ],
      "viaWayIds": [],
      "except": ["bicycle", "psv"], // `except` split on ;
      "conditional": "...", // raw restriction:conditional, when present
      "implicit": true, // only when implicit=yes
      "resolved": { "fromWays": true, "toWays": true, "viaNodes": true, "viaWays": true },
      "issues": [],
    },
  ],
  "roundabouts": [
    {
      "id": "way/19726114",
      "highway": "primary",
      "roadClass": "primary",
      "junction": "circular", // roundabout | circular
      "name": "Rotunda de Entrecampos",
      "onewayTag": "yes",
      "layerTag": "0",
      "nodeIds": ["node/207611518", "..."],
      "nodeCount": 14,
      "lengthMetres": 57.596, // planar length of the supplied way geometry
    },
  ],
  "gaps": {
    "coverage": {
      "highwayWays": 52540,
      "normalizedRoadWays": 52395,
      "waysWithLanesTag": 7142,
      "waysWithDirectionalLanesTag": 307,
      "waysWithTurnLanesTag": 860,
      "waysWithWidthTag": 2479,
      "roundaboutWays": 1062,
      "trafficSignalNodes": 2052,
      "turnRestrictionRelations": 1616,
    },
    "laneCoverageByClass": [
      {
        "roadClass": "motorway",
        "ways": 198,
        "withLanesTag": 198,
        "withDirectionalLanesTag": 0,
        "withWidthTag": 0,
      },
    ],
    "unparsedTags": { "lanes": 0, "width": 6 },
    "unresolvedRestrictions": { "fromWays": 0, "toWays": 3, "viaNodes": 0, "viaWays": 0 },
    "incompleteRestrictions": { "withoutFrom": 16, "withoutTo": 19, "withoutVia": 0 },
    "signalsWithoutCoordinates": 0,
    "sourceLayers": { "roads": true, "trafficSignals": true, "turnRestrictions": true },
    "requiredSourceAdditions": [
      {
        "layer": "road-signals",
        "query": "[out:json][timeout:300];\nnode[\"highway\"=\"traffic_signals\"](38.68,-9.25,38.78,-9.12);\nout body;",
        "reason": "The cached roads layers are way-only (`out body geom`); no tagged nodes or restriction relations exist.",
      },
    ],
    "unknowns": ["..."],
  },
}
```

`wayTags` contains only highway ways carrying at least one of `lanes`,
`lanes:forward`, `lanes:backward`, `turn:lanes*` or `width`. `signals` contains
only nodes tagged `highway=traffic_signals` with finite coordinates.
`turnRestrictions` contains only relations tagged `type=restriction`.
`roundabouts` contains only highway ways tagged
`junction=roundabout|circular`.

## Current source gaps (measured)

Cache snapshot 2026-12-10T12:22Z, 19 roads layers, 52,540 highway ways:

| Detail                  | Mapped in cache | Share | Note                                                             |
| ----------------------- | --------------- | ----- | ---------------------------------------------------------------- |
| `lanes`                 | 7,142           | 13.6% | Motorway 198/198, trunk 1,059/1,149, primary 1,403/1,523         |
| `lanes:forward`/`:back` | 307             | 0.6%  | Only 34 residential ways                                         |
| `turn:lanes*`           | 860             | 1.6%  | 699 `turn:lanes`                                                 |
| `width`                 | 2,479           | 4.7%  | 2,287 are paths; motorway/trunk/primary/secondary width = 0      |
| Roundabouts             | 1,062           | —     | 1,009 `roundabout`, 53 `circular`, all with geometry             |
| Traffic-signal nodes    | 0               | 0%    | Roads layer is way-only; a targeted bbox probe found 2,052 nodes |
| Turn restrictions       | 0               | 0%    | No relations in roads layers; a targeted bbox probe found 1,616  |

A single targeted probe
(`node["highway"="traffic_signals"]` + `relation["type"="restriction"]` over the
contract bbox, `out body`) returned HTTP 200, 1,077,495 bytes in 11.3 s from
`maps.mail.ru`, OSM base 2026-12-10T17:44:19Z, 3,668 elements. Combined with the
cache it resolves 1,579/1,579 via-node coordinates and 31 via-way restrictions;
3 `to` ways are newer than the cache snapshot. 16 relations lack a `from` way,
19 lack a `to` way and 13 contain only a `via` node — source data quality, not
parser loss. Six `width` values are `0` or `narrow` and stay unparsed.

## Integration notes

- The capture tool supplies both control layers in one response. The map
  packer reads this sidecar alongside the normalized world and road graph.
- Join `wayTags[].id` to `GeoRoad.id` and `nodeIds` to `node/<osm id>`. The
  `position` values use the contract local frame and match road point rounding.
- `signals[].id` is the OSM node id; the sidecar deliberately does not guess
  which edges a signal controls. That stays with the W04 road graph.
- `turnRestrictions` only records relation membership and resolution. It does
  not assert that a turn is legal in the signal-phase or lane sense.
- `roundabouts[].nodeIds` allows entry/exit matching without re-parsing XML.
- Never replace a missing tag with a default inside this sidecar. The current
  normalized `lanes` defaults remain the lead's decision; `lanesTag` being
  absent means unknown, not zero.

## Licence

The OSM ids and tags are © OpenStreetMap contributors, ODbL 1.0. The sidecar is
a derived database and keeps that attribution. No downloaded source is
committed; `.cache/` remains excluded from Git.
