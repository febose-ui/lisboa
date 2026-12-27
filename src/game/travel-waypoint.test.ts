import { BoxGeometry, Scene } from "three";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChunkId, ChunkStreamer, RoadEdge, Vec2, WorldChunk } from "../contracts";
import { createStreetPhysics } from "../stubs/lisbon-motion";
import { buildDomJoseStatue, DOM_JOSE_STATUE } from "../stubs/lisbon-statue";
import { initRapier } from "../vehicles/test-support";
import { bridgeAlignment } from "../world/landmarks/lisbon/bridge";
import { createLisbonLandmarkSet } from "../world/landmarks/lisbon/registry";
import * as sculpts from "../world/landmarks/lisbon/sculpts";
import { travelLanding } from "./ground-landing";
import type { GameRuntime } from "./runtime";
import { createTravel } from "./travel";

vi.mock("./travel-reveal", () => ({
  coverTravel: () => ({ reveal: async () => {}, cancel: () => {} }),
}));

const car = { x: 0.84, y: 0.32, z: 1.86 };
let rapier: typeof import("@dimforge/rapier3d");
beforeAll(async () => {
  rapier = (await initRapier()) as unknown as typeof rapier;
});
beforeEach(() => {
  vi.spyOn(sculpts, "loadSculpts").mockResolvedValue(undefined);
});

function tile(id: ChunkId, options: Partial<Pick<WorldChunk, "roads" | "water">> = {}) {
  const [minX, minZ] = id.split(",").map((n) => Number(n) * 250) as [number, number];
  const bounds = { minX, minZ, maxX: minX + 250, maxZ: minZ + 250 };
  return { id, bounds, buildings: [], roads: [], water: [], ...options } as unknown as WorldChunk;
}
function street(points: readonly Vec2[], tags: Partial<RoadEdge> = {}): RoadEdge {
  return {
    id: "way/1",
    class: "residential",
    layer: 0,
    bridge: false,
    tunnel: false,
    points: points.map((p) => ({ ...p, y: 0 })),
    ...tags,
  } as RoadEdge;
}
const whole = (minX: number, minZ: number) => [
  { x: minX, z: minZ },
  { x: minX + 250, z: minZ },
  { x: minX + 250, z: minZ + 250 },
  { x: minX, z: minZ + 250 },
];

/** A few streamed tiles and the game handles a trip touches. */
function city(tiles: readonly WorldChunk[], ground: number, start = { x: 5, y: 3, z: 5 }) {
  const loaded = new Map<ChunkId, WorldChunk>();
  const all = new Map(tiles.map((chunk) => [chunk.id, chunk]));
  const at = (p: Vec2): ChunkId => `${Math.floor(p.x / 250)},${Math.floor(p.z / 250)}`;
  const streamer = {
    loaded,
    update: vi.fn(async (focus: Vec2) => {
      loaded.clear();
      const chunk = all.get(at(focus));
      if (chunk) loaded.set(chunk.id, chunk);
    }),
    getHeightAt: (x: number, z: number) => (loaded.has(at({ x, z })) ? ground : undefined),
  } as unknown as ChunkStreamer;
  const state = { position: start, heading: 0 };
  const runtime = {
    streamer,
    terrain: streamer,
    game: { dataset: {} },
    tr: (en: string) => en,
    flash: vi.fn(),
    world: {
      environment: { state: { waterLevel: 0.35 } },
      details: { updateVegetation: () => {} },
      visitStreetProps: () => {},
    },
    player: {
      state,
      teleport: vi.fn((position: typeof start, heading: number) =>
        Object.assign(state, { position, heading }),
      ),
    },
    play: {
      travelling: false,
      lastStreamFocus: start,
      vehicle: { state: { driverId: undefined, position: start } },
      motor: { spec: { halfExtents: car, rideHeight: 0.5 }, reset: vi.fn() },
    },
    roadMap: {
      waypoint: { position: { x: 0, z: 0 }, heading: 0 },
      close: vi.fn(),
      clearWaypoint: vi.fn(),
    },
    missions: { wanted: { level: 0 } },
  };
  return { runtime: runtime as typeof runtime & GameRuntime, loaded, at };
}

describe("where a trip lands", () => {
  it("lands beside the D. José statue even before the tile's first physics step", () => {
    const { runtime, loaded } = city([], 3);
    loaded.set("0,0", tile("0,0"));
    const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
    const contacts = createStreetPhysics(rapier, physics);
    const statue = buildDomJoseStatue(3);
    const ground = new BoxGeometry(100, 1, 100).translate(0, 2.5, 0);
    try {
      contacts.add("0,0", ground, 36, undefined, [statue.solid]);
      Object.assign(runtime, { contacts });
      const { centre } = DOM_JOSE_STATUE;
      for (const driving of [false, true]) {
        const { position } = travelLanding(runtime, centre, 0, driving)!;
        expect(Math.hypot(position.x - centre.x, position.z - centre.z)).toBeGreaterThan(6);
      }
    } finally {
      physics.free();
      statue.dispose();
      ground.dispose();
    }
  });

  it("puts the player and the car on the 25 de Abril deck, not in the Tagus below", () => {
    const alignment = bridgeAlignment();
    const { position: centre, tangent, normal } = alignment.frame(alignment.length * 0.5);
    // The middle of the southbound carriageway, clear of the central barrier.
    const position = { ...centre, x: centre.x + normal.x * 6, z: centre.z + normal.z * 6 };
    const { runtime, loaded, at } = city([], -8);
    const id = at(position);
    const [x, z] = id.split(",").map((n) => Number(n) * 250) as [number, number];
    loaded.set(
      id,
      tile(id, {
        water: [
          { id: "tagus", tags: {}, footprint: { outer: whole(x, z), holes: [] } },
        ] as unknown as WorldChunk["water"],
      }),
    );
    const physics = new rapier.World({ x: 0, y: -9.81, z: 0 });
    const contacts = createStreetPhysics(rapier, physics);
    const landmarks = createLisbonLandmarkSet(
      new Scene(),
      runtime.terrain,
      runtime.streamer,
      contacts,
    );
    Object.assign(runtime, { contacts, landmarks });
    try {
      const heading = Math.atan2(-tangent.x, -tangent.z);
      const foot = travelLanding(runtime, position, heading, false)!;
      expect(Math.abs(foot.position.y - position.y)).toBeLessThan(0.5);
      const drive = travelLanding(runtime, position, heading, true)!;
      expect(Math.abs(drive.position.y - position.y)).toBeLessThan(0.5);
      const side = car.x + 1.6;
      const parked = travelLanding(
        runtime,
        {
          x: foot.position.x + Math.cos(heading) * side,
          z: foot.position.z - Math.sin(heading) * side,
        },
        heading,
        true,
        foot.position,
      )!;
      expect(Math.abs(parked.position.y - foot.position.y)).toBeLessThan(0.5);
    } finally {
      landmarks.dispose();
      physics.free();
    }
  });

  it("never stops on the riverbed when a street is in reach", () => {
    const river = [
      { x: -40, z: 0 },
      { x: 250, z: 0 },
      { x: 250, z: 250 },
      { x: -40, z: 250 },
    ];
    const quay = street([
      { x: 0, z: -90 },
      { x: 200, z: -90 },
    ]);
    const { runtime, loaded } = city([], -2);
    const water = [
      { id: "tagus", tags: {}, footprint: { outer: river, holes: [] } },
    ] as unknown as WorldChunk["water"];
    loaded.set("0,0", tile("0,0", { water }));
    loaded.set("0,-1", tile("0,-1", { roads: [quay] }));
    for (const vehicle of [false, true]) {
      const landing = travelLanding(runtime, { x: 90, z: 40 }, 0, vehicle)!;
      expect(landing.snapped).toBe(true);
      expect(landing.position.z).toBe(-90);
    }
  });

  it("puts a walker on the riverside path and a car on the street behind it", () => {
    const { runtime, loaded } = city([], -2);
    const outer = whole(0, 0);
    const water = [{ id: "tagus", tags: {}, footprint: { outer, holes: [] } }];
    const along = (z: number, tags: Partial<RoadEdge>) =>
      street(
        [0, 200].map((x) => ({ x, z })),
        tags,
      );
    const roads = [along(-20, { id: "way/2", class: "path" }), along(-90, {})];
    loaded.set("0,0", tile("0,0", { water } as unknown as Pick<WorldChunk, "water">));
    loaded.set("0,-1", tile("0,-1", { roads }));
    const spot = { x: 90, z: 40 };
    expect(travelLanding(runtime, spot, 0, false)!.position.z).toBe(-20);
    expect(travelLanding(runtime, spot, 0, true)!.position.z).toBe(-90);
  });

  it("stays on the street where a bridge passes over it", () => {
    const { runtime, loaded } = city([], 4);
    loaded.set(
      "0,0",
      tile("0,0", {
        roads: [
          street([
            { x: 100, z: 20 },
            { x: 100, z: 200 },
          ]),
        ],
      }),
    );
    const contacts = {
      deckSupport: (_x: number, _z: number, feet: number, drop: number) =>
        feet + 0.45 >= 14 && feet - drop <= 14 ? { height: 14 } : undefined,
      overlapsLandmark: () => false,
    };
    Object.assign(runtime, { contacts });
    expect(travelLanding(runtime, { x: 101, z: 90 }, 0, true)!.position.y).toBe(4);
    expect(travelLanding(runtime, { x: 160, z: 90 }, 0, true)!.position.y).toBe(14);
  });

  it("lands on the bridge when the waypoint is one of its own corners", () => {
    const { runtime, loaded } = city([], 4);
    const crossing = { x: 100, z: 90 };
    const below = street([
      { x: 100, z: 20 },
      { x: 100, z: 200 },
    ]);
    const bridge = street([{ x: 20, z: 90 }, crossing], { id: "way/2", bridge: true, layer: 1 });
    loaded.set("0,0", tile("0,0", { roads: [below, bridge] }));
    const contacts = {
      deckSupport: (_x: number, _z: number, feet: number, drop: number) =>
        feet + 0.45 >= 8.6 && feet - drop <= 8.6 ? { height: 8.6 } : undefined,
      overlapsLandmark: () => false,
    };
    Object.assign(runtime, { contacts });
    expect(travelLanding(runtime, crossing, 0, true)!.position.y).toBe(8.6);
    expect(travelLanding(runtime, { x: 100, z: 60 }, 0, true)!.position.y).toBe(4);
  });

  it("does not entomb a walker in a monument's hollow plinth", () => {
    const { runtime, loaded } = city([], 4);
    loaded.set("0,0", tile("0,0"));
    const landmarks = {
      refresh: () => {},
      encloses: ({ x, y, z }: { x: number; y: number; z: number }) =>
        Math.hypot(x - 100, z - 90) < 4 && y < 12,
    };
    Object.assign(runtime, { landmarks });
    const { position } = travelLanding(runtime, { x: 100, z: 90 }, 0, false)!;
    expect(Math.hypot(position.x - 100, position.z - 90)).toBeGreaterThan(4);
  });

  it("turns away from a building corner that would stand in the car", () => {
    const { runtime, loaded } = city([], 4);
    const chunk = tile("0,0");
    const corner = [
      { x: 101, z: 87.6 },
      { x: 110, z: 87.6 },
      { x: 110, z: 80 },
      { x: 101, z: 80 },
    ];
    const buildings = [{ id: "way/3", tags: {}, footprint: { outer: corner, holes: [] } }];
    loaded.set("0,0", { ...chunk, buildings });
    const spot = { x: 100.2, z: 89.4 };
    expect(travelLanding(runtime, spot, 0, false)!.snapped).toBe(false);
    const landed = travelLanding(runtime, spot, 0, true)!;
    expect(landed.snapped).toBe(true);
    const nose = landed.position.z - 1.86;
    expect(landed.position.x + 0.84 < 101 || nose > 87.6).toBe(true);
  });
});

describe("a trip that is refused", () => {
  it("brings back the street under the player before the simulation resumes", async () => {
    const { runtime, loaded } = city([tile("0,0")], 3);
    runtime.roadMap!.waypoint!.position.x = 5000;
    await createTravel(runtime).travelToWaypoint();
    expect(runtime.play.travelling).toBe(false);
    expect([...loaded.keys()]).toEqual(["0,0"]);
    expect(runtime.player.teleport).not.toHaveBeenCalled();
    expect(runtime.flash).toHaveBeenLastCalledWith("No clear ground at the waypoint");
    const { restoreMissionCheckpoint } = createTravel(runtime);
    const position = { x: 5000, y: 0, z: 0 };
    expect(await restoreMissionCheckpoint({ mode: "walk", position, heading: 0 })).toBe(false);
    expect([...loaded.keys()]).toEqual(["0,0"]);
  });

  it("does not leave a pursuit or a moving tram", async () => {
    const { runtime } = city([tile("0,0")], 3);
    const { travelToWaypoint } = createTravel(runtime);
    Object.assign(runtime.missions!.wanted, { level: 2 });
    await travelToWaypoint();
    expect(runtime.flash).toHaveBeenLastCalledWith("Lose the police before travelling");
    Object.assign(runtime.missions!.wanted, { level: 0 });
    Object.assign(runtime.play, { ride: {} });
    await travelToWaypoint();
    expect(runtime.flash).toHaveBeenLastCalledWith("Get off at a stop before travelling");
    expect(runtime.streamer.update).not.toHaveBeenCalled();
    Object.assign(runtime.play, { ride: undefined });
    await travelToWaypoint();
    expect(runtime.streamer.update).toHaveBeenCalledOnce();
    expect(runtime.player.teleport).toHaveBeenCalledOnce();
  });

  it("still lets a mission put a wanted player back at its checkpoint", async () => {
    const { runtime } = city([tile("0,0")], 3);
    Object.assign(runtime.missions!.wanted, { level: 3 });
    const { restoreMissionCheckpoint } = createTravel(runtime);
    const position = { x: 60, y: 3, z: 60 };
    expect(await restoreMissionCheckpoint({ mode: "walk", position, heading: 0 })).toBe(true);
    expect(runtime.player.teleport).toHaveBeenCalledWith(position, 0);
  });
});
