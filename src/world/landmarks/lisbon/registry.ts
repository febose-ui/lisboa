import { sculptSource, type Sculpts } from "./sculpts";
import * as THREE from "three";
import type {
  ChunkId,
  ChunkStreamer,
  GeoArea,
  TerrainSampler,
  Vec2,
  WorldChunk,
} from "../../../contracts";
import { buildBridge, isBridgeEdge } from "./bridge";
import { buildConstructionSite, isConstructionArea, siteCentre } from "./construction";
import { buildShip, isShipArea, shipCentre, shipName, shipRequires } from "./ships";
import {
  CASTLE_CENTRE,
  JERONIMOS_CENTRE,
  JERONIMOS_IDS,
  PRACA_CENTRE,
  buildCastle,
  buildJeronimos,
  isCastlePart,
  type JeronimosPortal,
} from "./footprint-models";
import { insideBuilding } from "../../../game/placement";
import type { InteriorAnchor } from "./interiors";
import { createKitMaterials, sectionMesh } from "./kit";
import { softwareQuality } from "../../streaming/quality";
import { buildMiradouro } from "./miradouros";
import lines from "../../../transit/lisbon/lines.json";
import { keepGraded } from "../../terrain/roadworks";
import {
  CRISTO_REI,
  MONUMENT_IDS,
  PADRAO,
  SANTA_JUSTA,
  buildCristoRei,
  buildPadrao,
  buildSantaJusta,
  type BuiltMonument,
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
  ships: new Map<string, { readonly parts: Map<ChunkId, GeoArea> }>(),
  construction: new Map<string, { readonly parts: Map<ChunkId, GeoArea> }>(),
};

function capture(map: typeof captured.ships, area: GeoArea, chunk: ChunkId) {
  const entry = map.get(area.id) ?? { parts: new Map<ChunkId, GeoArea>() };
  entry.parts.set(chunk, area);
  map.set(area.id, entry);
}

/**
 * Strips what the landmark models replace: the 25 de Abril deck edges (and
 * their generic piers) and the castle, Jerónimos and monument extrusions.
 */
export function prepareLandmarkChunk(chunk: WorldChunk): WorldChunk {
  const roads = chunk.roads.filter((edge) => !isBridgeEdge(edge.id));
  const buildings = chunk.buildings.filter((area) => {
    if (isConstructionArea(area)) {
      capture(captured.construction, area, chunk.id);
      return false;
    }
    if (isShipArea(area)) {
      capture(captured.ships, area, chunk.id);
      return false;
    }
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
    return !MONUMENT_IDS.has(area.id);
  });
  if (roads.length === chunk.roads.length && buildings.length === chunk.buildings.length)
    return chunk;
  return keepGraded(chunk, { ...chunk, roads, buildings });
}

interface Built {
  readonly group: THREE.Group;
  readonly walls?: THREE.BufferGeometry;
  readonly deck?: THREE.BufferGeometry;
  readonly ground?: THREE.BufferGeometry;
  readonly portal?: JeronimosPortal;
  readonly keep?: { readonly x: number; readonly z: number; readonly top: number };
  readonly entrance?: { readonly x: number; readonly z: number; readonly heading: number };
  readonly lift?: BuiltMonument["lift"];
  setRide?(active: boolean): void;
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

const pointDistance = (centre: Vec2) => (p: Vec2) => Math.hypot(p.x - centre.x, p.z - centre.z);

export function createLisbonLandmarkSet(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  streamer: ChunkStreamer,
  physics?: StaticColliderHost,
  options: { shadows?: boolean; sculpts?: Sculpts } = {},
) {
  const materials = createKitMaterials();
  const sculpts = () => sculptSource(options.sculpts ?? {}, materials);
  const definitions: LandmarkDefinition[] = [
    {
      key: "ponte-25-de-abril",
      label: "Ponte 25 de Abril",
      distance: (p) => segmentDistance(p, BRIDGE_LINE),
      buildRadius: 4200,
      build: () => {
        const bridge = buildBridge(materials, {
          sculpts: sculpts(),
          detail: softwareQuality() ? "reduced" : "full",
        });
        return { ...bridge, walls: bridge.walls, deck: bridge.deck };
      },
    },
    {
      key: "castelo",
      label: "Castelo de São Jorge",
      distance: pointDistance(CASTLE_CENTRE),
      buildRadius: 1500,
      // The mapped walls and towers occupy these three tiles. Requiring an
      // empty fourth tile hides the castle when that tile is outside the view ring.
      requires: ["0,-3", "0,-4", "1,-3"],
      build: () => {
        const parts = [...captured.castle.values()];
        return parts.length ? buildCastle(parts, terrain, materials, sculpts()) : undefined;
      },
    },
    {
      key: "jeronimos",
      label: "Mosteiro dos Jerónimos",
      distance: pointDistance(JERONIMOS_CENTRE),
      buildRadius: 1500,
      // Both mapped monastery relations lie in these two tiles.
      requires: [chunkOf({ x: -6100, z: 1080 }), chunkOf({ x: -5950, z: 1080 })],
      build: () => {
        const parts = [...captured.jeronimos.values()];
        return parts.length ? buildJeronimos(parts, terrain, materials, sculpts()) : undefined;
      },
    },
    {
      key: "padrao",
      label: "Padrão dos Descobrimentos",
      distance: pointDistance(PADRAO),
      buildRadius: 1500,
      requires: [chunkOf(PADRAO)],
      build: () =>
        buildPadrao(
          materials,
          (terrain.getHeightAt(PADRAO.x, PADRAO.z - 30) ?? 1) + 0.6,
          sculpts(),
        ),
    },
    {
      key: "cristo-rei",
      label: "Cristo Rei",
      distance: pointDistance(CRISTO_REI),
      buildRadius: softwareQuality() ? 2200 : 5200,
      build: () => buildCristoRei(materials, undefined, sculpts()),
    },
    {
      key: "santa-justa",
      label: "Elevador de Santa Justa",
      distance: pointDistance(SANTA_JUSTA),
      buildRadius: 1000,
      requires: [chunkOf(SANTA_JUSTA), chunkOf({ x: SANTA_JUSTA.x, z: SANTA_JUSTA.z - 5 })],
      build: () =>
        buildSantaJusta(
          materials,
          terrain.getHeightAt(SANTA_JUSTA.x + 6, SANTA_JUSTA.z) ?? 20.8,
          sculpts(),
        ),
    },
    {
      key: "praca-arcades",
      label: "Praça do Comércio",
      distance: pointDistance(PRACA_CENTRE),
      buildRadius: 900,
      // The wings carry their own arcade (lisbon-arcade.ts); this only names the square.
      build: () => undefined,
    },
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
  const anchors = new Map<string, InteriorAnchor>();
  const defined = new Set(definitions.map(({ key }) => key));
  let timer = Infinity;

  /** Street-side entrance and interior placement for the enterable landmarks. */
  function interiorAnchorFor(key: string, built: Built): InteriorAnchor | undefined {
    if (key === "jeronimos" && built.portal) {
      const { x, z, nx, nz } = built.portal;
      const length = Math.hypot(nx, nz) || 1;
      const ux = nx / length;
      const uz = nz / length;
      const ex = x + ux * 4.5;
      const ez = z + uz * 4.5;
      const groundY = terrain.getHeightAt(ex, ez) ?? terrain.getHeightAt(x, z) ?? 8;
      const entranceHeading = Math.atan2(ux, uz);
      return {
        id: "jeronimos",
        name: "Mosteiro dos Jerónimos",
        entrance: { x: ex, y: groundY, z: ez },
        entranceHeading,
        exit: { x: ex, y: groundY, z: ez },
        exitHeading: entranceHeading + Math.PI,
        groundY,
      };
    }
    if (key === "castelo" && built.entrance) {
      const { x, z, heading } = built.entrance;
      const groundY = terrain.getHeightAt(x, z) ?? 90;
      return {
        id: "castelo",
        name: "Castelo de São Jorge",
        entrance: { x, y: groundY, z },
        entranceHeading: heading,
        exit: { x, y: groundY, z },
        exitHeading: heading + Math.PI,
        groundY,
      };
    }
    if (key === "santa-justa" && built.lift) {
      const lift = built.lift;
      const candidates = [
        { x: lift.x, z: lift.z + 6.5 },
        { x: lift.x + 6.5, z: lift.z },
        { x: lift.x - 6.5, z: lift.z },
        { x: lift.x, z: lift.z - 6.5 },
      ];
      let best = candidates[0]!;
      let bestScore = Infinity;
      for (const candidate of candidates) {
        const height = terrain.getHeightAt(candidate.x, candidate.z);
        if (height === undefined) continue;
        if (insideBuilding(streamer.loaded.values(), candidate, 2)) continue;
        const score = Math.abs(height - lift.baseY) + (height < lift.baseY - 4 ? 100 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = candidate;
        }
      }
      const groundY = terrain.getHeightAt(best.x, best.z) ?? lift.baseY;
      const heading = Math.atan2(-(lift.x - best.x), -(lift.z - best.z));
      return {
        id: "santa-justa",
        name: "Elevador de Santa Justa",
        entrance: { x: best.x, y: groundY, z: best.z },
        entranceHeading: heading,
        exit: { x: best.x, y: groundY, z: best.z },
        exitHeading: heading + Math.PI,
        groundY,
        lift,
      };
    }
    return undefined;
  }

  /** Ships and building sites are only known once their tile streams in. */
  function drainCaptured() {
    for (const [id, entry] of captured.ships) {
      const key = `ship:${id}`;
      if (defined.has(key)) continue;
      const parts = [...entry.parts.values()];
      if (!parts.length) continue;
      defined.add(key);
      const centre = shipCentre(parts);
      definitions.push({
        key,
        label: shipName(parts),
        labelRadius: 70,
        distance: pointDistance(centre),
        buildRadius: 1600,
        requires: shipRequires(parts),
        build: () => buildShip([...entry.parts.values()], materials, sculpts(), terrain),
      });
    }
    for (const [id, entry] of captured.construction) {
      const key = `construction:${id}`;
      if (defined.has(key)) continue;
      const parts = [...entry.parts.values()];
      if (!parts.length) continue;
      defined.add(key);
      const centre = siteCentre(parts);
      definitions.push({
        key,
        label: "Em construção",
        labelRadius: 0,
        distance: pointDistance(centre),
        buildRadius: 760,
        requires: [chunkOf(centre)],
        build: () =>
          buildConstructionSite([...entry.parts.values()], terrain, materials, sculpts()),
      });
    }
  }

  /** Long landmarks are cut into sections so the parts out of view are culled. */
  function sectionLongMeshes(group: THREE.Group, sections: number) {
    const extra: THREE.BufferGeometry[] = [];
    const meshes = group.children.filter(
      (child): child is THREE.Mesh =>
        child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh),
    );
    for (const mesh of meshes) {
      const parts = sectionMesh(mesh, sections);
      if (parts.length <= 1) continue;
      group.remove(mesh);
      for (const part of parts) {
        extra.push(part.geometry);
        group.add(part);
      }
    }
    return extra;
  }

  function load(definition: LandmarkDefinition) {
    const built = definition.build();
    if (!built) return;
    const sections =
      definition.key === "ponte-25-de-abril" ? sectionLongMeshes(built.group, 2) : [];
    if (sections.length) {
      const dispose = built.dispose.bind(built);
      built.dispose = () => {
        for (const geometry of sections) geometry.dispose();
        dispose();
      };
    }
    built.group.traverse((object) => {
      if (!options.shadows) object.castShadow = false;
    });
    scene.add(built.group);
    const parts: StaticColliderPart[] = [];
    if (built.walls?.getAttribute("position")?.count)
      parts.push({ geometry: built.walls, kind: "wall" });
    if (built.deck) parts.push({ geometry: built.deck, kind: "deck" });
    if (built.ground) parts.push({ geometry: built.ground, kind: "ground" });
    if (parts.length) physics?.addStatic(definition.key, parts);
    live.set(definition.key, built);
    const anchor = interiorAnchorFor(definition.key, built);
    if (anchor) anchors.set(definition.key, anchor);
  }

  function unload(key: string) {
    const built = live.get(key);
    if (!built) return;
    scene.remove(built.group);
    physics?.removeStatic(key);
    built.dispose();
    live.delete(key);
    anchors.delete(key);
  }

  return {
    /** Checks distances twice a second and animates loaded models every frame. */
    update(focus: Vec2, seconds: number) {
      for (const built of live.values()) built.update?.(seconds);
      timer += seconds;
      if (timer < 0.5) return;
      timer = 0;
      drainCaptured();
      for (const definition of definitions) {
        const distance = definition.distance(focus);
        const loaded = live.has(definition.key);
        if (!loaded && distance < definition.buildRadius) {
          if (definition.requires?.some((id) => !streamer.loaded.has(id))) continue;
          load(definition);
        } else if (loaded && distance > definition.buildRadius + 400) unload(definition.key);
      }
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
    /** Street entrances for the enterable landmarks that are currently loaded. */
    interiorAnchors() {
      return [...anchors.values()];
    },
    /** Hides the ambient Santa Justa cabins while the ride cabin is in use. */
    setLiftRide(active: boolean) {
      live.get("santa-justa")?.setRide?.(active);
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
    },
    dispose() {
      for (const key of [...live.keys()]) unload(key);
      anchors.clear();
      materials.matte.dispose();
      materials.metal.dispose();
      materials.glow.dispose();
    },
  };
}
export type LisbonLandmarkSet = ReturnType<typeof createLisbonLandmarkSet>;
