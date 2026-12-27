import { PerspectiveCamera, Scene } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChunkId,
  ChunkStreamer,
  GameClock,
  RoadEdge,
  TerrainSampler,
  WorldChunk,
} from "../contracts";
import { createLisbonCrowd } from "./lisbon-people";
import { createStreetGround } from "../game/street-ground";

vi.mock("./lisbon-plaza", () => ({ loadPracaPaving: async () => undefined }));
vi.mock("./lisbon-buskers", () => ({
  createBuskers: () => ({ update() {}, obstacles: () => [], nearest: () => undefined, spots: [] }),
}));
vi.mock("./lisbon-belem-life", () => ({
  createBelemLife: () => ({ update() {}, agents: () => [], obstacles: [] }),
}));

beforeEach(() => vi.stubGlobal("location", { href: "http://localhost/" }));

/** Uphill to the east at one in five. */
const terrain: TerrainSampler = {
  getHeightAt: (x) => x * 0.2,
  raycastGround: () => undefined,
};

/** One footpath running east over the line between two tiles at (250, 100). */
function tile(id: ChunkId, from: number, to: number, buildings: unknown[] = []) {
  const path = {
    id: `way/1#${id}`,
    from: `${from}`,
    to: `${to}`,
    points: [from, to].map((x) => ({ x, y: 0, z: 100 })),
    class: "path",
    lanes: 0,
    oneway: "both",
    speedKph: 5,
    layer: 0,
    bridge: false,
    tunnel: false,
  } as unknown as RoadEdge;
  return {
    id,
    bounds: {
      minX: Math.floor(from / 250) * 250,
      maxX: Math.ceil(to / 250) * 250,
      minZ: 0,
      maxZ: 250,
    },
    lod: 0,
    roads: [path],
    buildings,
    props: [],
    landuse: [],
    water: [],
    navData: { nodes: [], links: [] },
  } as unknown as WorldChunk;
}
const wall = {
  id: "way/2",
  tags: {},
  footprint: {
    outer: [
      { x: 150, z: 90 },
      { x: 170, z: 90 },
      { x: 170, z: 110 },
      { x: 150, z: 110 },
    ],
    holes: [],
  },
};

function street(chunks: WorldChunk[], ground = terrain) {
  const loaded = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const streamer = { loaded, onUnload: () => () => {} } as unknown as ChunkStreamer;
  const clock = {
    state: { timeOfDay: 15, elapsedSeconds: 0, weather: { precipitation: 0, fog: 0 } },
  } as unknown as GameClock;
  return createLisbonCrowd(new Scene(), streamer, ground, clock);
}

describe("street crowd", () => {
  const focus = { x: 250, y: 50, z: 100 };
  it("stands on a graded street as soon as its deck streams in", () => {
    let loaded = false;
    const ground = createStreetGround(terrain, {
      deckCount: () => Number(loaded),
      deckSupport: (x) => (loaded ? { height: x * 0.2 + 1.7 } : undefined),
    });
    const crowd = street([tile("0,0", 20, 250), tile("1,0", 250, 480)], ground);
    for (const ready of [false, true, false]) {
      loaded = ready;
      crowd.update(0.05, focus, []);
      const people = [...crowd.people()];
      expect(people.length).toBeGreaterThan(5);
      for (const { x, y } of people) expect(y).toBeCloseTo(x * 0.2 + (ready ? 1.7 : 0), 6);
    }
  });

  it("walks people over the tile line, on the slope, without a jump", () => {
    const crowd = street([tile("0,0", 20, 250), tile("1,0", 250, 480)]);
    const last = new Map<string, number>();
    const crossed = new Set<string>();
    for (let step = 0; step < 6000; step++) {
      crowd.update(0.05, focus, []);
      for (const { state } of crowd.agents()) {
        const { x, y } = state.position;
        expect(y).toBeCloseTo(x * 0.2, 6);
        const before = last.get(state.id);
        if (before !== undefined) {
          expect(Math.abs(x - before)).toBeLessThan(0.25);
          if (before < 250 !== x < 250) crossed.add(state.id);
        }
        last.set(state.id, x);
      }
    }
    expect(crossed.size).toBeGreaterThan(3);
  });

  it("keeps people out of a building that the mapped path runs through", () => {
    const crowd = street([tile("0,0", 20, 250, [wall]), tile("1,0", 250, 480)]);
    crowd.update(0.05, focus, []);
    expect([...crowd.agents()].length).toBeGreaterThan(5);
    for (let step = 0; step < 6000; step++) {
      crowd.update(0.05, focus, []);
      for (const { state } of crowd.agents())
        expect(state.position.x > 150 && state.position.x < 170, state.id).toBe(false);
    }
  });

  it("keeps passers-by off the player on foot", () => {
    const crowd = street([tile("0,0", 20, 250), tile("1,0", 250, 480)]);
    const player = { x: 250, y: 50, z: 100 };
    crowd.update(0.05, focus, []);
    let closest = Infinity;
    let passed = 0;
    for (let step = 0; step < 6000; step++) {
      crowd.update(0.05, focus, [], undefined, [], [], [], [{ position: player, radius: 3 }]);
      if (step < 100) continue;
      for (const { x, z } of crowd.people()) {
        const gap = Math.hypot(x - player.x, z - player.z);
        closest = Math.min(closest, gap);
        if (gap < 2) passed++;
      }
    }
    expect(passed).toBeGreaterThan(20);
    expect(closest).toBeGreaterThan(0.45);
  });

  it("puts the driver of a taken car out on the far side, running", () => {
    const crowd = street([tile("0,0", 20, 250), tile("1,0", 250, 480)]);
    crowd.update(0.05, focus, []);
    const from = { x: 242, y: 48.4, z: 104 };
    const car = {
      state: { position: { x: 240, y: 48, z: 104 }, heading: 0 },
      spec: { halfExtents: { x: 0.9, y: 0.7, z: 2 } },
    } as unknown as Parameters<typeof crowd.putOut>[0];
    expect(crowd.putOut(car, from)).toBe(true);
    const driver = () =>
      [...crowd.agents()].map(({ state }) => state).find(({ id }) => id.startsWith("driver-"))!;
    expect(driver().position).toMatchObject({ x: 238.5, z: 104 });
    expect(driver().position.y).toBeCloseTo(47.7);
    expect(driver().activity).toBe("react");
    for (let step = 0; step < 80; step++) crowd.update(0.05, focus, []);
    const { x, z } = driver().position;
    expect(Math.hypot(x - from.x, z - from.z)).toBeGreaterThan(8);
  });

  it("only adds and removes people where the player cannot see them", () => {
    const crowd = street([tile("0,0", 20, 250), tile("1,0", 250, 480)]);
    const camera = new PerspectiveCamera(60, 1.6, 0.1, 900);
    camera.position.set(250, 52, 104);
    camera.lookAt(120, 24, 100);
    let known: Set<string> | undefined;
    let changes = 0;
    for (let step = 0; step < 8000; step++) {
      crowd.render(focus, 0.05, camera);
      const before = new Map([...crowd.agents()].map(({ state }) => [state.id, state.position]));
      crowd.update(0.05, focus, []);
      const after = new Map([...crowd.agents()].map(({ state }) => [state.id, state.position]));
      if (known)
        for (const [ids, others] of [
          [after, before],
          [before, after],
        ] as const)
          for (const [id, { x }] of ids)
            if (!others.has(id)) {
              changes += 1;
              expect(x > 249 || x < 121, `${id} at ${x}`).toBe(true);
            }
      known ??= new Set(after.keys());
    }
    expect(changes).toBeGreaterThan(0);
  });
});
