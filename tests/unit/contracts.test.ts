import Ajv from "ajv";
import proj4 from "proj4";
import { describe, expect, it, vi } from "vitest";
import {
  chunkBounds,
  chunkIdAt,
  CRS,
  MISSION_OBJECTIVE_TYPES,
  ORIGIN,
  ORIGIN_UTM,
} from "../../src/contracts";
import type { Mission } from "../../src/contracts";
import schema from "../../src/contracts/mission.schema.json";
import { createPedestrianSystem } from "../../src/ai/peds";
import { createPlayer, createVehicleSystem } from "../../src/stubs/actors";
import { createEntityStore, createEventBus, createGameClock } from "../../src/stubs/core";
import { createGameplaySystem } from "../../src/gameplay/runtime";
import { createChunkStreamer } from "../../src/stubs/world";
import { createRoadGraph } from "../../src/world/roads";

const start = { x: 120, y: 0, z: 110 };
const label = { "pt-PT": "Passeio", en: "Walk" };
const mission: Mission = {
  schemaVersion: 1,
  id: "smoke",
  title: label,
  description: label,
  rewardEur: 20,
  objectives: [{ id: "start", type: "reach", label, position: start, radiusM: 4 }],
};

describe("shared data", () => {
  it("uses UTM 29N and an east/south chunk grid with negative and half-open bounds", () => {
    proj4.defs(CRS, "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs");
    const [easting, northing] = proj4("EPSG:4326", CRS, [ORIGIN.longitude, ORIGIN.latitude]);
    expect(easting).toBeCloseTo(ORIGIN_UTM.easting, 3);
    expect(northing).toBeCloseTo(ORIGIN_UTM.northing, 3);
    expect(chunkIdAt({ x: -0.01, z: 250 })).toBe("-1,1");
    expect(chunkBounds(-1, 1)).toEqual({ minX: -250, maxX: 0, minZ: 250, maxZ: 500 });
  });

  it("validates the mission data and rejects invalid geometry", () => {
    const validate = new Ajv().compile(schema);
    expect(schema.definitions.objective.properties.type.enum).toEqual(MISSION_OBJECTIVE_TYPES);
    expect(validate(mission)).toBe(true);
    expect(validate({ ...mission, objectives: [{ ...mission.objectives[0], radiusM: 0 }] })).toBe(
      false,
    );
  });
});

describe("Runtime and fixture contracts", () => {
  it("notifies listeners on entity changes and supports unsubscribing", () => {
    const bus = createEventBus();
    const entities = createEntityStore(bus);
    const listener = vi.fn();
    const unsubscribe = bus.on("entity:add", listener);
    const entity = { id: "one", components: new Map() };
    entities.add(entity);
    expect(entities.get("one")).toBe(entity);
    expect(listener).toHaveBeenCalledWith({ id: "one" });
    unsubscribe();
    entities.add({ ...entity, id: "two" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(entities.remove("one")).toBe(true);
  });

  it("advances the clock across midnight and broadcasts weather", () => {
    const bus = createEventBus();
    const clock = createGameClock(bus, 1);
    const weatherChange = vi.fn();
    bus.on("weather:change", weatherChange);
    clock.setTimeOfDay(23);
    expect(clock.tick(2)).toMatchObject({ day: 2, timeOfDay: 1, elapsedSeconds: 2 });
    const weather = { kind: "rain", cloudCover: 1, precipitation: 0.6, fog: 0.1 } as const;
    clock.setWeather(weather);
    expect(clock.state.weather).toEqual(weather);
    expect(weatherChange).toHaveBeenCalledWith(weather);
  });

  it("streams a fixture, samples and raycasts its ground, and unloads it", async () => {
    const streamer = createChunkStreamer(createEventBus());
    const loaded = vi.fn();
    const unloaded = vi.fn();
    streamer.onLoad(loaded);
    streamer.onUnload(unloaded);
    expect(streamer.getHeightAt(120, 110)).toBeUndefined();
    await streamer.update(start);
    await streamer.update(start);
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(streamer.getHeightAt(120, 110)).toBe(0);
    expect(streamer.raycastGround({ ...start, y: 10 }, { x: 0, y: -2, z: 0 }, 10)).toMatchObject({
      position: start,
      distance: 10,
      chunkId: "0,0",
    });
    expect(streamer.raycastGround({ ...start, y: 10 }, { x: 0, y: -1, z: 0 }, 9)).toBeUndefined();
    streamer.dispose();
    expect(unloaded).toHaveBeenCalledTimes(1);
    await streamer.update(start);
    expect(streamer.loaded.size).toBe(0);
  });

  it("exposes a bidirectional road and a distance-limited nearest-node lookup", async () => {
    const streamer = createChunkStreamer(createEventBus());
    await streamer.update(start);
    const edge = streamer.loaded.get("0,0")!.roads[0]!;
    const roads = createRoadGraph({
      nodes: [
        { id: edge.from, position: edge.points[0]! },
        { id: edge.to, position: edge.points.at(-1)! },
      ],
      edges: [edge],
      junctions: [],
      trafficLights: [],
    });
    streamer.dispose();
    expect(roads.outgoing("stub:west")).toEqual(roads.outgoing("stub:east"));
    expect(roads.outgoing("missing")).toEqual([]);
    expect(roads.nearestNode({ x: 10, z: 110 }, 10)?.id).toBe("stub:west");
    expect(roads.nearestNode({ x: 10, z: 110 }, 9)).toBeUndefined();
  });

  it("walks, enters, drives, and exits a demo vehicle", () => {
    const bus = createEventBus();
    const player = createPlayer(bus, start, 0);
    player.setInputs({
      forward: 1,
      right: 0,
      lookX: 0,
      lookY: 0,
      sprint: false,
      jump: false,
      interact: false,
    });
    player.step(1);
    expect(player.state.position.z).toBeLessThan(start.z);
    const vehicles = createVehicleSystem(bus);
    const car = vehicles.spawn({ id: "demo", type: "hatchback", position: start, heading: 0 });
    expect(car.enter("player")).toBe(true);
    expect(car.enter("second")).toBe(false);
    car.setInputs({ throttle: 1, steering: 0, brake: 0, handbrake: false, horn: false });
    car.step(0.1);
    expect(car.state.position.z).toBeLessThan(start.z);
    expect(car.exit("second")).toBeUndefined();
    expect(car.exit("player")).toBeDefined();
    expect(vehicles.despawn("demo")).toBe(true);
  });

  it("moves pedestrian fixtures and reacts to a nearby actor", () => {
    const pedestrians = createPedestrianSystem({
      walkSpeedMps: 1.4,
      navData: {
        nodes: [
          { id: "start", position: start },
          { id: "end", position: { ...start, x: start.x + 2 } },
        ],
        links: [{ from: "start", to: "end" }],
      },
    });
    const pedestrian = pedestrians.spawn({ id: "one", position: start, heading: 0 });
    pedestrian.setDestination({ ...start, x: start.x + 2 });
    pedestrian.step(1);
    expect(pedestrian.state.position.x).toBeCloseTo(start.x + 1.4);
    pedestrian.reactTo(start);
    expect(pedestrian.state.activity).toBe("react");
    expect(pedestrians.despawn("one")).toBe(true);
  });

  it("completes ordered mission objectives and publishes state", () => {
    const events = createEventBus();
    const system = createGameplaySystem({ events, missions: [mission] });
    const changed = vi.fn();
    events.on("mission:change", changed);
    expect(system.start(mission)).toBe(true);
    expect(system.completeObjective("wrong")).toBe(false);
    expect(system.completeObjective("start")).toBe(true);
    expect(system.state).toEqual({ status: "completed", missionId: "smoke" });
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
