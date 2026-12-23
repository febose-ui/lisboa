import type { Vec3 } from "../contracts";
import type { RotationLike, VehiclePhysicsRuntime, VehicleWorldLike } from "./physics";

/**
 * Deterministic, original synthetic terrain for the W09 drive tests and demo.
 * It is a flat start pad, an optional ramp, kerbs and a cambered lane. None of
 * it is OSM or Copernicus data.
 */

export type VehicleFixtureName = "flat" | "slope" | "kerb" | "camber" | "mixed" | "wall";

export const VEHICLE_FIXTURE_NAMES: readonly VehicleFixtureName[] = [
  "flat",
  "slope",
  "kerb",
  "camber",
  "mixed",
  "wall",
];

export interface VehicleFixtureBox {
  readonly id: string;
  readonly kind: "ground" | "ramp" | "kerb" | "camber" | "wall";
  readonly position: Vec3;
  readonly rotation: RotationLike;
  readonly halfExtents: { readonly x: number; readonly y: number; readonly z: number };
  readonly color: number;
  readonly friction: number;
}

export interface VehicleFixtureLayout {
  readonly name: VehicleFixtureName;
  readonly description: string;
  readonly spawn: Vec3;
  readonly heading: number;
  readonly boxes: readonly VehicleFixtureBox[];
}

function rotationX(angle: number): RotationLike {
  return { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) };
}

function rotationZ(angle: number): RotationLike {
  return { x: 0, y: 0, z: Math.sin(angle / 2), w: Math.cos(angle / 2) };
}

function ground(halfX = 100, halfZ = 200, centerZ = -40): VehicleFixtureBox {
  return {
    id: "ground",
    kind: "ground",
    position: { x: 0, y: -0.5, z: centerZ },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    halfExtents: { x: halfX, y: 0.5, z: halfZ },
    color: 0x66705f,
    friction: 0.95,
  };
}

/**
 * A tilted box whose top face meets y = 0 at `startZ` and rises towards -Z.
 * Positive widths keep the surface wider than the car on both sides.
 */
function ramp(
  angleDegrees: number,
  startZ: number,
  length: number,
  width: number,
  thickness = 0.6,
): VehicleFixtureBox {
  const angle = (angleDegrees * Math.PI) / 180;
  const halfZ = length / 2;
  const halfT = thickness / 2;
  return {
    id: `ramp-${angleDegrees}`,
    kind: "ramp",
    position: {
      x: 0,
      y: halfZ * Math.sin(angle) - halfT * Math.cos(angle),
      z: startZ - halfT * Math.sin(angle) - halfZ * Math.cos(angle),
    },
    rotation: rotationX(angle),
    halfExtents: { x: width / 2, y: halfT, z: halfZ },
    color: 0x77756c,
    friction: 0.95,
  };
}

function kerb(id: string, height: number, z: number, width = 16): VehicleFixtureBox {
  return {
    id,
    kind: "kerb",
    position: { x: 0, y: height / 2, z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    halfExtents: { x: width / 2, y: height / 2, z: 0.22 },
    color: 0xb9b2a6,
    friction: 0.85,
  };
}

function camber(angleDegrees: number, halfX = 80, halfZ = 200, centerZ = -40): VehicleFixtureBox {
  const angle = (angleDegrees * Math.PI) / 180;
  const halfT = 0.5;
  return {
    id: `camber-${angleDegrees}`,
    kind: "camber",
    position: { x: 0, y: -halfT * Math.cos(angle), z: centerZ },
    rotation: rotationZ(angle),
    halfExtents: { x: halfX, y: halfT, z: halfZ },
    color: 0x6c6f68,
    friction: 0.95,
  };
}

export function vehicleFixtureLayout(name: VehicleFixtureName): VehicleFixtureLayout {
  switch (name) {
    case "flat":
      return {
        name,
        description: "200 m flat asphalt pad with a clear run along -Z",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [ground()],
      };
    case "slope":
      return {
        name,
        description: "10° uphill ramp (about 18%) starting 25 m ahead",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [ground(), ramp(10, -25, 140, 26)],
      };
    case "kerb":
      return {
        name,
        description: "0.12 m, 0.18 m and 0.24 m kerbs across the run",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [
          ground(),
          kerb("kerb-120", 0.12, -14),
          kerb("kerb-180", 0.18, -24),
          kerb("kerb-240", 0.24, -34),
        ],
      };
    case "camber":
      return {
        name,
        description: "5° side slope (about 9%) along the whole run",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [camber(5)],
      };
    case "mixed":
      return {
        name,
        description: "0.12 m kerb, then an 8° uphill ramp",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [ground(), kerb("kerb-120", 0.12, -16), ramp(8, -40, 110, 24)],
      };
    case "wall":
      return {
        name,
        description: "A 2 m stone wall across the run 60 m ahead, for crash tests",
        spawn: { x: 0, y: 0, z: 0 },
        heading: 0,
        boxes: [
          ground(),
          {
            id: "wall",
            kind: "wall",
            position: { x: 0, y: 1, z: -60.75 },
            rotation: { x: 0, y: 0, z: 0, w: 1 },
            halfExtents: { x: 15, y: 1, z: 0.75 },
            color: 0xcfc6af,
            friction: 0.6,
          },
        ],
      };
  }
}

export interface VehicleFixtureWorld {
  readonly layout: VehicleFixtureLayout;
  readonly world: VehicleWorldLike;
  /** Sets the fixed world timestep, then steps the world once. */
  step(deltaSeconds: number): void;
  dispose(): void;
}

export function createVehicleFixtureWorld(
  physics: VehiclePhysicsRuntime,
  name: VehicleFixtureName = "flat",
): VehicleFixtureWorld {
  const layout = vehicleFixtureLayout(name);
  const world = new physics.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / 60;
  for (const box of layout.boxes) {
    const body = world.createRigidBody(
      physics.RigidBodyDesc.fixed()
        .setTranslation(box.position.x, box.position.y, box.position.z)
        .setRotation(box.rotation),
    );
    const collider = physics.ColliderDesc.cuboid(
      box.halfExtents.x,
      box.halfExtents.y,
      box.halfExtents.z,
    )
      .setFriction(box.friction)
      .setRestitution(0);
    world.createCollider(collider, body);
  }
  return {
    layout,
    world,
    step(deltaSeconds) {
      world.timestep = deltaSeconds;
      world.step();
    },
    dispose() {
      world.free?.();
    },
  };
}
