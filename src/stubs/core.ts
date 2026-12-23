import type {
  ClockState,
  Entity,
  EntityStore,
  EventBus,
  GameClock,
  GameEvents,
} from "../contracts";

export function createEventBus<Events extends object = GameEvents>(): EventBus<Events> {
  const events = new EventTarget();

  return {
    on(name, listener) {
      const wrapped = (event: Event) => listener((event as CustomEvent<never>).detail);
      events.addEventListener(String(name), wrapped);
      return () => events.removeEventListener(String(name), wrapped);
    },
    emit(name, event) {
      events.dispatchEvent(new CustomEvent(String(name), { detail: event }));
    },
  };
}

export function createEntityStore(events: EventBus): EntityStore {
  const entities = new Map<string, Entity>();

  return {
    add(entity) {
      if (entities.has(entity.id)) throw new Error(`Entity already exists: ${entity.id}`);
      entities.set(entity.id, entity);
      events.emit("entity:add", { id: entity.id });
    },
    get: (id) => entities.get(id),
    remove(id) {
      if (!entities.delete(id)) return false;
      events.emit("entity:remove", { id });
      return true;
    },
    values: () => entities.values(),
  };
}

export function createGameClock(events: EventBus, hoursPerSecond = 1 / 120): GameClock {
  let state: ClockState = {
    day: 1,
    timeOfDay: 15,
    elapsedSeconds: 0,
    weather: { kind: "clear", cloudCover: 0, precipitation: 0, fog: 0 },
  };

  return {
    get state() {
      return state;
    },
    tick(deltaSeconds) {
      const hours = state.timeOfDay + deltaSeconds * hoursPerSecond;
      state = {
        ...state,
        day: state.day + Math.floor(hours / 24),
        timeOfDay: hours % 24,
        elapsedSeconds: state.elapsedSeconds + deltaSeconds,
      };
      events.emit("clock:tick", state);
      return state;
    },
    setTimeOfDay(hour) {
      state = { ...state, timeOfDay: ((hour % 24) + 24) % 24 };
      events.emit("clock:tick", state);
    },
    setElapsedSeconds(seconds) {
      if (!Number.isFinite(seconds)) return;
      state = { ...state, elapsedSeconds: Math.max(0, seconds) };
      events.emit("clock:tick", state);
    },
    setWeather(weather) {
      state = { ...state, weather };
      events.emit("weather:change", weather);
    },
  };
}
