import { reflectInRiver } from "../../../rendering/river-reflection";
import * as THREE from "three";
import type {
  ChunkId,
  ChunkStreamer,
  GeoArea,
  TerrainSampler,
  Vec2,
  WorldChunk,
} from "../../../contracts";
import { buildCacilhas, openCacilhas } from "./cacilhas";
import { buildCaisDoSodre, openCaisDoSodre } from "./cais-do-sodre";
import { buildBridge, isBridgeEdge } from "./bridge";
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
};

/**
 * Strips what the landmark models replace: the 25 de Abril deck edges (and
 * their generic piers) and the castle, Jerónimos and monument extrusions.
 */
export function prepareLandmarkChunk(chunk: WorldChunk): WorldChunk {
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
  readonly group: THREE.Group;
  readonly walls?: THREE.BufferGeometry;
  readonly deck?: THREE.BufferGeometry;
  readonly ground?: THREE.BufferGeometry;
  update?(seconds: number): void;
  /** Miradouros: where the panorama camera stands and which way it looks. */
  readonly eye?: { x: number; y: number; z: number };
  readonly heading?: number;
  dispose(): void;
}

interface LandmarkDefinition {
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
}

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

const pointDistance = (centre: Vec2) => (p: Vec2) => Math.hypot(p.x - centre.x, p.z - centre.z);

export function createLisbonLandmarkSet(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  streamer: ChunkStreamer,
  physics?: StaticColliderHost,
  options: { shadows?: boolean; almada?: boolean } = {},
) {
  const materials = createKitMaterials();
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
      label: "Ponte 25 de Abril",
      distance: (p) => segmentDistance(p, BRIDGE_LINE),
      buildRadius: 1700,
      build: () => {
        const bridge = buildBridge(materials, { almada: Boolean(options.almada) });
        return { ...bridge, walls: bridge.walls, deck: bridge.deck };
      },
    },
    {
      key: "castelo",
      label: "Castelo de São Jorge",
      distance: pointDistance(CASTLE_CENTRE),
      buildRadius: 1300,
      requires: around(CASTLE_CENTRE, 120),
      build: () => {
        const parts = [...captured.castle.values()];
        return parts.length ? buildCastle(parts, terrain, materials) : undefined;
      },
    },
    {
      key: "jeronimos",
      label: "Mosteiro dos Jerónimos",
      distance: pointDistance(JERONIMOS_CENTRE),
      buildRadius: 1300,
      requires: around({ x: -6100, z: 1080 }, 160),
      build: () => {
        const parts = [...captured.jeronimos.values()];
        return parts.length ? buildJeronimos(parts, terrain, materials) : undefined;
      },
    },
    {
      key: "padrao",
      label: "Padrão dos Descobrimentos",
      distance: pointDistance(PADRAO),
      buildRadius: 1300,
      requires: [chunkOf(PADRAO)],
      build: () =>
        buildPadrao(materials, (terrain.getHeightAt(PADRAO.x, PADRAO.z - 30) ?? 1) + 0.6),
    },
    {
      key: "cristo-rei",
      label: "Cristo Rei",
      distance: pointDistance(CRISTO_REI),
      buildRadius: 1800,
      requires: options.almada ? [chunkOf(CRISTO_REI)] : [],
      build: () =>
        buildCristoRei(
          materials,
          options.almada ? terrain.getHeightAt(CRISTO_REI.x, CRISTO_REI.z) : 92,
          !options.almada,
        ),
    },
    {
      key: "santa-justa",
      label: "Elevador de Santa Justa",
      distance: pointDistance(SANTA_JUSTA),
      buildRadius: 1000,
      requires: [chunkOf(SANTA_JUSTA), chunkOf({ x: SANTA_JUSTA.x, z: SANTA_JUSTA.z - 5 })],
      build: () =>
        buildSantaJusta(materials, terrain.getHeightAt(SANTA_JUSTA.x + 6, SANTA_JUSTA.z) ?? 20.8),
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
  let timer = Infinity;

  function load(definition: LandmarkDefinition) {
    const built = definition.build();
    if (!built) return;
    built.group.traverse((object) => {
      if (!options.shadows) object.castShadow = false;
    });
    reflectInRiver(built.group);
    scene.add(built.group);
    const parts: StaticColliderPart[] = [];
    if (built.walls?.getAttribute("position")?.count)
      parts.push({ geometry: built.walls, kind: "wall" });
    if (built.deck) parts.push({ geometry: built.deck, kind: "deck" });
    if (built.ground) parts.push({ geometry: built.ground, kind: "ground" });
    if (parts.length) physics?.addStatic(definition.key, parts);
    live.set(definition.key, built);
  }

  function unload(key: string) {
    const built = live.get(key);
    if (!built) return;
    scene.remove(built.group);
    physics?.removeStatic(key);
    built.dispose();
    live.delete(key);
  }

  function refresh(focus: Vec2) {
    timer = 0;
    for (const definition of definitions) {
      const distance = definition.distance(focus);
      const loaded = live.has(definition.key);
      if (!loaded && distance < definition.buildRadius) {
        if (definition.requires?.some((id) => !streamer.loaded.has(id))) continue;
        load(definition);
      } else if (loaded && distance > definition.buildRadius + 400) unload(definition.key);
    }
  }

  return {
    refresh,
    /** Checks distances twice a second and animates loaded models every frame. */
    update(focus: Vec2, seconds: number) {
      for (const built of live.values()) built.update?.(seconds);
      timer += seconds;
      if (timer < 0.5) return;
      refresh(focus);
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
      materials.shop.emissiveIntensity = glow * 0.32;
      materials.recessShop.emissiveIntensity = glow * 0.32;
    },
    dispose() {
      for (const key of [...live.keys()]) unload(key);
      materials.matte.dispose();
      materials.metal.dispose();
      materials.iron.dispose();
      materials.shop.dispose();
      materials.recessStone.dispose();
      materials.recessShop.dispose();
      materials.floodlit.dispose();
      materials.glow.dispose();
    },
  };
}
export type LisbonLandmarkSet = ReturnType<typeof createLisbonLandmarkSet>;
