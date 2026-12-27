import RAPIER from "@dimforge/rapier3d-compat";
import type { EventBus, GameEvents, VehicleInputs, VehicleSpawn } from "../contracts";
import {
  createVehicleFixtureWorld,
  type VehicleFixtureName,
  type VehicleFixtureWorld,
} from "./fixtures";
import { createVehicleSystem, type VehicleSystemHandle, type VehicleSystemOptions } from "./system";
import type { VehicleHandle } from "./vehicle";

/** Fixed step used by every drive test. */
export const TEST_STEP = 1 / 60;

export const NEUTRAL: VehicleInputs = {
  throttle: 0,
  steering: 0,
  brake: 0,
  handbrake: false,
  horn: false,
};

let initPromise: Promise<unknown> | null = null;

export async function initRapier(): Promise<typeof RAPIER> {
  initPromise ??= RAPIER.init();
  await initPromise;
  return RAPIER;
}

export interface DriveRig {
  readonly physics: typeof RAPIER;
  readonly fixture: VehicleFixtureWorld;
  readonly system: VehicleSystemHandle;
  readonly vehicle: VehicleHandle;
  readonly events: EventBus;
  dispose(): void;
}

export interface DriveRigOptions {
  readonly fixture?: VehicleFixtureName;
  readonly events?: EventBus;
  readonly spawn?: VehicleSpawn;
  readonly gripAt?: VehicleSystemOptions["gripAt"];
}

export function createSilentBus(): EventBus {
  return {
    on: () => () => undefined,
    emit: () => undefined,
  };
}

/** Minimal typed bus for tests; the lead owns the real event bus. */
export function createTestBus(): EventBus {
  const handlers = new Map<keyof GameEvents, Set<(event: never) => void>>();
  return {
    on(name, listener) {
      const set = handlers.get(name) ?? new Set();
      set.add(listener as (event: never) => void);
      handlers.set(name, set);
      return () => set.delete(listener as (event: never) => void);
    },
    emit(name, event) {
      for (const handler of handlers.get(name) ?? []) {
        (handler as (value: typeof event) => void)(event);
      }
    },
  };
}

export function createDriveRig(physics: typeof RAPIER, options: DriveRigOptions = {}): DriveRig {
  const fixture = createVehicleFixtureWorld(physics, options.fixture ?? "flat");
  const events = options.events ?? createSilentBus();
  const system = createVehicleSystem({
    world: fixture.world,
    physics,
    events,
    stateEventIntervalSeconds: 0,
    gripAt: options.gripAt,
  });
  const vehicle = system.spawn(
    options.spawn ?? {
      id: "test-car",
      type: "hatchback",
      position: fixture.layout.spawn,
      heading: fixture.layout.heading,
    },
  );
  return {
    physics,
    fixture,
    system,
    vehicle,
    events,
    dispose() {
      system.dispose();
      fixture.dispose();
    },
  };
}

/** Sets inputs, advances the controller, then the lead-owned world. */
export function stepRig(
  rig: DriveRig,
  count: number,
  inputs: VehicleInputs | ((step: number) => VehicleInputs) = NEUTRAL,
): void {
  for (let step = 0; step < count; step++) {
    rig.vehicle.setInputs(typeof inputs === "function" ? inputs(step) : inputs);
    rig.vehicle.step(TEST_STEP);
    rig.fixture.step(TEST_STEP);
  }
}

export interface CapturedEvents {
  readonly names: string[];
  readonly lastState?: GameEvents["vehicle:state"];
  readonly states: GameEvents["vehicle:state"][];
}

export function captureEvents(bus: EventBus): CapturedEvents {
  const names: string[] = [];
  const states: GameEvents["vehicle:state"][] = [];
  bus.on("entity:add", () => names.push("entity:add"));
  bus.on("entity:remove", () => names.push("entity:remove"));
  bus.on("vehicle:enter", () => names.push("vehicle:enter"));
  bus.on("vehicle:exit", () => names.push("vehicle:exit"));
  bus.on("vehicle:state", (state) => {
    names.push("vehicle:state");
    states.push(state);
  });
  return {
    names,
    get lastState() {
      return states[states.length - 1];
    },
    states,
  };
}
