import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MeshBasicMaterial, Scene } from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ChunkLoader, Vec2, WorldChunk } from "../contracts";
import { createStreetGround } from "../game/street-ground";
import { createVehicleSystem } from "../vehicles";
import { initRapier } from "../vehicles/test-support";
import { buildChunkBuildings } from "../world/buildings";
import { geoToLocal } from "../world/geo";
import { prepareLandmarkChunk } from "../world/landmarks/lisbon/registry";
import { buildRoadMeshes } from "../world/roads";
import { createChunkStreamer } from "../world/streaming";
import { decodeWorldChunk } from "../world/streaming/binary";
import { parseChunkManifest, resolveManifestAsset } from "../world/streaming/manifest";
import { buildTerrainMesh, createTerrainSampler } from "../world/terrain";
import { parseRoadworks, type Roadworks } from "../world/terrain/roadworks";
import { createEventBus, createGameClock } from "./core";
import { prepareLisbonLandmarkChunk } from "./lisbon-landmarks";
import { createStreetPhysics } from "./lisbon-motion";
import { gradeChunk } from "./lisbon-roadworks";
import { createLisbonTraffic } from "./lisbon-traffic";

const root = new URL("../../public/lisbon/", import.meta.url);
const hasCity = existsSync(new URL("manifest.json", root));
const STEP = 1 / 60;
const plain = new MeshBasicMaterial();
const seconds = Number(process.env.LISBOA_TRAFFIC_SECONDS ?? 40);
const seeds = Number(process.env.LISBOA_TRAFFIC_SEEDS ?? 1);
const only = process.env.LISBOA_TRAFFIC_PLACES?.split(",");

const PLACES: Readonly<Record<string, Vec2>> = {
  alfama: { x: 565, z: -430 },
  baixa: { x: -87, z: -320 },
  chiado: geoToLocal(38.7107, -9.1424),
  calhariz: geoToLocal(38.7106, -9.1468),
  gloria: geoToLocal(38.7155, -9.1432),
  restauradores: geoToLocal(38.7158, -9.1415),
  avenida: geoToLocal(38.7205, -9.1462),
  graca: { x: 479, z: -1096 },
  belem: geoToLocal(38.6972, -9.2035),
  alcantara: geoToLocal(38.7045, -9.1763),
  monsanto: geoToLocal(38.7255, -9.1885),
  alfragide: geoToLocal(38.7335, -9.2175),
};

type City = Awaited<ReturnType<typeof openCity>>;

async function openCity() {
  const manifest = parseChunkManifest(
    JSON.parse(readFileSync(new URL("manifest.json", root), "utf8")),
  );
  const metadata = JSON.parse(readFileSync(new URL("road-metadata.json", root), "utf8")) as {
    restrictedWays: string[];
    gradeCheckedElevatedWays: string[];
    mappedWidths?: [string, number][];
    directionalLanes?: [string, { forward: number; reverse: number }][];
    signals?: Record<string, readonly Vec2[]>;
  };
  const graded = new URL("roadworks.bin", root);
  const roadworks: Roadworks | undefined = existsSync(graded)
    ? await parseRoadworks(new Uint8Array(readFileSync(graded)))
    : undefined;
  const loader: ChunkLoader = async (entry, lod) => {
    const asset = resolveManifestAsset(entry, lod)!;
    const chunk = decodeWorldChunk(new Uint8Array(readFileSync(new URL(asset.url, root))));
    return prepareLandmarkChunk(gradeChunk(prepareLisbonLandmarkChunk(chunk), roadworks));
  };
  return { manifest, metadata, loader, rapier: await initRapier() };
}

interface Tally {
  stalled: number;
  jammed: number;
  overturned: number;
  grounded: number;
  damaged: number;
  cars: number;
  population: number;
  notes: string[];
  times: number[];
  first: number;
}

async function replay(city: City, focus: Vec2, seed: number): Promise<Tally> {
  const { manifest, metadata, loader } = city;
  const rapier = city.rapier as unknown as typeof import("@dimforge/rapier3d");
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const contacts = createStreetPhysics(rapier, world);
  const streamer = createChunkStreamer({
    manifest,
    loader,
    viewDistance: 700,
    unloadDistance: 900,
    lod0Distance: 420,
  });
  const terrain = createTerrainSampler(streamer.loaded);
  const mappedWidths = new Map(metadata.mappedWidths);
  const elevated = new Set(metadata.gradeCheckedElevatedWays);
  streamer.onLoad((chunk: WorldChunk) => {
    const ground = buildTerrainMesh(chunk, plain, { lod: 0, skirt: 2.5, meshedRoads: true });
    const roads = chunk.roads.length
      ? buildRoadMeshes(chunk, {
          terrain,
          markings: false,
          junctionMarkings: false,
          useSerializedBridgeProfile: true,
          gradeCheckedElevatedWays: elevated,
          mappedWidths,
          kerbs: false,
          sampleStep: chunk.lod === 0 ? 6 : 12,
        })
      : undefined;
    const buildings = chunk.buildings.length
      ? buildChunkBuildings(chunk, plain, { sampler: terrain, skipSeamWalls: false })
      : undefined;
    const { rows, columns } = chunk.terrain.heightmap;
    contacts.add(
      chunk.id,
      ground.geometry,
      (rows - 1) * (columns - 1) * 6,
      buildings?.geometry,
      [],
      roads?.elevatedDriveSurface,
    );
  });
  await streamer.update(focus);
  await streamer.whenIdle();
  world.timestep = STEP;
  world.step();
  const street = createStreetGround(terrain, contacts);
  const events = createEventBus();
  const clock = createGameClock(events);
  clock.setTimeOfDay(16);
  const vehicles = createVehicleSystem({ world, physics: rapier });
  const traffic = createLisbonTraffic(
    new Scene(),
    streamer,
    street,
    vehicles,
    clock,
    new Set(metadata.restrictedWays),
    new Map(metadata.directionalLanes),
    metadata.signals,
    false,
    undefined,
    undefined,
    contacts.laneOpen,
    seed,
  );
  const tally: Tally = {
    stalled: 0,
    jammed: 0,
    overturned: 0,
    grounded: 0,
    damaged: 0,
    cars: 0,
    population: 0,
    notes: [],
    times: [],
    first: 0,
  };
  const held = new Map<string, number>();
  const seen = new Set<string>();
  const flagged = new Set<string>();
  const once = (kind: "stalled" | "jammed" | "overturned" | "grounded" | "damaged", id: string) => {
    if (flagged.has(`${kind}:${id}`)) return false;
    flagged.add(`${kind}:${id}`);
    tally[kind]++;
    return true;
  };
  const at = { ...focus, y: street.getHeightAt(focus.x, focus.z) ?? 0 };
  const steps = seconds * 60;
  let samples = 0;
  for (let step = 0; step < steps; step++) {
    const started = performance.now();
    traffic.step(STEP, at);
    const took = performance.now() - started;
    if (step === 0) tally.first = took;
    else tally.times.push(took);
    world.step();
    clock.tick(STEP);
    if (step % 6) continue;
    samples++;
    const active = traffic.snapshots;
    tally.population += active.length;
    for (const car of active) {
      seen.add(car.id);
      const { pose, state, spec } = vehicles.get(car.id)!;
      const note = (kind: string) =>
        tally.notes.push(
          `${kind} seed ${seed} t=${(step / 60).toFixed(0)} ${car.type} ${car.edgeId}:${car.direction}:${car.lane}/${car.laneCount} (${car.position.x.toFixed(1)}, ${car.position.z.toFixed(1)}) v=${car.speedMps.toFixed(2)}/${car.targetSpeedMps.toFixed(1)} ${car.waitReason} near ${active
            .filter(({ id }) => id !== car.id)
            .map(({ id, type, edgeId, direction, position }) => ({
              text: `${type}@${edgeId}:${direction}`,
              id,
              d: Math.hypot(position.x - car.position.x, position.z - car.position.z),
            }))
            .filter(({ d }) => d < 9)
            .map(({ text, d }) => `${text} ${d.toFixed(1)}m`)
            .join(", ")}`,
        );
      const still = car.speedMps < 0.15 && car.targetSpeedMps > 1;
      const waited = still ? (held.get(car.id) ?? 0) + 0.1 : 0;
      held.set(car.id, waited);
      if (waited >= 3 && once("stalled", car.id)) note("stalled");
      const contactsDown = pose.wheels.filter(({ contact }) => contact).length;
      if (waited >= 3 && contactsDown < spec.wheels.length - 1 && once("grounded", car.id))
        note("grounded");
      if (pose.up.y < 0.5 && once("overturned", car.id)) note("overturned");
      if (state.integrity < 1 && once("damaged", car.id))
        note(`damaged ${state.integrity.toFixed(2)}`);
      const key = `slow:${car.id}`;
      const slow =
        car.speedMps < 0.3 && car.waitReason !== "signal" ? (held.get(key) ?? 0) + 0.1 : 0;
      held.set(key, slow);
      if (slow >= 20 && once("jammed", car.id)) note("jammed");
    }
  }
  tally.cars = seen.size;
  tally.population /= samples;
  streamer.dispose();
  vehicles.dispose();
  world.free();
  return tally;
}

const percentile = (values: number[], share: number) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length * share)] ?? 0;

/** A measuring run, so it waits to be asked: LISBOA_TRAFFIC_PLACES=baixa,graca (or all). */
describe.skipIf(!hasCity || !only)("street traffic across Lisbon", () => {
  let city: City;
  beforeAll(async () => {
    vi.stubGlobal("window", { addEventListener() {}, performance });
    city = await openCity();
  });

  for (const [name, focus] of Object.entries(PLACES)) {
    if (!only?.includes(name) && !only?.includes("all")) continue;
    it(
      `keeps moving in ${name}`,
      async () => {
        const total = { stalled: 0, jammed: 0, overturned: 0, grounded: 0, damaged: 0, cars: 0 };
        let population = 0;
        let first = 0;
        const notes: string[] = [];
        const times: number[] = [];
        for (let seed = 1; seed <= seeds; seed++) {
          const run = await replay(city, focus, seed);
          for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += run[key];
          population += run.population / seeds;
          first = Math.max(first, run.first);
          times.push(...run.times);
          notes.push(...run.notes);
        }
        const line = `${name}: ${Object.entries(total)
          .map(([key, value]) => `${key} ${value}`)
          .join(
            ", ",
          )}, mean population ${population.toFixed(2)}, p50 ${percentile(times, 0.5).toFixed(2)} p99 ${percentile(times, 0.99).toFixed(2)} max ${Math.max(...times).toFixed(1)} first ${first.toFixed(1)} ms`;
        console.log(line);
        if (process.env.LISBOA_TRAFFIC_LOG)
          writeFileSync(
            `${process.env.LISBOA_TRAFFIC_LOG}-${name}.txt`,
            [line, ...notes].join("\n") + "\n",
          );
        expect(total.cars).toBeGreaterThan(0);
        expect(total.overturned).toBe(0);
        expect(total.stalled).toBeLessThanOrEqual(Math.ceil(total.cars * 0.08));
      },
      600_000 * seeds,
    );
  }
});
