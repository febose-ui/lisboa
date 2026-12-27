import { describe, expect, it } from "vitest";
import type { EventBus, GameEvents, Vec3, VehicleState } from "../contracts";
import { createAudioSystem } from "./system";

function createBus(): EventBus<GameEvents> {
  const target = new EventTarget();
  return {
    on(name, listener) {
      const wrapped = (event: Event) => listener((event as CustomEvent<never>).detail);
      target.addEventListener(String(name), wrapped);
      return () => target.removeEventListener(String(name), wrapped);
    },
    emit(name, event) {
      target.dispatchEvent(new CustomEvent(String(name), { detail: event }));
    },
  };
}

const position: Vec3 = { x: 0, y: 0, z: 0 };
const car: VehicleState = {
  id: "taxi",
  type: "taxi",
  position,
  heading: 0,
  speedMps: 12,
  velocity: { x: 0, y: 0, z: -12 },
  integrity: 1,
  driverId: null,
};

describe("AudioSystem event wiring", () => {
  it("stays locked and tracks the player's car without creating a context", async () => {
    const bus = createBus();
    const audio = createAudioSystem({ events: bus, gestureTarget: null, autoUnlock: false });

    expect(audio.state).toBe("idle");
    expect(audio.isInVehicle).toBe(false);

    bus.emit("ui:pause", { paused: false });
    expect(audio.state).toBe("idle");

    bus.emit("player:move", { position: { x: 10, y: 0, z: 20 }, heading: 1 });
    bus.emit("vehicle:state", car);
    expect(audio.isInVehicle).toBe(false);

    bus.emit("vehicle:enter", { actorId: "player", vehicleId: "taxi" });
    expect(audio.isInVehicle).toBe(true);

    bus.emit("vehicle:exit", { actorId: "player", vehicleId: "other" });
    expect(audio.isInVehicle).toBe(true);

    bus.emit("vehicle:exit", { actorId: "player", vehicleId: "taxi" });
    expect(audio.isInVehicle).toBe(false);

    await audio.dispose();
    bus.emit("vehicle:enter", { actorId: "player", vehicleId: "taxi" });
    expect(audio.isInVehicle).toBe(false);
  });
});
