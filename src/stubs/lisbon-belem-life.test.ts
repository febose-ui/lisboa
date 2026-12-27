import { existsSync, readFileSync } from "node:fs";
import { Scene } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chunkIdAt, type TerrainSampler, type WorldChunk } from "../contracts";
import { createEventBus, createGameClock } from "./core";
import { decodeWorldChunk } from "../world/streaming/binary";
import { createBelemLife } from "./lisbon-belem-life";
import { local, promenade, safeFromCars, siteGround, sites } from "./lisbon-belem-life-plan";
import { createPedestrianBatch } from "../ai/peds";
import { createUmbrellas } from "./lisbon-umbrellas";

const terrain: TerrainSampler = { getHeightAt: () => 3, raycastGround: () => undefined };
const empty = {
  id: "-24,4",
  bounds: { minX: -6000, maxX: -5750, minZ: 1000, maxZ: 1250 },
  lod: 0,
  props: [],
  roads: [],
  buildings: [],
} as unknown as WorldChunk;
function host(chunk: WorldChunk) {
  const scene = new Scene(),
    clock = createGameClock(createEventBus()),
    loaded = new Map([[chunk.id, chunk]]);
  const registered = new Set<string>();
  const life = createBelemLife(scene, { loaded }, terrain, clock, new Map(), {
    physics: {
      addStatic(key) {
        registered.add(key);
      },
      removeStatic(key) {
        registered.delete(key);
      },
    },
  });
  return { scene, clock, loaded, life, registered };
}
function enableSigns() {
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }),
    }),
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("Belém pavement and promenade", () => {
  it("rejects water, unavailable terrain, buildings, trees and mapped carriageways", () => {
    const p = sites.cafe,
      widths = new Map([["way/1", 6]]);
    expect(siteGround(empty, terrain, widths, () => true)(p, 0.5)).toBeUndefined();
    expect(
      siteGround(empty, { ...terrain, getHeightAt: () => undefined }, widths)(p, 0.5),
    ).toBeUndefined();
    const props = [{ position: p, tags: { natural: "tree" }, id: "node/1" }];
    expect(siteGround({ ...empty, props }, terrain, widths)(p, 0.3)).toBeUndefined();
    const buildings = [
      {
        id: "way/22",
        tags: {},
        footprint: {
          outer: [
            [-1, -1],
            [-1, 1],
            [1, 1],
            [1, -1],
          ].map(([x, z]) => local(p, 0, x!, z!)),
          holes: [],
        },
      },
    ];
    expect(siteGround({ ...empty, buildings }, terrain, widths)(p, 0.5)).toBeUndefined();
    const road = {
      id: "way/1#3",
      class: "service",
      layer: 0,
      points: [local(p, 0, -12, 3.2), local(p, 0, 12, 3.2)],
    };
    const clear = siteGround({ ...empty, roads: [road] } as unknown as WorldChunk, terrain, widths);
    expect(clear(p, 0.5)).toBeUndefined();
    expect(clear(local(p, 0, 0, -1), 0.5)?.y).toBe(3);
  });
  it("keeps waiting visitors and bicycles clear of rotated cars at street level", () => {
    const hazard = {
      position: { x: 0, y: 0, z: 0 },
      heading: Math.PI / 2,
      halfLength: 2.1,
      halfWidth: 0.89,
      speed: 5,
    };
    expect(safeFromCars({ x: 2.3, y: 0.1, z: 0 }, [hazard])).toBe(false);
    expect(safeFromCars({ x: 0, y: 0, z: 1.75 }, [hazard])).toBe(true);
    expect(safeFromCars({ x: 0, y: 0, z: 1.75 }, [hazard], 1.15)).toBe(false);
    expect(safeFromCars({ x: 0, y: 4, z: 0 }, [hazard])).toBe(true);
  });
  it("queues outside the bakery by day, clears seats at night and releases scenery on unload", () => {
    enableSigns();
    const { clock, life, registered, scene, loaded } = host(empty);
    life.update(1, sites.cafe, []);
    const customers = life.agents().filter((a) => a.state.id.startsWith("belem-cafe"));
    expect(customers.filter((a) => a.pose?.sit)).toHaveLength(4);
    expect(customers.filter((a) => !a.pose?.sit)).toHaveLength(8);
    expect(life.agents().some((actor) => actor.pose?.phone)).toBe(true);
    const umbrellas = createUmbrellas(24);
    const batch = createPedestrianBatch(life, { holdUmbrella: umbrellas.hold });
    umbrellas.begin(1);
    batch.update();
    umbrellas.end();
    expect(umbrellas.object.count).toBeGreaterThan(0);
    expect(umbrellas.object.count).toBeLessThan(life.agents().length);
    batch.dispose();
    expect(registered.size).toBe(2);
    clock.setTimeOfDay(23);
    life.update(0.1, sites.cafe, []);
    expect(life.agents().some((a) => a.state.id.startsWith("belem-cafe"))).toBe(false);
    expect(life.agents().some((a) => a.state.id.startsWith("belem-stop"))).toBe(true);
    loaded.clear();
    life.update(1, sites.cafe, []);
    expect(registered.size).toBe(0);
    expect(scene.children).toHaveLength(0);
    expect(life.obstacles).toHaveLength(0);
  });
  const chunkPath = (id: string) => "public/lisbon/chunks/" + id.replace(",", "_") + ".l0.bin";
  const available = Object.values(sites).every((p) => existsSync(chunkPath(chunkIdAt(p))));
  it.skipIf(!available)(
    "retains both sites and continuous mapped sport paths in the current OSM tiles",
    () => {
      enableSigns();
      const chunkAt = (p: typeof sites.cafe) =>
        decodeWorldChunk(readFileSync(chunkPath(chunkIdAt(p))));
      const pavement = chunkAt(sites.cafe),
        shore = chunkAt(sites.shore);
      const { life } = host(pavement);
      life.update(1, sites.cafe, []);
      expect(life.agents().filter((a) => a.state.id.startsWith("belem-cafe"))).toHaveLength(12);
      expect(life.agents().filter((a) => a.state.id.startsWith("belem-stop"))).toHaveLength(7);
      for (const obstacle of life.obstacles)
        expect(siteGround(pavement, terrain, new Map())(obstacle.position, 0)).toBeDefined();
      for (const way of ["way/591788019", "way/181368967"]) {
        const route = promenade(shore, way)!;
        expect(route.length).toBeGreaterThan(100);
        const clear = siteGround(shore, terrain, new Map());
        for (let d = 0; d < route.length * 2; d += 2)
          expect(clear(route.sample(d), 0.48)).toBeDefined();
        expect(route.sample(route.length * 2)).toEqual(route.sample(0));
      }
      const garden = host(shore);
      garden.life.update(1, sites.shore, []);
      expect(garden.life.agents()).toHaveLength(7);
      const p = garden.life.agents()[0]!.state.position;
      garden.life.update(0.5, sites.shore, []);
      expect(garden.life.agents()[0]!.state.position).not.toEqual(p);
    },
  );
});
