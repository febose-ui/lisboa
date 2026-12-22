# W10 traffic AI

Deterministic background traffic on the shared contract road graph. Round 1 covers lane and
one-way traversal, safe following, class speeds, traffic lights, roundabout yielding, a
time-of-day density curve and bounded spawn/despawn around a focus point. The runtime is driven
entirely by injected `RoadGraph`, `VehicleSystem` and `GameClock` instances from
`src/contracts`; it never reads files, fetches world data or imports another worker's internals.

## Integration

```ts
import { createTrafficSystem } from "./ai/traffic";

const traffic = createTrafficSystem({
  graph, // RoadGraph from the streaming/road layer
  vehicles, // VehicleSystem (traffic is the factory/registry user)
  clock, // shared GameClock; the caller ticks it
  seed: 90210,
});

// In the frame loop, after the clock tick:
const report = traffic.update(dt, player.state.position);

// On teardown:
traffic.dispose();
```

- `TrafficSystem.update(deltaSeconds, focus)` advances right-of-way, planning and control, then
  calls `Vehicle.step` on **every vehicle the system owns**. Do not step those vehicles again in
  the game loop. A vehicle whose `driverId` is set is left untouched, so a player can take one
  over.
- `TrafficSystem.spawn({ edgeId, direction, lane, distanceM, type })` places a specific vehicle
  (tests, staged missions). Explicit spawns are kept while they remain near the focus and are
  released by `remove(id)` or `dispose()`.
- `TrafficSystem.state` is a sorted snapshot for HUD/debug use. `update` returns counts and the
  current demand for the frame.
- `setDensityMultiplier` applies a manual multiplier on top of the civil-time curve. The time
  curve itself comes from `clock.state.timeOfDay`; signal phases come from
  `clock.state.elapsedSeconds`.

The graph is streamed by the lead integration: construct the traffic system with the graph that
is already loaded, not with a whole-world fixture. Spawn candidates are discovered by a bounded
breadth-first walk around `graph.nearestNode(focus)`, so no full-edge scan happens per frame. The
constructor indexes junctions and lights once (`buildSignalPlan`).

## Model

- **Lanes.** Marked lanes are split by direction (`forward` = from→to). Two-way lanes sit to the
  right of travel; one-way lanes centre on the centreline. Lane offset width defaults to 3.1 m
  because the contract carries no width.
- **Movement.** The car tracks a look-ahead point on its lane with contract steering (+1 turns
  right) and speed control from the contract inputs. Progress is recovered by projecting the
  vehicle state back onto the lane, so a replaced vehicle physics implementation only changes
  handling, not routing.
- **Speeds.** Serialized limit, then class ceiling, then vehicle profile: hatchback 1.0, taxi
  0.96, van 0.85, motorbike 1.12, bus 0.7, police 1.08. Rain and fog reduce free-flow speed.
  Cars slow to 6 m/s within 14 m of a junction (except on roundabout rings).
- **Following.** Per lane and direction, the nearest leader gives a bumper gap. The follower
  caps speed at `sqrt(2 * decel * freeGap)` and matches a close leader's speed. There is no
  lane changing or cross-edge leader tracking yet.
- **Signals.** Lights are grouped per junction and phase-ordered by id. Each phase is 9 s green,
  3 s amber and 1 s all-red (configurable). A junction that lists several lights alternates
  them; a junction with a single light keeps the approach green most of the cycle because the
  metadata cannot express more phases. Cars stop 1.5 m before the exit node on red, and on amber
  when they are still more than 6 m away.
- **Roundabouts.** A node is a roundabout when a junction of kind `roundabout` contains it. Ring
  edges are edges whose two endpoints are roundabout nodes. Cars entering from an arm yield to a
  circulating car that is within 18 m of the entry node or has just passed it. Ring cars never
  yield to arm traffic. On the ring, a car exits at a ring node with 50 % probability per node;
  the current fixture arms are one-way to keep the yield test deterministic.
- **Live signals.** `signalAt(edge, direction)` supplies lights from outside the graph, read every
  update. Cars look 45 m along their planned route, so a stop line several short edges away counts.
  Amber means stop unless that would need more than 4 m/s² of braking.
- **People.** Obstacles marked `person` stop a car only when they are on its route, not beside it.
  Someone just outside the lane edge (within about 0.35 m of the kerb-side lane boundary) counts as
  stepping in: the car slows to 3.5 m/s for them rather than stopping. After 6 s behind someone who
  stays put it creeps on at 2.4 m/s.
- **Transit.** Obstacles marked `transit` (the 28E trams and Glória funicular cars, published by
  `src/transit/lisbon` as discs along each vehicle) stop cars on the same route up to 42 m ahead
  with room for the wider body. After 12 s behind a transit vehicle that stays put, the car creeps
  on at 2.4 m/s so a stopped tram or Glória car cannot deadlock the street.
- **Unsignalised intersections.** The first car within 16 m claims the junction; a car that just
  cleared it blocks for 3 m. This is deliberately conservative and only covers junction nodes
  present in the graph metadata.
- **Density.** A piecewise-linear civil-time curve peaks at 18:00 (1.0) and 07:30–09:30 (~0.9),
  dips at midday (~0.6) and falls overnight (~0.12). Target count is
  `round(density * maxVehicles)`; default `maxVehicles` is 48.
- **Bounded spawn/despawn.** Spawns sit 50–180 m from the focus, despawn beyond 280 m. At most 6
  spawns and 8 removals happen per update. Cars stuck below 0.15 m/s for 24 s while trying to
  move are recycled. Explicit spawns are not recycled by the density target.
- **Determinism.** All route, lane and spawn draws use a seeded mulberry32 PRNG
  (`createSeededRandom`); iteration is by sorted id. Traversal over vehicle lists is sorted, and
  clock time is read, never accumulated internally.

## Taking cars and pursuit

`TrafficSystem.release(id)` hands a car to the caller: traffic stops steering it and forgets it, and
the vehicle itself lives on.

`createPursuit({ graph, vehicles, visible, clearLine })` runs patrol cars. Each `update(delta, target,
units, obstacles)` keeps up to `units` of them on the road, started out of sight 70–190 m away. They
follow a distance field that spreads from the target along the streets and is rebuilt every 0.8 s,
steer round obstacles, and back out when stuck. `state.sighted` says whether one can see the target;
`state.arrest` reaches 1 after 2.6 seconds beside a stopped target. With `units` at 0 they drive off
and disappear once unseen.

## Tests and verification

`npm test` covers:

- graph traversal on a one-way pair and a legal-direction invariant on every snapshot;
- lane offset/projection/heading geometry;
- safe following behind a slower bus over 15 s;
- a red-light stop and go on the next green, driven by `clock.elapsedSeconds`;
- roundabout yielding while a car circulates, then release;
- density at 03:00 vs 08:00 vs 18:00, and active-count bounds;
- despawn on a focus jump, respawn near the focus, `dispose()` ownership;
- identical snapshots for identical seeds and different snapshots across seeds.

Fixtures live in `fixtures.ts`: a 5×5 grid (one-way pair, 4-lane avenues, signalised centre),
a signalised cross, a one-way roundabout and a 400 m straight. They are original test geometry,
not the streamed OSM graph. `createFixtureRoadGraph` is a minimal read-only `RoadGraph` adapter for
tests and the demo, not a runtime replacement.

### Measured cost

Benchmark on this checkout (Node 24.22, Vitest 5.1, Apple silicon), 300 updates after a 2 s
warm-up, 5×5 grid, focus at the centre, includes the fixture vehicle kinematics. Three isolated
runs gave:

| Density      | Active vehicles | CPU per update |
| ------------ | --------------- | -------------- |
| 48 (default) | 48              | 0.24–0.40 ms   |
| 120 (stress) | 120             | 0.95–1.71 ms   |

Rendering, Rapier vehicle steps and chunk streaming are excluded. The benchmark is
`src/ai/traffic/perf.test.ts`; it asserts generous ceilings so it stays useful on slower CI.

## Demo

`demo/traffic.html` (dev server only) draws the fixture top-down, with the clock and density
sliders, lane overlay, signal state, yielding highlights and live update cost. It imports only
`src/ai/traffic` and `src/contracts`; it loads no OSM extract or external art.

## Known limitations

- No lane changes, overtaking, turning indicators or junction turn lanes.
- Signal phases are limited by metadata; one-light junctions cannot alternate approaches.
- Roundabout handling assumes ring edges connect adjacent roundabout nodes and uses a per-node
  exit draw, not a destination-based route.
- No cross-edge following: a queue that spills through a node is handled only by the
  intersection claim, not by a global reservation.
- No trams or cyclists. Patrol cars never overtake on the pavement, and officers do not get out.
- Vehicle acceleration/braking are normalized inputs; exact stopping distance depends on the
  injected `VehicleSystem`. The controller assumes the contract steering sign and a car-like
  heading.
