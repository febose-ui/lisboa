import type { Vec3 } from "./coordinates";

export type VehicleType = "hatchback" | "taxi" | "van" | "motorbike" | "tuktuk" | "bus" | "police";

export interface VehicleSpawn {
  readonly id: string;
  readonly type: VehicleType;
  readonly position: Vec3;
  readonly heading: number;
}

export interface VehicleInputs {
  /** Signed longitudinal control from -1 (reverse) to 1 (forward). */
  readonly throttle: number;
  /** Signed steering from -1 (left) to 1 (right). */
  readonly steering: number;
  /** Service brake from 0 to 1. */
  readonly brake: number;
  readonly handbrake: boolean;
  readonly horn: boolean;
}

export interface VehicleState extends VehicleSpawn {
  readonly speedMps: number;
  readonly velocity: Vec3;
  /** Normalized integrity from 0 to 1. */
  readonly integrity: number;
  readonly driverId: string | null;
}

export interface Vehicle {
  readonly state: VehicleState;
  enter(actorId: string): boolean;
  exit(actorId: string): Vec3 | undefined;
  setInputs(inputs: VehicleInputs): void;
  step(deltaSeconds: number): void;
}

export interface VehicleSystem {
  spawn(options: VehicleSpawn): Vehicle;
  get(id: string): Vehicle | undefined;
  despawn(id: string): boolean;
}

export type PedestrianActivity = "idle" | "walk" | "run" | "react" | "ride" | "stumble";

export interface PedestrianSpawn {
  readonly id: string;
  readonly position: Vec3;
  readonly heading: number;
}

export interface PedestrianState extends PedestrianSpawn {
  readonly activity: PedestrianActivity;
  readonly velocity: Vec3;
}

export interface Pedestrian {
  readonly state: PedestrianState;
  setDestination(destination: Vec3 | null): void;
  reactTo(position: Vec3): void;
  step(deltaSeconds: number): void;
}

export interface PedestrianSystem {
  spawn(options: PedestrianSpawn): Pedestrian;
  get(id: string): Pedestrian | undefined;
  despawn(id: string): boolean;
}
