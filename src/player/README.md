# W08 player controller

Third-person on-foot traversal for LISBOA: walk, run, jump, mantle, slope
response, a collision-aware orbit/chase camera and a small animation state
machine. Everything imports `src/contracts` only and is independent of the
terrain, road, building and vehicle workers. The lead wires the active Lisbon
route; this folder is the player runtime.

## What is in this folder

| File            | Purpose                                                                     |
| --------------- | --------------------------------------------------------------------------- |
| `controller.ts` | Contract `PlayerController` plus `PlayerMotion`; fixed-step locomotion.     |
| `physics.ts`    | `CharacterPhysics` seam, default terrain/box solver, analytic sampler.      |
| `camera.ts`     | `ThirdPersonCamera`, terrain and AABB probes, probe composition.            |
| `input.ts`      | `PlayerInputMapper` (pure) and `PlayerInputSource` (DOM + gamepad).         |
| `animation.ts`  | Pure locomotion clip state machine with blend, phase, lean and speed scale. |
| `rig.ts`        | Original low-poly Lisbon walker built from primitives, driven by the state. |
| `fixtures.ts`   | Deterministic Baixa–Alfama terrain, spawn and four-point fixture route.     |
| `demo/main.ts`  | Visible scene served at `/demo/player.html` by the Vite dev server.         |

## Controller

```ts
import { createPlayerController, createTerrainPhysics } from "./player";

const physics = createTerrainPhysics(terrain, { obstacles });
const player = createPlayerController({
  physics, // or pass `terrain` to get the default solver
  position: { x: -14, y: 8, z: 8 },
  heading: -Math.PI / 2, // faces east along +X
  movementYaw: () => camera.yaw, // camera-relative input; omit for heading-relative
  events, // optional EventBus; emits `player:move`
});

player.setInputs({
  forward: 1,
  right: 0,
  lookX: 0,
  lookY: 0,
  sprint: true,
  jump: false,
  interact: false,
});
player.step(1 / 60); // internally fixed at 120 Hz, clamped to 100 ms per call
```

`player.state` satisfies the contract `PlayerState`. `player.motion` adds speed,
slope, climb/slide flags and one-frame landing/jump events for the camera, rig
and HUD. `setMovementYaw` swaps the input basis; `teleport` / `reset` reposition
onto the ground and clear velocity.

Behaviour:

- Walk 2.4 m/s, run 6.2 m/s, 24 / 30 m/s² ground acceleration and braking.
- Jump 6.2 m/s under 20 m/s² gravity (≈0.96 m apex), 0.12 s coyote time and
  0.14 s jump buffer. Holding jump does not re-trigger.
- Steps up to 0.38 m; ledges up to 1.35 m start a timed mantle; taller rises
  block. Ground above 45° (configurable `maxSlope`) causes a downhill slide.
- Ground snapping is 0.55 m, so walking downhill and over kerbs stays stable.
- Fixed 1/120 s substeps and no random state: identical inputs and terrain give
  identical positions.

### Injecting another physics world

`CharacterPhysics` is deliberately narrow:

```ts
interface CharacterPhysics {
  sampleGround(x: number, z: number, feet?: number): { height: number; normal: Vec3 } | undefined;
  move(from: Vec3, displacement: Vec3, options: CharacterMoveOptions): HorizontalMoveResult;
}
```

`feet` is the height someone stands at. The game uses it to tell a bridge deck
underfoot from one overhead.

A Rapier adapter only has to answer "ground under this point" and "how far can
this cylinder move horizontally", blocking on static colliders while allowing
steps. The controller owns gravity, jumping, coyote time, slope response and
mantles, so a Rapier implementation does not duplicate them. The default solver
supports AABB walls and slides along axis-aligned faces.

## Camera

```ts
import { ThirdPersonCamera, createAabbCameraProbe, composeCameraProbes } from "./player";

const rig = new ThirdPersonCamera({
  sampler: terrain, // terrain probe + ground clearance
  obstacleProbe: createAabbCameraProbe(buildingBoxes, 0.18), // walls
  distance: 5.2,
  pitch: 0.26,
  shoulder: 0.42,
});

rig.look(input.lookX, input.lookY); // radians per frame
rig.update(dt, player.state);
renderer.render(scene, rig.camera);
```

Yaw is the view heading (0 faces −Z) and doubles as the movement basis. Pitch is
clamped to [−0.42, 1.15] rad. The boom probes from the pivot to the desired
position, shortens immediately on a hit and eases back out. Terrain clearance
keeps the near plane above the surface. Auto-recentre only settles small heading
offsets after 1.1 s without manual look; it deliberately does not chase a
side-on or reversed character, which would curve camera-relative strafing.

For Rapier, pass `(origin, direction, maxDistance) => world.castRay(...)` as
`obstacleProbe`; the camera needs only a distance.

## Input and pause safety

`PlayerInputMapper` maps WASD/arrows, Shift, Space and E plus standard gamepad
axes/buttons (left stick move, right stick look, A jump, X interact, RB/RT run,
Start pause, d-pad movement). Mouse look is `movementX/Y × 0.0022 rad`.

`PlayerInputSource` binds those to the DOM, pointer lock (or click-drag) and the
first gamepad. Escape toggles pause and drops held keys and accumulated look.
Pausing ignores new key presses, so resuming never starts with a stuck key or a
jump from a stale press. `blur` and hidden tabs also clear held input. Call
`dispose()` on teardown.

## Animation and rig

`LocomotionAnimator` selects `idle`, `walk`, `run`, `jump`, `fall`, `land`,
`climb` or `slide`, blends from the previous clip, advances the locomotion phase
from speed and exposes lean/speed scale. It is pure and unit tested. `rig.ts`
builds an original 1.8 m walker from primitives (jacket, flat cap, satchel) and
applies the pose; no external rig or artwork is used.

## Fixture

`createBaixaAlfamaFixture()` is a deterministic analytic stand-in for the real
route: flat Praça at 8 m, a 17 m / 28° climb into Alfama, a shallow cross-fall
and a Tagus bank. It is not the live tile set and carries no geodata licence
obligation. Tests use it for slope traversal; the lead should substitute the W03
`TerrainSampler` and W02 streamed tiles in the real route.

## Demo

```sh
npm run dev
# http://localhost:5173/demo/player.html
```

Click **Enter Baixa**. WASD/Shift to move, mouse or right stick to look, Space to
jump/mantle, Esc or Start to pause. The HUD shows animation clip, speed, slope,
grounded state, camera boom, position, fps, frame time, draw calls and triangles.
The fixture route is marked with coloured rings; `window.__lisboaPlayer`
exposes `diagnostics()`, `teleportTo(index)` and the controller/camera for tests.

Measured on this machine (Apple M4, Metal ANGLE, 1440 × 900, device pixel ratio
1, headless Chromium with `--use-angle=metal`):

- 59–68 draw calls (including the shadow pass), ≈51–55k triangles, 60 fps,
  ≈16.7 ms frame.
- The same build under SwiftShader software rasterisation is 0.4–1.4 fps
  (≈0.8–1.2 s per frame), so headless CI runs without a GPU are not representative.
- The demo adds one 2048² shadow map, a 136 × 160 terrain grid and instanced
  buildings, columns, lamps, trees and railings. The runtime itself allocates
  only small vectors per frame.

## Verification

```sh
npx vitest run src/player   # 63 tests
npx eslint src/player
npx prettier --check src/player demo/player.html
npx tsc --noEmit
```

Tests cover grounding, walk/run distance, camera-relative turning, jump apex and
landing events, held-jump suppression, a 7 s Alfama climb with <2 cm surface
error, steep-slope sliding, kerb step-up, ledge mantle, tall-wall blocking,
teleport, delta clamping, determinism, camera orbit/pitch clamps, boom collision,
terrain clearance, recentre gating, pausing and snap, input deadzones and pause
clearing, animation transitions, and the rig pose.
