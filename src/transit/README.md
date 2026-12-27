# W11 · Transit

Recoverable tram and funicular route following with a real boarding state. The
module consumes contract shapes only (`GeoLine`, `Vec2`, `Vec3`) and stays out of
the city road graph. Real alignments are lead-owned integration input.

## API

```ts
import { createTransitFollower, routeFromGeoLine } from "./src/transit";

// Lead projects an OSM relation or a serialized route into the contract frame.
const route = routeFromGeoLine(geoLine, {
  id: "imported:28e",
  name: "Tram 28E",
  mode: "tram",
  stops: [
    { id: "martim-moniz", name: "Martim Moniz", distanceM: 40 },
    { id: "graça", name: "Graça", distanceM: 620 },
  ],
  provenance: "imported",
  source: verifiedSourceRecord,
  elevation: (x, z) => terrain.getHeightAt(x, z) ?? 0,
  loopMode: "loop",
});

const tram = createTransitFollower({ route });
tram.board("ped-017"); // only while doors are open at a stop
tram.step(1 / 60);
tram.depart(); // close doors early
tram.recover(offRoutePoint); // snap to the nearest centreline point
const saved = tram.snapshot();
tram.restore(saved);
```

- `createTransitPath(points)` converts a polyline into an arc-length path with
  interpolated elevation, tangent/normal and a nearest-centreline query used by
  recovery. `pointsFromGeoLine(line, { elevation })` is the contract bridge; XZ
  comes from `GeoLine`, Y from the injected terrain/deck sampler.
- `createTransitRoute` validates stops, loop/shuttle mode and provenance. A loop
  stop must sit strictly inside the seam; imported routes need a non-fixture source
  record.
- `createTransitFollower` owns path progress, direction, stop cursor, doors,
  passengers and a boarding timer. Status is `moving` or `boarding`; `recovering`
  is transient. `recover()` handles a teleport, a non-finite distance or a bad
  snapshot. `restore()` rejects malformed snapshots without corrupting the current
  run.
- Loop routes wrap the odometer and keep boarding through repeated laps. Shuttle
  routes reverse at both terminals and count trips. `requestStop` works with
  `stopMode: "request"`; the default stops at every stop.

The rider hand-off is explicit: the caller keeps the contract `PedestrianSystem`
and either boards `Pedestrian.state.id` into the follower and calls
`setRiding(id, true)`, or alights and calls `setRiding(id, false, stopPosition)`.
The demo does exactly that.

## Route provenance and attribution

**No verified real alignment is included in this checkout.** The only geometry
shipped here is synthetic CC0 fixture data. This is deliberate: the lead owns the
real 28E, Glória, Bica and Lavra extraction and must verify relation ids, termini
and elevation before the credits and M3 check are signed off.

| Line     | Fixture in repo                                  | Real alignment | Candidate source and licence                                                                  |
| -------- | ------------------------------------------------ | -------------- | --------------------------------------------------------------------------------------------- |
| Tram 28E | `createTram28Fixture()` · synthetic loop         | Not loaded     | OpenStreetMap route relation, ODbL-1.0, `© OpenStreetMap contributors`; Carris line reference |
| Glória   | `createFunicularFixtures()[0]` · synthetic slope | Not loaded     | OpenStreetMap way, ODbL-1.0; Carris operator reference                                        |
| Bica     | `createFunicularFixtures()[1]` · synthetic slope | Not loaded     | OpenStreetMap way, ODbL-1.0; Carris operator reference                                        |
| Lavra    | `createFunicularFixtures()[2]` · synthetic slope | Not loaded     | OpenStreetMap way, ODbL-1.0; Carris operator reference                                        |

`ROUTE_SOURCES` in `sources.ts` carries those candidate records with
`verification: "candidate"` and `alignmentIncluded: false`. `sourceByKey` and
`describeSource` make the distinction visible in logs and the demo. `FIXTURE_SOURCE`
is the only `verification: "fixture"` record and is CC0. When the lead supplies an
imported `GeoLine`, pass a source record whose `verification` is not `fixture`;
`createTransitRoute` rejects the mismatch.

Attribution expected in the final game credits: **© OpenStreetMap contributors,
ODbL 1.0** for any adopted route geometry, plus the Carris reference for line
identity. Do not present a fixture route as the real 28E or a real funicular.

## Lisbon lines

The real-city game builds its transit from `src/transit/lisbon/lines.json`,
generated from cached OpenStreetMap data by `tools/osm/build-lisbon-lines.mjs`:

- Tram 28E: the two mapped 28E route relations (6552489 Martim Moniz →
  Prazeres, 6552490 Prazeres → Martim Moniz), joined into one loop with all 69
  mapped stops in running order at their mapped platform positions.
- Elevador da Glória: way/1378927509, two cars on the Restauradores ↔ São Pedro
  de Alcântara shuttle.
- Elevador do Lavra: way/1378960265 from the mapped halt at Largo da Anunciada
  up to Rua Câmara Pestana (52E), 176.4 m, two cars with their own
  sculpt (`src/assets/models/lavra.glb`, rebuilt by `tools/blender/glb/build.py`).
- Tagus ferries: Cais do Sodré ↔ Cacilhas, Terreiro do Paço ↔ Barreiro (the
  crossing ends in open water inside the world) and Belém ↔ Trafaria (likewise).

Each line's cars keep their own mapped track or lane when they turn back at a
terminus, and riders board or leave only while the doors are open at a stop.
The Bica is separate: `src/stubs/lisbon-bica.ts` runs one car on `bica.json` from
the city pack.

Trams stop short of the whole body of whatever stands on the rails
(`street-bodies.ts`). They always wait for the player, and nudge past AI traffic,
abandoned cars and people after a while. `alight(clear)` looks for standing room
outside every wall: kerb side first, then the other side, then the ends of the car.
`city-stops.test.ts` checks every landing against the city pack and skips without it.

`sculpted.ts` fetches a Blender model the first time one of its vehicles comes
near and shares one bake between all its cars. The procedural models stay as the
stand-in until then, and as the fallback when a file cannot be loaded.

Heights come from `createStreetGround` (`src/game/street-ground.ts`), not from
the bare terrain: graded streets can stand 2 m above it. After changing the route,
run `tools/osm/build-lisbon-lines.mjs` and then `tools/osm/build-tram-blocks.mjs`.

## Fixtures

`src/transit/fixtures.ts` is original CC0 synthetic data:

- `createTram28Fixture()`: a 16-segment loop with six synthetic stops, 42-rider
  capacity, loop mode and 7 m/s cruise. Its name says "profile fixture".
- `createFunicularFixtures()`: three steep two-stop shuttles standing in for the
  Glória, Bica and Lavra grades. They are not the real slopes or lengths.
- `createTransitFixtureSet()`: all four routes with `attribution: "original-cc0"`.

## Demo

```sh
npm run dev
# http://localhost:5173/demo/transit.html
```

The demo renders the plaza crowd (`src/ai/peds`), the synthetic tram loop and all
three shuttles. Camera presets: Plaza, Tram, Funiculars, All. "Recover tram" snaps
a deliberately offset tram back to the alignment; "Startle crowd" reacts the local
pedestrians. The panel reports population, reactions, riders, batch calls,
triangles, frame/simulation milliseconds and each follower's stop state. All meshes
are generated from primitives.

## Measured fixture cost

On this checkout: route construction from the synthetic fixtures is sub-millisecond;
four followers stepped for 4,000 frames average **0.0012 ms/step** total (path,
stops and recovery checks included). Rendering is the demo's cost: 3–22 draw calls
and ~4k triangles in headless software Chromium at roughly 70–95 ms/frame. That is
a smoke measurement only, not a 2020-laptop GPU claim.

## Checks

```sh
npx vitest run src/transit
npx tsc --noEmit
npm run lint
```

## Limitations

- Real OSM relations, Carris timetables, station platforms and rail grade are not
  verified or loaded here.
- Path length is horizontal XZ arc length; the funicular elevation is sampled and
  rendered but does not lengthen the odometer.
- The follower is kinematic: it does not own collision, traffic signals or a
  physical cab. The lead wires it to the W09 vehicle/physics layer.
- Boarding is immediate per actor id; queueing, fares and door animation are
  gameplay/UI concerns.
