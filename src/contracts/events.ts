import type { VehicleState } from "./actors";
import type { Vec3 } from "./coordinates";
import type { MissionState } from "./missions";
import type { ClockState, WeatherState } from "./simulation";
import type { WorldChunk } from "./world";

export interface GameEvents {
  "chunk:load": WorldChunk;
  "chunk:unload": WorldChunk;
  "clock:tick": ClockState;
  "weather:change": WeatherState;
  "entity:add": { readonly id: string };
  "entity:remove": { readonly id: string };
  "player:move": { readonly position: Vec3; readonly heading: number };
  "player:punch": { readonly position: Vec3; readonly heading: number };
  "player:vehicle-hit": {
    readonly vehicleId: string;
    readonly position: Vec3;
    readonly speedMps: number;
  };
  "pedestrian:struck": { readonly pedestrianId: string; readonly position: Vec3 };
  "pedestrian:vehicle-hit": { readonly pedestrianId: string; readonly position: Vec3 };
  "vehicle:enter": { readonly actorId: string; readonly vehicleId: string };
  "vehicle:exit": { readonly actorId: string; readonly vehicleId: string };
  "vehicle:state": VehicleState;
  "vehicle:impact": {
    readonly vehicleId: string;
    readonly position: Vec3;
    readonly severity: number;
  };
  "vehicle:commandeer": {
    readonly actorId: string;
    readonly vehicleId: string;
    readonly position: Vec3;
  };
  "mission:change": MissionState;
  "ui:pause": { readonly paused: boolean };
}

export interface EventBus<Events extends object = GameEvents> {
  on<K extends keyof Events>(name: K, listener: (event: Events[K]) => void): () => void;
  emit<K extends keyof Events>(name: K, event: Events[K]): void;
}
