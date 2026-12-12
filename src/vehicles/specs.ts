import type { VehicleType } from "../contracts";

/**
 * Original vehicle definitions. No manufacturer names, logos or copied shapes:
 * these are fictional low-poly cars for the LISBOA world. Round 1 tunes and
 * verifies the hatchback; the other five use the same raycast rig so later art
 * passes only need to replace the visual builder.
 */

export interface VehicleWheelSpec {
  /** Local +X offset (metres), right positive. */
  readonly x: number;
  /** Local +Y suspension hard-point, relative to the chassis centre. */
  readonly y: number;
  /** Local +Z offset, negative towards the contract forward (-Z). */
  readonly z: number;
  readonly radius: number;
  /** Front wheels steer. */
  readonly steer: boolean;
  /** Share of the total engine force (0 disables drive on this wheel). */
  readonly drive: number;
  /** Share of the total brake impulse. */
  readonly brake: number;
}

export interface VehicleSuspensionSpec {
  readonly restLength: number;
  readonly stiffness: number;
  readonly compression: number;
  readonly relaxation: number;
  readonly maxForce: number;
  readonly maxTravel: number;
  readonly frictionSlip: number;
  readonly sideFriction: number;
}

export interface VehicleSpec {
  readonly type: VehicleType;
  readonly label: string;
  /** Chassis collision half extents (x = width, y = height, z = length). */
  readonly halfExtents: { readonly x: number; readonly y: number; readonly z: number };
  readonly mass: number;
  /** Chassis-centre height above the ground when resting. */
  readonly rideHeight: number;
  readonly maxEngineForce: number;
  readonly maxReverseForce: number;
  /** Contract forward speed cap in m/s. */
  readonly maxSpeed: number;
  readonly maxSteerLowSpeed: number;
  readonly maxSteerHighSpeed: number;
  /** Total brake impulse per physics step, distributed over braked wheels. */
  readonly brakeImpulse: number;
  /** Rear-only handbrake impulse per physics step. */
  readonly handbrakeImpulse: number;
  readonly suspension: VehicleSuspensionSpec;
  readonly wheels: readonly VehicleWheelSpec[];
  readonly bodyColor: number;
  readonly roofColor: number;
  readonly trimColor: number;
  readonly glassColor: number;
  readonly accentColor: number;
}

const hatchbackSuspension: VehicleSuspensionSpec = {
  restLength: 0.18,
  stiffness: 30,
  compression: 2.4,
  relaxation: 3.0,
  maxForce: 14000,
  maxTravel: 0.2,
  frictionSlip: 2,
  sideFriction: 0.8,
};

function fourWheels(
  track: number,
  hardPointY: number,
  frontZ: number,
  rearZ: number,
  radius: number,
  drive: "front" | "rear" | "all",
): VehicleWheelSpec[] {
  const driveFront = drive === "front" || drive === "all" ? 1 : 0;
  const driveRear = drive === "rear" || drive === "all" ? 1 : 0;
  return [
    { x: -track, y: hardPointY, z: frontZ, radius, steer: true, drive: driveFront, brake: 1 },
    { x: track, y: hardPointY, z: frontZ, radius, steer: true, drive: driveFront, brake: 1 },
    { x: -track, y: hardPointY, z: rearZ, radius, steer: false, drive: driveRear, brake: 1 },
    { x: track, y: hardPointY, z: rearZ, radius, steer: false, drive: driveRear, brake: 1 },
  ];
}

const hatchback: VehicleSpec = {
  type: "hatchback",
  label: "Lisboa hatchback",
  halfExtents: { x: 0.84, y: 0.32, z: 1.86 },
  mass: 1150,
  rideHeight: 0.58,
  maxEngineForce: 6800,
  maxReverseForce: 4000,
  maxSpeed: 31,
  maxSteerLowSpeed: 0.52,
  maxSteerHighSpeed: 0.08,
  brakeImpulse: 130,
  handbrakeImpulse: 150,
  suspension: hatchbackSuspension,
  wheels: fourWheels(0.72, -0.14, -1.2, 1.22, 0.32, "front"),
  bodyColor: 0x2e6f68,
  roofColor: 0x235049,
  trimColor: 0x1b2a2a,
  glassColor: 0x2c3b3e,
  accentColor: 0xe8d8ac,
};

const taxi: VehicleSpec = {
  ...hatchback,
  type: "taxi",
  label: "Lisboa black-green taxi",
  halfExtents: { x: 0.86, y: 0.33, z: 1.95 },
  mass: 1220,
  maxEngineForce: 7000,
  maxSpeed: 30,
  brakeImpulse: 82,
  handbrakeImpulse: 155,
  wheels: fourWheels(0.74, -0.14, -1.26, 1.3, 0.32, "front"),
  bodyColor: 0x15191a,
  roofColor: 0x1f6a44,
  trimColor: 0x0d1011,
  glassColor: 0x243134,
  accentColor: 0xf1d17e,
};

const van: VehicleSpec = {
  type: "van",
  label: "Delivery van",
  halfExtents: { x: 1, y: 0.55, z: 2.6 },
  mass: 2100,
  rideHeight: 0.76,
  maxEngineForce: 9500,
  maxReverseForce: 5200,
  maxSpeed: 26,
  maxSteerLowSpeed: 0.45,
  maxSteerHighSpeed: 0.12,
  brakeImpulse: 120,
  handbrakeImpulse: 200,
  suspension: { ...hatchbackSuspension, restLength: 0.22, maxForce: 20000, maxTravel: 0.24 },
  wheels: fourWheels(0.86, -0.18, -1.65, 1.7, 0.36, "front"),
  bodyColor: 0xd8d2c2,
  roofColor: 0xc7c0ae,
  trimColor: 0x3a3a36,
  glassColor: 0x2d3a3c,
  accentColor: 0x8f3d2f,
};

const motorbike: VehicleSpec = {
  type: "motorbike",
  label: "City scooter",
  halfExtents: { x: 0.32, y: 0.35, z: 1 },
  mass: 220,
  rideHeight: 0.58,
  maxEngineForce: 2600,
  maxReverseForce: 900,
  maxSpeed: 38,
  maxSteerLowSpeed: 0.55,
  maxSteerHighSpeed: 0.16,
  brakeImpulse: 24,
  handbrakeImpulse: 40,
  suspension: { ...hatchbackSuspension, restLength: 0.15, stiffness: 28, maxForce: 5000 },
  wheels: [
    { x: 0, y: -0.12, z: -0.65, radius: 0.32, steer: true, drive: 0, brake: 1 },
    { x: 0, y: -0.12, z: 0.65, radius: 0.32, steer: false, drive: 1, brake: 1 },
  ],
  bodyColor: 0xa4362d,
  roofColor: 0x7e2721,
  trimColor: 0x1f2223,
  glassColor: 0x2a3336,
  accentColor: 0xd8d0ba,
};

/**
 * An original open three-wheeler for sightseeing fares in Alfama and Belém:
 * one steered front wheel, two driven rear wheels, a canopy on posts.
 */
const tuktuk: VehicleSpec = {
  type: "tuktuk",
  label: "Sightseeing three-wheeler",
  halfExtents: { x: 0.68, y: 0.42, z: 1.38 },
  mass: 420,
  rideHeight: 0.56,
  maxEngineForce: 2300,
  maxReverseForce: 1100,
  maxSpeed: 15,
  maxSteerLowSpeed: 0.5,
  maxSteerHighSpeed: 0.18,
  brakeImpulse: 34,
  handbrakeImpulse: 60,
  suspension: { ...hatchbackSuspension, restLength: 0.16, maxForce: 8000 },
  wheels: [
    { x: 0, y: -0.16, z: -0.98, radius: 0.27, steer: true, drive: 0, brake: 1 },
    { x: -0.58, y: -0.16, z: 0.86, radius: 0.27, steer: false, drive: 1, brake: 1 },
    { x: 0.58, y: -0.16, z: 0.86, radius: 0.27, steer: false, drive: 1, brake: 1 },
  ],
  bodyColor: 0x2f7f78,
  roofColor: 0xe9dfc8,
  trimColor: 0x23272a,
  glassColor: 0x2a3336,
  accentColor: 0xc9a227,
};

const bus: VehicleSpec = {
  type: "bus",
  label: "City bus",
  halfExtents: { x: 1.25, y: 0.75, z: 6 },
  mass: 12000,
  rideHeight: 0.98,
  maxEngineForce: 28000,
  maxReverseForce: 14000,
  maxSpeed: 22,
  maxSteerLowSpeed: 0.4,
  maxSteerHighSpeed: 0.1,
  brakeImpulse: 300,
  handbrakeImpulse: 420,
  suspension: { ...hatchbackSuspension, restLength: 0.26, maxForce: 60000, maxTravel: 0.26 },
  wheels: [
    { x: -1.02, y: -0.28, z: -3.8, radius: 0.45, steer: true, drive: 0, brake: 1 },
    { x: 1.02, y: -0.28, z: -3.8, radius: 0.45, steer: true, drive: 0, brake: 1 },
    { x: -1.02, y: -0.28, z: 2.4, radius: 0.45, steer: false, drive: 1, brake: 1 },
    { x: 1.02, y: -0.28, z: 2.4, radius: 0.45, steer: false, drive: 1, brake: 1 },
    { x: -1.02, y: -0.28, z: 3.6, radius: 0.45, steer: false, drive: 1, brake: 1 },
    { x: 1.02, y: -0.28, z: 3.6, radius: 0.45, steer: false, drive: 1, brake: 1 },
  ],
  bodyColor: 0xd9a62e,
  roofColor: 0xc19223,
  trimColor: 0x3a352b,
  glassColor: 0x2c383a,
  accentColor: 0xf0e6cb,
};

const police: VehicleSpec = {
  ...hatchback,
  type: "police",
  label: "Police car",
  halfExtents: { x: 0.88, y: 0.34, z: 2 },
  mass: 1350,
  maxEngineForce: 8400,
  maxSpeed: 34,
  maxSteerHighSpeed: 0.16,
  brakeImpulse: 90,
  handbrakeImpulse: 170,
  wheels: fourWheels(0.76, -0.14, -1.28, 1.32, 0.33, "rear"),
  bodyColor: 0xe8e8e3,
  roofColor: 0xdfe0da,
  trimColor: 0x22282b,
  glassColor: 0x273236,
  accentColor: 0x1f4f7a,
};

export const vehicleSpecs: Readonly<Record<VehicleType, VehicleSpec>> = {
  hatchback,
  taxi,
  van,
  motorbike,
  tuktuk,
  bus,
  police,
};

export const VEHICLE_TYPES: readonly VehicleType[] = [
  "hatchback",
  "taxi",
  "van",
  "motorbike",
  "tuktuk",
  "bus",
  "police",
];

export function vehicleSpec(type: VehicleType): VehicleSpec {
  return vehicleSpecs[type];
}

export type VehicleSpecOverride = Partial<Omit<VehicleSpec, "type" | "suspension" | "wheels">> & {
  readonly suspension?: Partial<VehicleSuspensionSpec>;
  readonly wheels?: readonly VehicleWheelSpec[];
};

/** Merges an override without dropping nested suspension fields. */
export function resolveVehicleSpec(
  type: VehicleType,
  overrides?: VehicleSpecOverride,
): VehicleSpec {
  const base = vehicleSpecs[type];
  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
    type,
    suspension: { ...base.suspension, ...overrides.suspension },
    wheels: overrides.wheels ?? base.wheels,
  };
}

/** Density that gives the chassis collider the intended mass. */
export function chassisDensity(spec: VehicleSpec): number {
  const volume = spec.halfExtents.x * 2 * spec.halfExtents.y * 2 * spec.halfExtents.z * 2;
  return volume > 0 ? spec.mass / volume : 1;
}

export function drivenWheelTotal(spec: VehicleSpec): number {
  return spec.wheels.reduce((total, wheel) => total + Math.max(0, wheel.drive), 0);
}

export function brakedWheelTotal(spec: VehicleSpec): number {
  return spec.wheels.reduce((total, wheel) => total + Math.max(0, wheel.brake), 0);
}
