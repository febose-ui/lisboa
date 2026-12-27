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
batch.update(camera.position, 1 / 60, camera); // near and distant instanced layers
```

- `createLocalNavGraph(data)` validates ids, finite positions and link endpoints,
  caps node/link counts, then indexes nearest-node, Dijkstra shortest path and a
  deterministic length-weighted random walk. It accepts only `NavData`; a
  `WorldChunk.navData` can be passed directly.
- `createPedestrianSystem` implements the contract `PedestrianSystem` and adds
  `update`, `reactTo`, `setHazards`, `setRiding`, `spawnCrowd`, `metrics` and
  `clear`. `spawn`/`spawnCrowd` throw at `maxPedestrians`, so a bad caller cannot
  grow an unbounded crowd at boot.
- Agents stroll several links at a time before a pause, follow local shortest
  paths to a destination, react away from a startle point or a hazard and hold the
  `ride` activity while a transit vehicle carries them.
- `keepRightM`, `personalSpaceM` and `paceVariation` let people pass each other.
  They step aside from the path rather than leave it, and only onto ground that
  `clear` allows. `setStrangers` adds people from outside the crowd, such as the
  player, who get more room because they do not step aside in return.
- `setObstacles` takes car footprints to walk round. One with `ahead` is a rail
  car: people clear that much track before it arrives.
- `setExits` joins neighbouring graphs. A walker who reaches an exit moves to the
  other crowd with `receive` and keeps walking; a full neighbour turns them back.
- `createPedestrianBatch` draws the crowd in one or two instanced calls: figures of
  about 4,900 triangles near the camera and 900 beyond `detailDistance` (28 m). Both
  come from `tools/blender/crowd.py` and share one pose shader. It also handles
  instance colours, distance culling and a capacity cap. Riding pedestrians are
  excluded from the batch. Without a camera everyone uses the near figure.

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
the camera presets are wired to the public API. With the old box figures, headless software Chromium rendered
the scene at roughly 70–95 ms/frame with 3–22 draw calls and ~4k triangles; that is
a smoke metric, not a hardware performance claim.

## Historical four-box fixture cost

Probed on this checkout (Node 24, `performance.now`, 120 agents, plaza fixture):
`system.update` averages **0.048 ms/step** across 600 fixed steps; the instanced
batch averages **0.065 ms/update** for 120 instances, 1 draw call and 5,760
triangles (48 per person). Four transit followers add **0.0012 ms/step** for 4,000
steps. Timing excludes rendering.

## Checks

```sh
npx vitest run src/ai/peds
npx tsc --noEmit
npm run lint
```

Local path finding only runs when a destination or reaction changes; bounded
graphs keep that work small. The demo and tests cover a single plaza chunk.
