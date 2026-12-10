# W09 · Vehicles

Rapier 0.21 raycast vehicles for LISBOA. Round 1 ships one stable original
hatchback with four-wheel suspension, front-wheel drive, speed-sensitive
steering, service brake, reverse, handbrake, driver enter/exit, integrity and
state reporting. The taxi, van, motorbike, bus and police types already have
rig/spec entries; their final art and motorbike stability are later work.

Everything here consumes `src/contracts` only. No worker internals are imported.

## Physics runtime boundary (important for integration)

`src/vehicles` **does not import a Rapier package at runtime**. The engine stays
owned by the lead:

```ts
import RAPIER from "@dimforge/rapier3d"; // or "@dimforge/rapier3d-compat"
import { createVehicleSystem, createVehicleVisual, syncVehicleVisual } from "./src/vehicles";

await RAPIER.init(); // exactly once, in the lead's entry point
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

const vehicles = createVehicleSystem({ world, physics: RAPIER, events });
const car = vehicles.spawn({
  id: "player-car",
  type: "hatchback",
  position: { x: 120, y: 0, z: 111 },
  heading: -Math.PI / 2,
});

const visual = createVehicleVisual("hatchback");
scene.add(visual.group);

// Fixed tick, after the lead has consumed input:
car.setInputs({ throttle: 1, steering: 0, brake: 0, handbrake: false, horn: false });
car.step(dt); // or vehicles.step(dt) once for every vehicle
world.timestep = dt; // keep the world and controller on the same dt
world.step(); // the lead-owned world integrates the chassis
syncVehicleVisual(visual, car.pose); // after world.step
```

`physics` is a structural namespace type (`VehiclePhysicsRuntime`) covering only
`RigidBodyDesc.dynamic/fixed`, `ColliderDesc.cuboid`, `Ray` and `World`. `world`
is a structural `VehicleWorldLike`. This was type-checked against
`@dimforge/rapier3d@0.21.0` as well as `@dimforge/rapier3d-compat@0.21.0`, so the
lead can pass either engine without a cast and without loading a second engine.
The local fixtures/tests use `rapier3d-compat`; the library never does.

**Shared package request:** keep `@dimforge/rapier3d-compat@0.21.0` available for
the W09 tests and the optional demo (a devDependency is enough). They are not
imported by `src/main.ts`, so this does not create a second engine in the game.
If the integrated install removes compat entirely, the only W09 changes needed
are the two test/demo import lines (`test-support.ts` and `demo/main.ts`) plus
the demo's separate-WASM `RAPIER.init(...)` call; no library file changes.

**No shared package change is required for the game path.** Keep exactly one
Rapier runtime in the entry point. Do not call `RAPIER.init()` from vehicle code.

### Requested lead-owned entry-point change

The Phase 0 entry point imports `createVehicleSystem` from `./stubs/actors` and
drives the stub box car. Replace that import with `./vehicles`, keep the same
spawn fields, and render our group (or keep the stub group only as a placeholder):

```diff
-import { createPlayer, createVehicleSystem } from "./stubs/actors";
+import { createPlayer } from "./stubs/actors";
+import { createVehicleSystem, createVehicleVisual, syncVehicleVisual } from "./vehicles";

-const vehicle = createVehicleSystem(events).spawn({ ... });
+const vehicles = createVehicleSystem({ world: physics, physics: RAPIER, events });
+const vehicle = vehicles.spawn({ ... });
+const carVisual = createVehicleVisual("hatchback");
+scene.add(carVisual.group);

-      vehicle.step(step);
+      vehicle.step(step);
       player.step(step);
       ...
       physics.step();
+      syncVehicleVisual(carVisual, vehicle.pose);
```

The stub's `car` group is replaced by `carVisual.group`; the stub scene does not
need to change. Note that `vehicle.state.position` is the ground reference (the
same y=0 spawn convention as the stub). `vehicle.pose.position` is the chassis
centre used by the visual and camera. `vehicle.pose.rotation` is the full
quaternion, so a renderer should use it instead of yaw only.

### Step-order contract

- `vehicle.step(dt)` updates wheel forces and calls
  `DynamicRayCastVehicleController.updateVehicle(dt)`; it does **not** step the
  world.
- Call exactly one of `vehicle.step(dt)` or `system.step(dt)` per tick. Calling
  both double-updates that vehicle.
- Set `world.timestep = dt` and call `world.step()` after the controller update.
- Read `state`/`pose` after `world.step()` for the current frame.
- Exit/teleport use a downward raycast from the side of the car.

## Contract API

`createVehicleSystem({ world, physics, events?, ... })` returns a
`VehicleSystemHandle` that satisfies the contract `VehicleSystem` and adds:

- `size`, `values()`, `step(dt)`, `dispose()`;
- `spawn(options, overrides?)` returning a `VehicleHandle`;
- `get(id)` returning `VehicleHandle | undefined`.

`VehicleHandle` satisfies the contract `Vehicle` and adds:

- `id`, `type`, `spec`, `pose`, `horn`, `disposed`;
- `damage(amount)`, `repair()`, `reset(position, heading)`.

`state` implements the contract `VehicleState`: `position` (ground reference),
`heading` (radians around +Y, zero facing -Z), signed `speedMps`, `velocity`,
normalized `integrity` and `driverId`. `enter`/`exit` emit
`vehicle:enter`/`vehicle:exit`; spawn/despawn emit `entity:add`/`entity:remove`.
`vehicle:state` is throttled to 10 Hz by default
(`stateEventIntervalSeconds`); pass `0` to emit every step. Enter/exit/damage
report immediately. `onHorn` fires once per rising edge.

`pose` is renderer-facing:

```ts
pose.position;   // chassis centre
pose.groundPosition;
pose.rotation;   // quaternion
pose.forward / up / right;
pose.speedMps;
pose.wheels[i].{ contact, suspensionLength, steering, rotation, contactPoint, contactNormal }
```

`createVehicleVisual(type)` returns an original low-poly `THREE.Group`, its wheel
pivots and `dispose()`. `syncVehicleVisual(visual, pose)` applies the chassis
transform, suspension length, steering and wheel spin. `chaseCameraTargets(pose)`
returns a position behind the car and a look-ahead target.

## Tuning and behaviour

- Chassis: dynamic box collider, mass 1150 kg, CCD on, low angular damping.
- Wheels: four raycast springs, 0.18 m rest length, 0.20 m travel, 0.32 m radius,
  30 stiffness, 14 kN maximum force.
- Drive: front axle, force tapers to zero at 31 m/s; reverse is capped to 35% of
  that. Positive steering input turns right; the controller's +Z axis is the
  contract -Z, so engine force and steering are negated internally.
- Brake: per-step impulse distributed over all four wheels; reverse input first
  brakes while moving forward, then engages reverse below 0.4 m/s.
- Handbrake: rear axle only.
- Kerbs: the suspension absorbs a 0.12–0.18 m kerb with a small chassis rise,
  all wheels staying in contact; a 0.24 m kerb may briefly unload the wheels.
- Slope: a 10° uphill (about 18%) is climbed from rest with four-wheel contact.

## Deterministic fixtures

`createVehicleFixtureWorld(physics, name)` builds an original synthetic world
(`flat`, `slope`, `kerb`, `camber`, `mixed`) with fixed colliders and a `step(dt)`
helper. The same layout data is renderable (`vehicleFixtureLayout(name).boxes`),
which is what the demo uses. No OSM or Copernicus data is in the fixture.

## Demo

```sh
npm run dev
# open http://localhost:5231/demo/vehicles.html (or the default Vite port)
```

Drive with WASD, Space brake, Shift handbrake, E enter/exit, H horn, R reset,
C side/chase camera. The fixture buttons rebuild the terrain and respawn the car.
The panel shows speed, gear, driver, integrity, grounded wheels, position,
heading, suspension, physics ms, frame time, draw calls, triangles and the last
events. The demo imports Rapier compat itself; that import is not part of the
library entry point.

## Checks

```sh
npx vitest run src/vehicles
npm run lint
npm run format:check
npm run build
npm test
```

Round 1 results on this checkout:

- `npx vitest run src/vehicles`: 2 files, 47 tests passed.
- `npm test`: 25 files, 221 passed, 1 skipped (the pre-existing skip).
- `npm run lint`, `npm run format:check`, `npm run build`: pass.
- Headless Chromium demo: no console or page errors; drive, brake, enter and exit
  observed at 1280×800. The only console output is a Three.js
  `PCFSoftShadowMap` deprecation warning and WebGL driver performance notes.

## Measured costs

- Hatchback visual: **22 meshes/draw calls, 552 triangles** (no instancing; one
  car).
- `vehicle.step` + `world.step` for one hatchback on the flat fixture:
  **0.03–0.17 ms/step** over 600 steps (19–102 ms total) across runs on this
  machine, including the lead-owned world step. Controller update alone is a
  fraction of that.
- Demo at 1280×800 in headless software Chromium: **37–39 draw calls, 732–756
  triangles** for the car plus the five-box mixed terrain, including the shadow
  pass. Headless frame rate is not a hardware performance claim.
- `createDriveRig` fixture setup is sub-millisecond after Rapier's one-time WASM
  init; the 47 vehicle tests run in about 0.5 s after Rapier's one-time WASM init.

## Pending / later art

- Final art for taxi (black/green), van, motorbike, bus and police; current
  bodies are original placeholder low-poly shapes using the same rig.
- Motorbike upright assist and two-wheel stability; the spec exists but is not
  Round 1 verified.
- Collision-based damage (the `damage()` API is ready), horn audio/event bus hook
  for W14, and camera collision for the chase view.
- Real Lisbon road/kerb geometry integration; the physics does not depend on it.

## Assets and provenance

All vehicle geometry, colors and fixture terrain are original procedural work in
this folder. No external models, textures, Rockstar/GTA material, brands or
logos are used. The fixture is synthetic and carries no geodata license.
