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
import { ambienceLayerMixes, layerMix } from "./ambience-plan";
import { precipitationOf } from "./ambience-plan";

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

  it("ignores another character entering or parking the player's car", async () => {
    const bus = createBus();
    const audio = createAudioSystem({ events: bus, gestureTarget: null, autoUnlock: false });
    bus.emit("vehicle:enter", { actorId: "player", vehicleId: "car" });
    expect(audio.isInVehicle).toBe(true);
    bus.emit("vehicle:exit", { actorId: "other", vehicleId: "car" });
    expect(audio.isInVehicle).toBe(true);
    bus.emit("vehicle:enter", { actorId: "other", vehicleId: "car" });
    bus.emit("vehicle:exit", { actorId: "player", vehicleId: "car" });
    expect(audio.isInVehicle).toBe(false);
    bus.emit("vehicle:enter", { actorId: "other", vehicleId: "taxi" });
    expect(audio.isInVehicle).toBe(false);
    audio.setVehicle({ ...car, driverId: "other" });
    expect(audio.isInVehicle).toBe(false);
    audio.setVehicle({ ...car, driverId: "player" });
    expect(audio.isInVehicle).toBe(true);
    await audio.dispose();
  });

  it("plays a rain cue and raises the rain bed when the Rain preset has zero precipitation", async () => {
    const bus = createBus();
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: bus,
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    await audio.unlock();
    audio.update(1 / 60);
    const sourcesBefore = fake.sources.length;
    const preset = { kind: "rain", cloudCover: 0.9, precipitation: 0, fog: 0.2 } as const;
    expect(precipitationOf(preset)).toBeCloseTo(0.78);
    bus.emit("weather:change", preset);
    // Advance past the ambience refresh interval so the weather cue runs.
    fake.currentTime = 0.5;
    audio.update(1 / 60);
    expect(fake.sources.length).toBeGreaterThan(sourcesBefore);
    expect(
      layerMix(
        ambienceLayerMixes({
          timeOfDay: 12,
          weather: preset,
          inVehicle: false,
          listener: position,
        }),
        "rain",
      ),
    ).toBeGreaterThan(0.4);
    await audio.dispose();
  });

  it("fades the siren out and disposes it when the chase stops, and pans toward a patrol car", async () => {
    const bus = createBus();
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: bus,
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    await audio.unlock();
    bus.emit("player:move", { position: { x: 0, y: 0, z: 0 }, heading: 0 });
    bus.emit("vehicle:state", {
      ...car,
      id: "patrol",
      type: "police",
      position: { x: 12, y: 0, z: 0 },
    });
    audio.update(1 / 60);
    audio.setSiren(1);
    expect(fake.panners.at(-1)?.pan.targets.at(-1)).toBeCloseTo(1);
    const before = fake.oscillators.length;
    audio.setSiren(0);
    expect(fake.gains.some((gain) => gain.gain.targets.at(-1) === 0)).toBe(true);
    audio.setSiren(0.8);
    expect(fake.oscillators.length).toBeGreaterThan(before);
    await audio.dispose();
  });

  it("uses the car's position and heading for spatial one-shots while driving", async () => {
    const bus = createBus();
    const fake = new FakeAudioContext();
    const audio = createAudioSystem({
      events: bus,
      gestureTarget: null,
      autoUnlock: false,
      contextFactory: () => fake as unknown as AudioContext,
    });
    await audio.unlock();
    const driver: VehicleState = {
      ...car,
      id: "player-car",
      position: { x: 100, y: 0, z: 0 },
      heading: Math.PI / 2,
      driverId: "player",
    };
    bus.emit("vehicle:enter", { actorId: "player", vehicleId: "player-car" });
    bus.emit("vehicle:state", driver);
    // Right of a car facing -X (heading π/2) is -Z, so a bell 10 m ahead at x=90
    // is centred while one at z=-10 pans fully right.
    const pannersBefore = fake.panners.length;
    audio.bell({ x: 90, y: 0, z: 0 });
    const centred = fake.panners[Math.max(pannersBefore, fake.panners.length - 1)];
    expect(centred?.pan.value).toBeCloseTo(0, 3);
    const afterCentre = fake.panners.length;
    audio.crash({ x: 100, y: 0, z: -10 }, 0.5);
    const right = fake.panners[afterCentre];
    expect(right?.pan.value).toBeCloseTo(1, 3);
    // A gunshot 10 m behind (x=110) is still centred in stereo but louder than at 500 m.
    const stack = audio as unknown as {
      worldPan: (p: Vec3) => { pan: number; distance: number };
    };
    expect(stack.worldPan({ x: 110, y: 0, z: 0 })).toMatchObject({ pan: expect.closeTo(0, 5) });
    expect(stack.worldPan({ x: 100, y: 0, z: 10 }).distance).toBeCloseTo(10, 4);
    expect(stack.worldPan({ x: 100, y: 0, z: -10 }).pan).toBeCloseTo(1, 5);
    await audio.dispose();
  });
});
