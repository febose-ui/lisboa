import type { EventBus, Vec3, VehicleSpawn, VehicleSystem, VehicleType } from "../contracts";
import type { VehiclePhysicsRuntime, VehicleWorldLike } from "./physics";
import { resolveVehicleSpec, vehicleSpec, type VehicleSpecOverride } from "./specs";
import { RapierVehicle, type VehicleHandle } from "./vehicle";

export interface VehicleSystemOptions {
  /** The lead-owned Rapier world. The caller steps it after `step`. */
  readonly world: VehicleWorldLike;
  /** The already-initialised Rapier module namespace. */
  readonly physics: VehiclePhysicsRuntime;
  readonly events?: EventBus;
  /** Throttle for `vehicle:state` emissions; 0 emits every step. Default 0.1s. */
  readonly stateEventIntervalSeconds?: number;
  readonly onHorn?: (vehicle: VehicleHandle) => void;
  /** Grip multiplier at each tyre contact, including any weather effects. */
  readonly gripAt?: (point: Vec3, collider: number | undefined) => number;
  readonly defaultSpecOverrides?: Partial<Record<VehicleType, VehicleSpecOverride>>;
}

export interface VehicleSystemHandle extends VehicleSystem {
  readonly size: number;
  /** Updates every vehicle controller once. Do not also call `vehicle.step`. */
  step(deltaSeconds: number): void;
  values(): readonly VehicleHandle[];
  dispose(): void;
  spawn(options: VehicleSpawn, overrides?: VehicleSpecOverride): VehicleHandle;
  get(id: string): VehicleHandle | undefined;
}

function silentEvents(): EventBus {
  return {
    on: () => () => undefined,
    emit: () => undefined,
  };
}

function mergeOverrides(
  base: VehicleSpecOverride | undefined,
  extra: VehicleSpecOverride | undefined,
): VehicleSpecOverride | undefined {
  if (!base && !extra) return undefined;
  return {
    ...base,
    ...extra,
    suspension: { ...base?.suspension, ...extra?.suspension },
    wheels: extra?.wheels ?? base?.wheels,
  };
}

export function createVehicleSystem(options: VehicleSystemOptions): VehicleSystemHandle {
  const events = options.events ?? silentEvents();
  const vehicles = new Map<string, RapierVehicle>();
  const stateEventIntervalSeconds = options.stateEventIntervalSeconds ?? 0.1;
  let disposed = false;

  function requireOpen(): void {
    if (disposed) throw new Error("VehicleSystem has been disposed");
  }

  const system: VehicleSystemHandle = {
    get size() {
      return vehicles.size;
    },
    spawn(spawn, overrides) {
      requireOpen();
      if (vehicles.has(spawn.id)) throw new Error(`Vehicle already exists: ${spawn.id}`);
      const merged = mergeOverrides(options.defaultSpecOverrides?.[spawn.type], overrides);
      const spec = resolveVehicleSpec(spawn.type, merged);
      const vehicle = new RapierVehicle(spawn, spec, {
        world: options.world,
        physics: options.physics,
        events,
        stateEventIntervalSeconds,
        onHorn: options.onHorn,
        gripAt: options.gripAt,
      });
      vehicles.set(spawn.id, vehicle);
      events.emit("entity:add", { id: spawn.id });
      return vehicle;
    },
    get: (id) => vehicles.get(id),
    despawn(id) {
      if (disposed) return false;
      const vehicle = vehicles.get(id);
      if (!vehicle) return false;
      vehicle.dispose();
      vehicles.delete(id);
      events.emit("entity:remove", { id });
      return true;
    },
    step(deltaSeconds) {
      if (disposed) return;
      for (const vehicle of vehicles.values()) vehicle.step(deltaSeconds);
    },
    values() {
      return [...vehicles.values()];
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const [id, vehicle] of vehicles) {
        vehicle.dispose();
        events.emit("entity:remove", { id });
      }
      vehicles.clear();
    },
  };
  return system;
}

export { vehicleSpec };
