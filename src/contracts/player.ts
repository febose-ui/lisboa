import type { Vec3 } from "./coordinates";

export interface PlayerState {
  readonly position: Vec3;
  readonly heading: number;
  readonly velocity: Vec3;
  readonly grounded: boolean;
  readonly mode: "on-foot" | "vehicle";
}

export interface PlayerInput {
  readonly forward: number;
  readonly right: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly sprint: boolean;
  readonly jump: boolean;
  readonly interact: boolean;
}

export interface PlayerController {
  readonly state: PlayerState;
  setInputs(inputs: PlayerInput): void;
  teleport(position: Vec3, heading: number): void;
  step(deltaSeconds: number): void;
}
