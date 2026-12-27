import { reflectInRiver } from "../../../rendering/river-reflection";
import type { CityModel } from "../../../assets/city-models";
import { insideBuilding } from "../../../game/placement";
import { buildColumn, COLUMN_MONUMENTS } from "../../../stubs/lisbon-columns";
import * as THREE from "three";
import type {
  ChunkId,
  ChunkStreamer,
  GeoArea,
  GeoPoint,
  TerrainSampler,
  Vec2,
  Vec3,
  WorldChunk,
} from "../../../contracts";
import { buildCacilhas, openCacilhas } from "./cacilhas";
import { buildCaisDoSodre, openCaisDoSodre } from "./cais-do-sodre";
import { bridgeStages, buildBridge, isBridgeEdge } from "./bridge";
import { buildConstructionSite, isConstructionArea, siteCentre } from "./construction";
import { buildStationSign, fuelName } from "./fuel";
import { buildShip, isShipArea, shipCentre, shipName, shipRequires } from "./ships";
import {
  loadSculpts,
  readySculpts,
  sculptSource,
  sculptsEnabled,
  setSculptDetail,
  type SculptSource,
} from "./sculpts";
import type { InteriorAnchor } from "./interiors";
import { raiseDryGround } from "./quays";
import {
  CASTLE_CENTRE,
  JERONIMOS_CENTRE,
  JERONIMOS_IDS,
  PRACA_CENTRE,
  buildCastle,
  buildJeronimos,
  buildPracaArcadeSkins,
  isCastlePart,
  splitArcadedWing,
  pracaFacades,
  type LandmarkDoor,
} from "./footprint-models";
import { createKitMaterials } from "./kit";
import { TORREAO_IDS, TORREAO_SITES, buildTorreao } from "./torreoes";
import { buildMiradouro, terraceRoof } from "./miradouros";
import lines from "../../../transit/lisbon/lines.json";
import {
  CRISTO_REI,
  MONUMENT_IDS,
  PADRAO,
  SANTA_JUSTA,
  buildCristoRei,
  buildPadrao,
  buildSantaJusta,
  type LiftAnchor,
} from "./monuments";

export interface StaticColliderPart {
  readonly geometry: THREE.BufferGeometry;
  readonly kind: "wall" | "deck" | "ground";
}

export interface StaticColliderHost {
  addStatic(key: string, parts: readonly StaticColliderPart[]): void;
  removeStatic(key: string): void;
}

/** Coarse 25 de Abril centreline for distance checks. */
const BRIDGE_LINE: readonly Vec2[] = [
  { x: -3605, z: -90 },
  { x: -3700, z: 230 },
  { x: -3766, z: 600 },
  { x: -3704, z: 1028 },
  { x: -3624, z: 1506 },
  { x: -3454, z: 2504 },
  { x: -3352, z: 3078 },
];

/** Footprints removed from streamed chunks, kept for the models that replace them. */
const captured = {
  castle: new Map<string, GeoArea>(),
  jeronimos: new Map<string, GeoArea>(),
  ships: new Map<string, Map<ChunkId, GeoArea>>(),
  construction: new Map<string, Map<ChunkId, GeoArea>>(),
  stations: new Map<string, GeoPoint>(),
};
const columnIds = new Set(COLUMN_MONUMENTS.map(({ osmId }) => osmId));

/**
 * Strips what the landmark models replace: the 25 de Abril deck edges (and
 * their generic piers) and the castle, Jerónimos and monument extrusions.
 */
export function prepareLandmarkChunk(graded: WorldChunk): WorldChunk {
  const chunk = raiseDryGround(graded);
  for (const point of chunk.props ?? [])
    if (fuelName(point)) captured.stations.set(point.id, point);
  const roads = chunk.roads.filter((edge) => !isBridgeEdge(edge.id));
  // The Praça wings become an upper mass over an open arcade gallery.
  const split = chunk.buildings.flatMap((area) =>
    area.id === lines.terminals.cacilhas.source
      ? openCacilhas(area)
      : area.id === lines.terminals["cais-do-sodre"].source
        ? openCaisDoSodre(area)
        : splitArcadedWing(terraceRoof(area)),
  );
  const buildings = split.filter((area) => {
    if (columnIds.has(area.id)) return false;
    const sites = isShipArea(area)
      ? captured.ships
      : isConstructionArea(area)
        ? captured.construction
        : undefined;
    if (sites) {
      const parts = sites.get(area.id) ?? new Map<ChunkId, GeoArea>();
      parts.set(chunk.id, area);
      sites.set(area.id, parts);
      return false;
    }
    // The transport-shed replacement owns the whole pier footprint. Keeping
    // clipped pieces of the source extrusion leaves triangular housing walls
    // in the river at the chunk seam.
    if (
      area.id === lines.terminals["cais-do-sodre"].source ||
      area.id.startsWith(lines.terminals["cais-do-sodre"].source + ":")
    )
      return false;
    if (isCastlePart(area)) {
      captured.castle.set(`${area.id}@${chunk.id}`, area);
      return false;
    }
    // OSM maps the bridge piers and pylons as buildings; the model replaces them.
    if (area.tags["bridge:support"]) {
      const ring = area.footprint.outer;
      const c = { x: ring[0]!.x, z: ring[0]!.z };
      if (segmentDistance(c, BRIDGE_LINE) < 80) return false;
    }
    if (JERONIMOS_IDS.has(area.id)) {
      captured.jeronimos.set(`${area.id}@${chunk.id}`, area);
      return false;
    }
    return !MONUMENT_IDS.has(area.id) && !TORREAO_IDS.has(area.id);
  });
  if (
    roads.length === chunk.roads.length &&
    buildings.length === chunk.buildings.length &&
    buildings.every((area, i) => area === chunk.buildings[i])
  )
    return chunk;
  return { ...chunk, roads, buildings };
}

interface Built {
  readonly lift?: LiftAnchor;
  readonly door?: LandmarkDoor;
  readonly group: THREE.Group;
  readonly walls?: THREE.BufferGeometry;
  readonly deck?: THREE.BufferGeometry;
  readonly ground?: THREE.BufferGeometry;
  finish?(): void;
  upgrade?(source: SculptSource): void;
  update?(seconds: number, focus: Vec2, scale: number): void;
  /** Miradouros: where the panorama camera stands and which way it looks. */
  readonly eye?: { x: number; y: number; z: number };
  readonly heading?: number;
  dispose(): void;
}

/** Builds in short stages; the last value is the finished landmark. */
type Stages = Generator<undefined, Built | undefined>;

interface LandmarkDefinition {
  readonly model?: CityModel;
  readonly key: string;
  readonly label: string;
  /** Distance from the focus to the landmark's nearest part. */
  distance(focus: Vec2): number;
  readonly buildRadius: number;
  /** How close the player must be for the HUD to name it (default: the caller's radius). */
  readonly labelRadius?: number;
  /** Chunks whose terrain or footprints the model needs before it is built. */
  readonly requires?: readonly ChunkId[];
  build(): Built | undefined;
  /** The same landmark as `build`, in stages that each fit a frame. */
  stages?(): Stages;
}

/** Arrivals probe walls and decks this close at once; the rest can take turns. */
const ARRIVAL_REACH_M = 260;
/** How long a landmark in the distance waits for its sculpt before using the stand-in. */
const SCULPT_PATIENCE_MS = 1500;

function chunkOf(p: Vec2): ChunkId {
  return `${Math.floor(p.x / 250)},${Math.floor(p.z / 250)}`;
}

function around(p: Vec2, radius: number): ChunkId[] {
  const ids = new Set<ChunkId>();
  for (const dx of [-radius, 0, radius])
    for (const dz of [-radius, 0, radius]) ids.add(chunkOf({ x: p.x + dx, z: p.z + dz }));
  return [...ids];
}

function segmentDistance(p: Vec2, line: readonly Vec2[]) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.min(
      1,
      Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)),
    );
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
  }
  return best;
}

const IRON_DAY_FILL = new THREE.Color("#2c3236");
const IRON_FLOODLIT = new THREE.Color("#4a3c2c");

/**
 * True when closed wall surfaces surround `p`. Collision meshes are hollow, so
 * a probe that fits entirely inside one touches nothing. Counts the faces that
 * a line towards +X leaves through against those it enters.
 */
function surrounds(walls: THREE.BufferGeometry, p: Vec3) {
  if (!walls.boundingBox) walls.computeBoundingBox();
  const box = walls.boundingBox!;
  if (p.x < box.min.x || p.x > box.max.x || p.z < box.min.z || p.z > box.max.z) return false;
  if (p.y < box.min.y || p.y > box.max.y) return false;
  const at = walls.getAttribute("position");
  const { index } = walls;
  const count = index?.count ?? at.count;
  let turns = 0;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index?.getX(i + k) ?? i + k) as [number, number, number];
    const ay = at.getY(a) - p.y;
    const az = at.getZ(a) - p.z;
    const by = at.getY(b) - p.y;
    const bz = at.getZ(b) - p.z;
    const cy = at.getY(c) - p.y;
    const cz = at.getZ(c) - p.z;
    const u = by * cz - bz * cy;
    const v = cy * az - cz * ay;
    const w = ay * bz - az * by;
    if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0))) continue;
    const area = u + v + w;
    if (!area) continue;
    if ((u * at.getX(a) + v * at.getX(b) + w * at.getX(c)) / area > p.x) turns += Math.sign(area);
  }
  return turns !== 0;
}

const pointDistance = (centre: Vec2) => (p: Vec2) => Math.hypot(p.x - centre.x, p.z - centre.z);

export function createLisbonLandmarkSet(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  streamer: ChunkStreamer,
  physics?: StaticColliderHost,
  options: { shadows?: boolean; almada?: boolean; lodScale?: () => number } = {},
) {
  const materials = createKitMaterials();
  function source(name: CityModel) {
    const parts = readySculpts(name);
    return parts && sculptSource(parts);
  }
  const definitions: LandmarkDefinition[] = [
    {
      key: "cacilhas-terminal",
      label: "Terminal Fluvial de Cacilhas",
      distance: pointDistance(lines.terminals.cacilhas),
      buildRadius: 430,
      labelRadius: 65,
      requires: [chunkOf(lines.terminals.cacilhas)],
      build: () => buildCacilhas(terrain, materials),
    },
    {
      key: "cais-do-sodre-terminal",
      label: "Terminal Fluvial do Cais do Sodré",
      distance: pointDistance(lines.terminals["cais-do-sodre"]),
      buildRadius: 430,
      labelRadius: 65,
      requires: [chunkOf(lines.terminals["cais-do-sodre"])],
      build: () => buildCaisDoSodre(terrain, materials),
    },
    {
      key: "ponte-25-de-abril",
      model: "bridge",
      label: "Ponte 25 de Abril",
      distance: (p) => segmentDistance(p, BRIDGE_LINE),
      buildRadius: 1700,
      build: () =>
        buildBridge(materials, { almada: Boolean(options.almada), sculpts: source("bridge") }),
      stages: () =>
        bridgeStages(materials, { almada: Boolean(options.almada), sculpts: source("bridge") }),
    },
    {
      key: "castelo",
      model: "castle",
      label: "Castelo de São Jorge",
      distance: pointDistance(CASTLE_CENTRE),
      buildRadius: 1300,
      // The mapped walls and towers stand on these three tiles. Waiting for the
      // empty fourth hides the castle whenever that tile is out of range.
      requires: ["0,-3", "0,-4", "1,-3"],
      build: () => {
        const parts = [...captured.castle.values()];
        return parts.length ? buildCastle(parts, terrain, materials, source("castle")) : undefined;
      },
    },
    {
      key: "jeronimos",
      model: "jeronimos",
      label: "Mosteiro dos Jerónimos",
      distance: pointDistance(JERONIMOS_CENTRE),
      buildRadius: 1300,
      // Both mapped monastery outlines lie on these two tiles.
      requires: [chunkOf({ x: -6100, z: 1080 }), chunkOf({ x: -5950, z: 1080 })],
      build: () => {
        const parts = [...captured.jeronimos.values()];
        return parts.length
          ? buildJeronimos(parts, terrain, materials, source("jeronimos"))
          : undefined;
      },
    },
    {
      key: "padrao",
      model: "padrao",
      label: "Padrão dos Descobrimentos",
      distance: pointDistance(PADRAO),
      buildRadius: 1300,
      requires: [chunkOf(PADRAO)],
      build: () =>
        buildPadrao(
          materials,
          (terrain.getHeightAt(PADRAO.x, PADRAO.z - 30) ?? 1) + 0.6,
          source("padrao"),
        ),
    },
    {
      key: "cristo-rei",
      model: "cristo-rei",
      label: "Cristo Rei",
      distance: pointDistance(CRISTO_REI),
      buildRadius: 1800,
      requires: options.almada ? [chunkOf(CRISTO_REI)] : [],
      build: () =>
        buildCristoRei(
          materials,
          options.almada ? terrain.getHeightAt(CRISTO_REI.x, CRISTO_REI.z) : 92,
          !options.almada,
          source("cristo-rei"),
        ),
    },
    {
      key: "santa-justa",
      model: "santa-justa",
      label: "Elevador de Santa Justa",
      distance: pointDistance(SANTA_JUSTA),
      buildRadius: 1000,
      requires: [chunkOf(SANTA_JUSTA), chunkOf({ x: SANTA_JUSTA.x, z: SANTA_JUSTA.z - 5 })],
      build: () =>
        buildSantaJusta(
          materials,
          terrain.getHeightAt(SANTA_JUSTA.x + 6, SANTA_JUSTA.z) ?? 20.8,
          source("santa-justa"),
        ),
    },
    {
      key: "praca-arcades",
      label: "Praça do Comércio",
      distance: pointDistance(PRACA_CENTRE),
      buildRadius: 900,
      requires: ["-1,-1", "0,-1", "-1,0", "0,0"],
      build: () => {
        const buildings = ["-1,-1", "0,-1", "-1,0", "0,0"].flatMap(
          (id) => streamer.loaded.get(id as ChunkId)?.buildings ?? [],
        );
        const facades = pracaFacades(buildings);
        return facades.length ? buildPracaArcadeSkins(facades, terrain, materials) : undefined;
      },
    },
    ...COLUMN_MONUMENTS.map((site): LandmarkDefinition => ({
      key: `column:${site.osmId}`,
      model: "columns",
      label: site.name,
      distance: pointDistance(site.centre),
      buildRadius: 650,
      labelRadius: 48,
      requires: [chunkOf(site.centre)],
      build: () => buildColumn(site, terrain, materials.floodlit, readySculpts("columns")),
    })),
    ...TORREAO_SITES.map((site): LandmarkDefinition => ({
      key: `torreao:${site.id}`,
      label: site.name,
      distance: pointDistance(site),
      buildRadius: 1300,
      labelRadius: 40,
      requires: around(site, 18),
      build: () => buildTorreao(site, terrain, materials),
    })),
    ...lines.miradouros.map((site): LandmarkDefinition => ({
      key: `miradouro:${site.id}`,
      label: site.name,
      distance: pointDistance(site),
      buildRadius: 650,
      labelRadius: 45,
      requires: around(site, 130),
      build: () => buildMiradouro(site, terrain, materials),
    })),
  ];
  const live = new Map<string, Built>();
  const mapped = new Map<string, { definition: LandmarkDefinition; count: number }>();
  const waiting = new Map<string, number>();
  const staged = new Map<
    string,
    { definition: LandmarkDefinition; bounds: THREE.Box3; finish: () => void }
  >();
  /** Landmarks in range that still have to be built, nearest first. */
  let wanted: LandmarkDefinition[] = [];
  let job: { definition: LandmarkDefinition; stages: Stages } | undefined;
  const asked = new Map<CityModel, number>();
  /** Builds that found nothing to stand on, by the tiles that were loaded. */
  const barren = new Map<string, string>();
  let detail = options.lodScale?.() ?? 1;
  let ridingLift = false;
  let timer = Infinity;
  let revision = 0;

  function registerSites() {
    for (const [id, point] of captured.stations) {
      const key = `fuel:${id}`;
      if (mapped.has(key)) continue;
      const definition: LandmarkDefinition = {
        key,
        model: "fittings",
        label: fuelName(point)!,
        labelRadius: 22,
        distance: pointDistance(point.position),
        buildRadius: 200,
        requires: [chunkOf(point.position)],
        build: () =>
          buildStationSign(
            point,
            [...streamer.loaded.values()],
            terrain,
            materials,
            readySculpts("fittings"),
          ),
      };
      mapped.set(key, { definition, count: 1 });
      definitions.push(definition);
    }
    for (const sites of [captured.ships, captured.construction]) {
      const ship = sites === captured.ships;
      for (const [id, parts] of sites) {
        const key = `${ship ? "ship" : "construction"}:${id}`;
        const known = mapped.get(key);
        if (known?.count === parts.size) continue;
        const areas = [...parts.values()];
        const centre = ship ? shipCentre(areas) : siteCentre(areas);
        const definition: LandmarkDefinition = {
          key,
          model: "harbour",
          label: ship ? shipName(areas) : "Em construção",
          labelRadius: ship ? 70 : 0,
          distance: pointDistance(centre),
          buildRadius: ship ? 1600 : 760,
          requires: ship ? shipRequires(areas) : [...parts.keys()],
          build: () =>
            ship
              ? buildShip(areas, materials, source("harbour"), terrain)
              : buildConstructionSite(areas, terrain, materials, source("harbour"), true),
        };
        if (known) {
          definitions[definitions.indexOf(known.definition)] = definition;
          if (live.has(key)) waiting.set(key, 0);
        } else definitions.push(definition);
        mapped.set(key, { definition, count: parts.size });
      }
    }
  }

  const enterable = definitions.filter(({ key }) =>
    ["castelo", "jeronimos", "santa-justa"].includes(key),
  );
  let cachedAnchors: InteriorAnchor[] | undefined;
  let anchoredOn = "";
  function interiorAnchors(): InteriorAnchor[] {
    // A model outlives its tiles, but its door needs their ground and walls.
    const reachable = enterable.filter((d) => live.has(d.key) && complete(d));
    const doors = reachable.map(({ key }) => key).join();
    if (cachedAnchors && doors === anchoredOn) return cachedAnchors;
    const anchors: InteriorAnchor[] = [];
    for (const { key, label } of reachable) {
      const id = key as InteriorAnchor["id"];
      const built = live.get(key)!;
      const lift = built.lift;
      let door = built.door;
      if (lift) {
        const { x, z } = lift.centre;
        const candidates = [
          { x: x + 6.5, z },
          { x, z: z + 6.5 },
          { x, z: z - 6.5 },
          { x: x - 6.5, z },
        ];
        const clear = candidates.filter((p) => !insideBuilding(streamer.loaded.values(), p, 1.2));
        const distance = (p: Vec2) =>
          Math.abs((terrain.getHeightAt(p.x, p.z) ?? Infinity) - lift.baseY);
        const best = clear.sort((a, b) => distance(a) - distance(b))[0] ?? candidates[0]!;
        door = { ...best, heading: Math.atan2(x - best.x, z - best.z) };
      }
      if (!door) continue;
      const groundY = terrain.getHeightAt(door.x, door.z);
      if (groundY === undefined) continue;
      const entrance = { x: door.x, y: groundY, z: door.z };
      anchors.push({
        id,
        name: label,
        entrance,
        exit: entrance,
        entranceHeading: door.heading + Math.PI,
        exitHeading: door.heading,
        groundY,
        lift: lift && {
          ...lift.centre,
          baseY: lift.baseY,
          topY: lift.topY,
          topStand: lift.landing,
          topHeading: lift.landingHeading,
          cabinHeading: Math.PI / 2,
          walkway: lift.walkway,
        },
      });
    }
    cachedAnchors = anchors;
    anchoredOn = doors;
    return anchors;
  }

  function configure(group: THREE.Group) {
    setSculptDetail(group, detail);
    if (!options.shadows) group.traverse((object) => (object.castShadow = false));
    reflectInRiver(group);
  }

  const complete = ({ requires }: LandmarkDefinition) =>
    requires?.every((id) => streamer.loaded.has(id)) ?? true;
  const tiles = () => `${streamer.loaded.size}:${[...streamer.loaded.keys()].at(-1)}`;

  /** Building the stand-in only to swap it a moment later costs two builds and a pop. */
  function awaitsSculpt({ model }: LandmarkDefinition) {
    if (!model || !sculptsEnabled() || readySculpts(model)) return false;
    let since = asked.get(model);
    if (since === undefined) {
      since = performance.now();
      asked.set(model, since);
      void loadSculpts(model);
    }
    return performance.now() - since < SCULPT_PATIENCE_MS;
  }

  function cancel() {
    job?.stages.return(undefined);
    job = undefined;
  }

  function load(definition: LandmarkDefinition) {
    if (job?.definition !== definition) return install(definition, definition.build());
    const { stages } = job;
    let stage = stages.next();
    while (!stage.done) stage = stages.next();
    job = undefined;
    install(definition, stage.value);
  }

  function install(definition: LandmarkDefinition, built: Built | undefined) {
    if (!built) {
      barren.set(definition.key, tiles());
      return;
    }
    barren.delete(definition.key);
    unload(definition.key);
    const model = definition.model;
    if (model && sculptsEnabled() && !readySculpts(model)) {
      waiting.set(definition.key, performance.now() + 30_000);
      void loadSculpts(model);
    }
    if (built.finish && built.walls?.boundingBox)
      staged.set(definition.key, {
        definition,
        bounds: built.walls.boundingBox,
        finish: built.finish,
      });
    configure(built.group);
    scene.add(built.group);
    const parts: StaticColliderPart[] = [];
    if (built.walls?.getAttribute("position")?.count)
      parts.push({ geometry: built.walls, kind: "wall" });
    if (built.deck) parts.push({ geometry: built.deck, kind: "deck" });
    if (built.ground) parts.push({ geometry: built.ground, kind: "ground" });
    if (parts.length) physics?.addStatic(definition.key, parts);
    live.set(definition.key, built);
    revision++;
    cachedAnchors = undefined;
  }

  function unload(key: string) {
    waiting.delete(key);
    staged.delete(key);
    const built = live.get(key);
    if (!built) return;
    scene.remove(built.group);
    physics?.removeStatic(key);
    built.dispose();
    live.delete(key);
    revision++;
    cachedAnchors = undefined;
  }

  /** One stage of one distant landmark. False when there is nothing to build. */
  function construct() {
    if (job && !complete(job.definition)) cancel();
    if (!job) {
      wanted = wanted.filter(complete);
      const index = wanted.findIndex((definition) => !awaitsSculpt(definition));
      const definition = wanted[index];
      if (!definition) return false;
      wanted.splice(index, 1);
      if (definition.key === "santa-justa" && ridingLift) return true;
      if (!definition.stages) {
        load(definition);
        return true;
      }
      job = { definition, stages: definition.stages() };
    }
    const stage = job.stages.next();
    if (stage.done) {
      const { definition } = job;
      job = undefined;
      install(definition, stage.value);
    }
    return true;
  }

  function advance(focus: Vec2) {
    if (construct()) return;
    let closest = Infinity;
    let next: { key: string; finish: () => void } | undefined;
    for (const [key, { definition, finish, bounds }] of staged) {
      if (
        definition.distance(focus) > definition.buildRadius + 400 ||
        definition.requires?.some((id) => !streamer.loaded.has(id))
      ) {
        unload(key);
        continue;
      }
      const dx = Math.max(0, bounds.min.x - focus.x, focus.x - bounds.max.x);
      const dz = Math.max(0, bounds.min.z - focus.z, focus.z - bounds.max.z);
      const distance = dx * dx + dz * dz;
      if (distance < closest) {
        closest = distance;
        next = { key, finish };
      }
    }
    if (next) {
      staged.delete(next.key);
      next.finish();
      revision++;
      return;
    }
    for (const [key, retryAt] of waiting) {
      if (key === "santa-justa" && ridingLift) continue;
      const definition = definitions.find((d) => d.key === key);
      if (!definition?.model || definition.requires?.some((id) => !streamer.loaded.has(id)))
        continue;
      const parts = readySculpts(definition.model);
      const built = live.get(key);
      if (retryAt !== 0 && parts && built?.upgrade) {
        built.upgrade(sculptSource(parts));
        configure(built.group);
        revision++;
        waiting.delete(key);
        return;
      }
      if (parts || retryAt === 0) {
        waiting.delete(key);
        wanted.unshift(definition);
        construct();
        return;
      }
      if (performance.now() > retryAt) {
        waiting.set(key, performance.now() + 30_000);
        void loadSculpts(definition.model);
      }
    }
  }

  function visit(focus: Vec2, arriving: boolean) {
    timer = 0;
    registerSites();
    const queue: { definition: LandmarkDefinition; distance: number }[] = [];
    const replacing = new Set(wanted.filter(({ key }) => live.has(key)));
    for (const definition of definitions) {
      if (definition.key === "santa-justa" && ridingLift) continue;
      const distance = definition.distance(focus);
      const loaded = live.has(definition.key);
      const splitSite = waiting.get(definition.key) === 0 && live.get(definition.key)?.upgrade;
      if (distance > definition.buildRadius + 400) {
        if (loaded) unload(definition.key);
        if (job?.definition === definition) cancel();
        continue;
      }
      if (loaded && !splitSite && !replacing.has(definition)) continue;
      if (distance >= definition.buildRadius || !complete(definition)) continue;
      if (barren.has(definition.key) && barren.get(definition.key) === tiles()) continue;
      if (arriving && distance < ARRIVAL_REACH_M && (!loaded || splitSite)) load(definition);
      else if (job?.definition !== definition) queue.push({ definition, distance });
    }
    wanted = queue.sort((a, b) => a.distance - b.distance).map(({ definition }) => definition);
  }

  return {
    /** For an arrival: everything near `focus` stands and collides when this returns. */
    refresh: (focus: Vec2) => visit(focus, true),
    interiorAnchors,
    /** True for a point inside a landmark's solid masonry. */
    encloses(p: Vec3) {
      for (const { walls } of live.values())
        if (walls?.getAttribute("position")?.count && surrounds(walls, p)) return true;
      return false;
    },
    setLiftRide(active: boolean) {
      ridingLift = active;
      live.get("santa-justa")?.lift?.setRide(active);
    },
    /** Checks distances twice a second and animates loaded models every frame. */
    update(focus: Vec2, seconds: number) {
      const scale = options.lodScale?.() ?? 1;
      if (detail !== scale) {
        detail = scale;
        for (const built of live.values()) setSculptDetail(built.group, detail);
      }
      timer += seconds;
      if (timer >= 0.5) visit(focus, false);
      advance(focus);
      for (const built of live.values()) built.update?.(seconds, focus, detail);
    },
    /** Nearest landmark label within `radius`, for the HUD location line. */
    nearest(focus: Vec2, radius = 250) {
      let best: { label: string; distance: number } | undefined;
      for (const definition of definitions) {
        const distance = definition.distance(focus);
        const reach = Math.min(radius, definition.labelRadius ?? radius);
        if (distance < reach && (!best || distance < best.distance))
          best = { label: definition.label, distance };
      }
      return best?.label;
    },
    get loaded() {
      return [...live.keys()];
    },
    /** Updates that still have something to build now. */
    get pendingFrames() {
      const ready = wanted.filter(
        (definition) => complete(definition) && !awaitsSculpt(definition),
      );
      return staged.size + ready.length + (job ? 1 : 0);
    },
    /** Landmarks held back until their sculpt arrives or the wait runs out. */
    get awaitingSculpts() {
      return wanted.filter((definition) => complete(definition) && awaitsSculpt(definition)).length;
    },
    get revision() {
      return revision;
    },
    /** A loaded miradouro within `radius` of `p`, with its panorama pose. */
    viewpoint(p: Vec2, radius = 22) {
      for (const site of lines.miradouros) {
        const built = live.get(`miradouro:${site.id}`);
        if (!built?.eye || built.heading === undefined) continue;
        if (Math.hypot(p.x - site.x, p.z - site.z) > radius) continue;
        return { id: site.id, name: site.name, eye: built.eye, heading: built.heading };
      }
      return undefined;
    },
    setNight(glow: number) {
      materials.glow.emissiveIntensity = glow;
      // Sky-bounce fill by day; warm floodlights on the iron after dark.
      materials.iron.emissive.copy(IRON_DAY_FILL).lerp(IRON_FLOODLIT, Math.min(1, glow));
      materials.floodlit.emissiveIntensity = glow * 0.3;
      materials.paintwork.emissiveIntensity = glow * 0.28;
      materials.shop.emissiveIntensity = glow * 0.32;
      materials.recessShop.emissiveIntensity = glow * 0.32;
    },
    dispose() {
      cancel();
      wanted = [];
      for (const key of [...live.keys()]) unload(key);
      materials.matte.dispose();
      materials.metal.dispose();
      materials.iron.dispose();
      materials.shop.dispose();
      materials.recessStone.dispose();
      materials.recessShop.dispose();
      materials.floodlit.dispose();
      materials.paintwork.dispose();
      materials.glow.dispose();
    },
  };
}
export type LisbonLandmarkSet = ReturnType<typeof createLisbonLandmarkSet>;
