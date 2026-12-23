import { describe, expect, it, vi } from "vitest";
import { createEntityStore, createEventBus, createGameClock } from "./core";

describe("core coverage", () => {
  it("delivers events to subscribers and stops after unsubscribe", () => {
    const bus = createEventBus();
    const listener = vi.fn();
    const off = bus.on("clock:tick", listener);
    const state = {
      day: 1,
      timeOfDay: 12,
      elapsedSeconds: 0,
      weather: { kind: "clear" as const, cloudCover: 0, precipitation: 0, fog: 0 },
    };
    bus.emit("clock:tick", state);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(state);
    off();
    bus.emit("clock:tick", state);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("rejects duplicate entities, removes known ones and emits lifecycle events", () => {
    const bus = createEventBus();
    const added = vi.fn();
    const removed = vi.fn();
    bus.on("entity:add", added);
    bus.on("entity:remove", removed);
    const store = createEntityStore(bus);
    const entity = {
      id: "p1",
      kind: "player",
      position: { x: 0, y: 0, z: 0 },
      heading: 0,
    } as never;
    store.add(entity);
    expect(added).toHaveBeenCalledWith({ id: "p1" });
    expect(store.get("p1")).toBe(entity);
    expect([...store.values()]).toEqual([entity]);
    expect(() => store.add(entity)).toThrow("Entity already exists: p1");
    expect(store.remove("p1")).toBe(true);
    expect(removed).toHaveBeenCalledWith({ id: "p1" });
    expect(store.remove("p1")).toBe(false);
    expect(store.get("p1")).toBeUndefined();
  });

  it("rolls the clock into the next day and normalises set times", () => {
    const bus = createEventBus();
    const ticks = vi.fn();
    bus.on("clock:tick", ticks);
    const clock = createGameClock(bus, 1);
    expect(clock.state).toEqual({
      day: 1,
      timeOfDay: 15,
      elapsedSeconds: 0,
      weather: { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 },
    });
    const next = clock.tick(10);
    expect(next.day).toBe(2);
    expect(next.timeOfDay).toBe(1);
    expect(next.elapsedSeconds).toBe(10);
    expect(ticks).toHaveBeenCalledTimes(1);

    clock.setTimeOfDay(25);
    expect(clock.state.timeOfDay).toBe(1);
    clock.setTimeOfDay(-1);
    expect(clock.state.timeOfDay).toBe(23);
    expect(clock.state.day).toBe(2);

    const weather = { kind: "rain" as const, cloudCover: 0.8, precipitation: 0.6, fog: 0.2 };
    clock.setWeather(weather);
    expect(clock.state.weather).toEqual(weather);
  });
});
