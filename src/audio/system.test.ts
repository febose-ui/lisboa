import { describe, expect, it } from "vitest";
import type { EventBus, GameEvents, Vec3, VehicleState } from "../contracts";
import {
  AMBIENCE_INTERVAL_SECONDS,
  RADIO_INTERVAL_SECONDS,
  createAudioSystem,
  listenerDistrict,
} from "./system";
import { FakeAudioContext } from "./test-helpers";
import { RADIO_STATION_FACTORIES } from "./radio";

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

  it("maps listener positions to Lisbon districts for the fado layer", () => {
    expect(listenerDistrict({ x: 565, y: 0, z: -430 })).toBe("alfama");
    expect(listenerDistrict({ x: -87, y: 0, z: -320 })).toBe("baixa");
    expect(listenerDistrict({ x: 0, y: 0, z: 3000 })).toBe("lisboa");
  });

  it("registers all three stations on unlock and drives the siren from pursuit level", async () => {
    const bus = createBus();
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: bus,
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    expect(audio.state).toBe("idle");
    expect(audio.radio).toBeNull();
    expect(await audio.unlock()).toBe(true);
    expect(audio.state).toBe("running");
    expect(audio.radio?.stations.map((station) => station.id)).toEqual(
      RADIO_STATION_FACTORIES.map((station) => station.id),
    );
    expect(audio.nowPlaying ?? audio.radio?.currentStation).not.toBeNull();
    expect(audio.setRadioStation("fanal")).toBe(true);
    expect(audio.nextRadioStation()).toBe("tasca");
    expect(audio.nextRadioStation()).toBe("vaga");

    const oscillatorsBefore = fake.oscillators.length;
    audio.setSiren(0);
    expect(fake.oscillators.length).toBe(oscillatorsBefore);
    audio.setSiren(1);
    expect(fake.oscillators.length).toBeGreaterThan(oscillatorsBefore);
    const sirenGain = fake.gains.filter((gain) => gain.gain.targets.at(-1) === 0.12);
    expect(sirenGain.length).toBeGreaterThan(0);
    audio.setSiren(0);
    expect(fake.gains.some((gain) => gain.gain.targets.at(-1) === 0)).toBe(true);

    audio.update(1 / 60);
    await audio.dispose();
    expect(audio.state).toBe("disposed");
    expect(audio.radio).toBeNull();
  });

  it("throttles the ambience bed and radio schedule to their refresh intervals", async () => {
    const bus = createBus();
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: bus,
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    await audio.unlock();
    const targets = () => fake.gains.reduce((total, gain) => total + gain.gain.targets.length, 0);
    audio.update(1 / 60);
    const afterFirst = targets();
    expect(afterFirst).toBeGreaterThan(0);

    // A second frame inside the interval only refreshes the engine.
    fake.currentTime = AMBIENCE_INTERVAL_SECONDS / 2;
    audio.update(1 / 60);
    const afterSecond = targets();
    expect(afterSecond - afterFirst).toBeLessThan(afterFirst);

    // Once the interval has passed the bed is refreshed again.
    fake.currentTime = AMBIENCE_INTERVAL_SECONDS + 0.01;
    audio.update(1 / 60);
    expect(targets() - afterSecond).toBeGreaterThan(afterSecond - afterFirst);
    expect(RADIO_INTERVAL_SECONDS).toBeGreaterThan(0);
    await audio.dispose();
  });
});
