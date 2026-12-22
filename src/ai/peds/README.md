# W11 · Pedestrians

Bounded local crowds over the contract `NavData` shape. This worker never builds a
city graph: the lead injects one streamed chunk's `navData` (or a pre-built
`LocalNavGraph`) and the system stays inside that node/link set.

## API

```ts
import { createPedestrianBatch, createPedestrianSystem } from "./src/ai/peds";

const system = createPedestrianSystem({
  navData: chunk.navData,
  maxPedestrians: 128,
  seed: 0x11_2026,
});
system.spawnCrowd(90);
system.setHazards([playerPosition, tramPosition]);
system.update(1 / 60);

const batch = createPedestrianBatch(system, { capacity: 128, cullDistance: 140 });
scene.add(batch.object3D);
batch.update(camera.position, 1 / 60); // one InstancedMesh, one draw call
```

- `createLocalNavGraph(data)` validates ids, finite positions and link endpoints,
  caps node/link counts, then indexes nearest-node, Dijkstra shortest path and a
  deterministic length-weighted random walk. It accepts only `NavData`; a
  `WorldChunk.navData` can be passed directly.
- `createPedestrianSystem` implements the contract `PedestrianSystem` and adds
  `update`, `reactTo`, `setHazards`, `setRiding`, `spawnCrowd`, `metrics` and
  `clear`. `spawn`/`spawnCrowd` throw at `maxPedestrians`, so a bad caller cannot
  grow an unbounded crowd at boot.
- Agents follow local shortest paths, idle/wander deterministically, react away
  from a startle point or a hazard and freeze in the `ride` activity while a
  transit follower holds them.
- `createPedestrianBatch` keeps one `InstancedMesh` with articulated limbs, per-agent
  stride and coat colours, distance culling and
  a capacity cap. Riding pedestrians are excluded from the batch.

Contract types (`NavData`, `Pedestrian`, `PedestrianSpawn`, `PedestrianState`,
`PedestrianSystem`, `Vec2`, `Vec3`, `WorldChunk`) come from `src/contracts` only.

## Fixtures

`createPlazaFixture()` builds a deterministic open plaza rim: a 12 × 10 jittered
grid with the middle block omitted, four-neighbour links and stable spawn ids.
`createPedestrianChunkFixture()` wraps the same nav data in a contract
`WorldChunk` for integration tests. Both are original CC0 data, not OSM or Lisbon
coordinates.

## Demo

```sh
npm run dev
# http://localhost:5173/demo/transit.html
```

The pedestrian panel shares the demo with W11 transit: 84 agents, live reaction
count, rider count and batch metrics. "Startle crowd", "Recover tram", "Pause" and
the camera presets are wired to the public API. The batch reports its actual triangle and instance counts
through `metrics()`. Supply the elapsed seconds to `update` for frame-rate-independent strides.

## Checks

```sh
npx vitest run src/ai/peds
npx tsc --noEmit
npm run lint
```

Local path finding only runs when a destination or reaction changes; bounded
graphs keep that work small. The demo and tests cover a single plaza chunk.

## Walking

`walkers.ts` keeps what the renderer remembers about each person: eased speed and heading, stride phase, ground height and slope, and a sidestep around others. `figures.ts` asks `src/animation/gait.ts` for the pose and uploads joint angles per instance. Joint names and pivots must match `tools/blender/people.py` and `src/player/model.ts`. `poseFiguresIn` adds the same pose to materials that redraw the scene.
