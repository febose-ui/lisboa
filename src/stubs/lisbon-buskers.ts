import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type {
  ChunkId,
  ChunkStreamer,
  GameClock,
  TerrainSampler,
  Vec2,
  WorldChunk,
} from "../contracts";
import { insideBuilding } from "../game/placement";
import { roadProfile } from "../world/roads/profile";
import { districtAt } from "../world/districts";
import { buskersPlay, STREET_MUSIC_DISTRICTS } from "./lisbon-rhythm";

/**
 * Street musicians in Alfama, Baixa, Chiado, the Castelo and Bairro Alto
 * (R7 C9). Each streamed tile in those districts picks a spot or two on its
 * longest pedestrian streets, back to the wall at the edge of the paving, and a
 * musician plays there through the day: a guitarist or an accordion player
 * with an open case in front. One vertex-coloured mesh per musician; original
 * low-poly figures. The nearest one drives the guitar layer of the ambience.
 */

export type BuskerInstrument = "guitar" | "accordion";

export interface BuskerSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Facing, radians (0 faces −Z): towards the street centre. */
  readonly heading: number;
  readonly instrument: BuskerInstrument;
  readonly district: string;
}

const WALKING = new Set(["pedestrian", "living_street"]);
const MIN_EDGE_M = 30;
/** A walking street this long always gets its musician. */
const BOULEVARD_M = 140;

/** No building footprint within a metre of `point`. */
export function clearOfBuildings(chunks: Iterable<WorldChunk>, point: Vec2) {
  return !insideBuilding(chunks, point, 1.1);
}

function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Where musicians stand on `chunk`: the middle of its longest walking streets
 * in a music district, a step in from the edge, never inside a building.
 */
export function planBuskers(
  chunk: WorldChunk,
  chunks: Iterable<WorldChunk> = [chunk],
  districtOf: (point: Vec2) => string = (point) => districtAt(point).id,
): BuskerSpot[] {
  const candidates: { spot: BuskerSpot; length: number }[] = [];
  const { minX, maxX, minZ, maxZ } = chunk.bounds;
  for (const edge of chunk.roads) {
    if (!WALKING.has(edge.class) || edge.tunnel || edge.bridge) continue;
    let longest = 0;
    let at = -1;
    let total = 0;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1]!;
      const b = edge.points[i]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      total += length;
      if (length > longest) {
        longest = length;
        at = i;
      }
    }
    if (total < MIN_EDGE_M || longest < 12 || at < 0) continue;
    const a = edge.points[at - 1]!;
    const b = edge.points[at]!;
    const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    if (mid.x < minX || mid.x >= maxX || mid.z < minZ || mid.z >= maxZ) continue;
    const district = districtOf(mid);
    if (!STREET_MUSIC_DISTRICTS.has(district)) continue;
    const dx = (b.x - a.x) / longest;
    const dz = (b.z - a.z) / longest;
    const h = hash(edge.id);
    // Right of travel is (−dz, dx); stand a step in from the paving edge, on
    // whichever side leaves the musician and the open case clear of walls.
    const inset = Math.max(0.9, Math.min(3, roadProfile(edge).width / 2 - 1.1));
    const along = ((h >>> 3) % 7) - 3;
    const first = h & 1 ? 1 : -1;
    let placed: { spot: Vec2; side: number } | undefined;
    for (const side of [first, -first]) {
      const spot = {
        x: mid.x + dx * along - dz * inset * side,
        z: mid.z + dz * along + dx * inset * side,
      };
      const caseAt = { x: spot.x + dz * side * 0.7, z: spot.z - dx * side * 0.7 };
      if (!clearOfBuildings(chunks, spot) || !clearOfBuildings(chunks, caseAt)) continue;
      placed = { spot, side };
      break;
    }
    if (!placed) continue;
    const { spot, side } = placed;
    // Face the street centre: from the spot back towards the line.
    const towardX = dz * side;
    const towardZ = -dx * side;
    candidates.push({
      length: total,
      spot: {
        id: `busker:${edge.id}`,
        ...spot,
        heading: Math.atan2(-towardX, -towardZ),
        instrument: (h >>> 7) % 3 === 0 ? "accordion" : "guitar",
        district,
      },
    });
  }
  candidates.sort((p, q) => q.length - p.length);
  const best = candidates[0];
  if (!best) return [];
  // One musician on a tile at most, and only on every other tile unless it has
  // a long walking street like Rua Augusta: buskers are a find, not a fence.
  if (best.length < BOULEVARD_M && hash(chunk.id) % 2 === 1) return [];
  return [best.spot];
}

const SHIRTS = [0x2f4858, 0x7a3b2e, 0x3d5a40, 0x6b5a7a, 0xd8cfc0, 0x24272b];
const SKIN = [0xc79a7a, 0x9a6b4f, 0xe0b897, 0x6e4a36];

function painted(geometry: BufferGeometry, colour: number, matrix: Matrix4) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.applyMatrix4(matrix);
  const c = new Color(colour);
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new Float32BufferAttribute(colours, 3));
  g.deleteAttribute("uv");
  return g;
}

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().makeRotationFromEuler(new Euler(rx, ry, rz)).setPosition(x, y, z);

/** The figure, instrument and case as one geometry; local −Z is the front. */
export function buskerGeometry(spot: Pick<BuskerSpot, "id" | "instrument">) {
  const h = hash(spot.id);
  const shirt = SHIRTS[h % SHIRTS.length]!;
  const skin = SKIN[(h >>> 4) % SKIN.length]!;
  const trousers = 0x2a2d33;
  const parts: BufferGeometry[] = [];
  const box = (w: number, hgt: number, d: number, colour: number, m: Matrix4) =>
    parts.push(painted(new BoxGeometry(w, hgt, d), colour, m));
  // Legs, torso, head and a flat cap.
  box(0.16, 0.82, 0.18, trousers, at(-0.11, 0.41, 0));
  box(0.16, 0.82, 0.18, trousers, at(0.11, 0.41, 0));
  box(0.44, 0.62, 0.24, shirt, at(0, 1.13, 0));
  parts.push(painted(new SphereGeometry(0.12, 10, 8), skin, at(0, 1.58, 0)));
  parts.push(
    painted(
      new CylinderGeometry(0.13, 0.14, 0.07, 12),
      (h >>> 9) & 1 ? 0x3a3127 : 0x1d2026,
      at(0, 1.7, -0.02),
    ),
  );
  box(0.3, 0.02, 0.12, 0x2b2620, at(0, 1.67, -0.13));
  // Upper arms down, forearms forward to the instrument.
  box(0.11, 0.34, 0.12, shirt, at(-0.27, 1.22, -0.02, 0.2));
  box(0.11, 0.34, 0.12, shirt, at(0.27, 1.22, -0.02, 0.2));
  if (spot.instrument === "guitar") {
    // Body across the belly, neck up to the player's left.
    parts.push(
      painted(new CylinderGeometry(0.2, 0.2, 0.09, 14), 0xa8703a, at(0.06, 1.0, -0.2, Math.PI / 2)),
    );
    parts.push(
      painted(
        new CylinderGeometry(0.06, 0.06, 0.095, 10),
        0x2a1d12,
        at(0.06, 1.0, -0.205, Math.PI / 2),
      ),
    );
    box(0.07, 0.62, 0.04, 0x4a3020, at(-0.22, 1.22, -0.21, 0, 0, 1.05));
    box(0.1, 0.26, 0.1, skin, at(-0.36, 1.27, -0.2, 0.9, 0, 0.6));
    box(0.1, 0.26, 0.1, skin, at(0.2, 1.02, -0.16, 0.9, 0, -0.5));
  } else {
    // Accordion: keyboard side, bellows and the bass end at chest height.
    box(0.12, 0.36, 0.22, 0xf0ece0, at(-0.2, 1.08, -0.24));
    box(0.2, 0.34, 0.2, 0x8a1f2a, at(0, 1.08, -0.24));
    box(0.1, 0.36, 0.22, 0x1d1d22, at(0.2, 1.08, -0.24));
    box(0.1, 0.24, 0.1, skin, at(-0.26, 1.06, -0.2, 0.6));
    box(0.1, 0.24, 0.1, skin, at(0.26, 1.06, -0.2, 0.6));
  }
  // Open case on the paving in front, lined in red, with a few coins.
  box(0.86, 0.06, 0.34, 0x1f1a16, at(0, 0.03, -0.55));
  box(0.78, 0.02, 0.28, 0x7c1d24, at(0, 0.065, -0.55));
  for (let i = 0; i < 4; i++)
    box(
      0.05,
      0.012,
      0.05,
      0xd8b45a,
      at(-0.2 + i * 0.13, 0.08, -0.53 + ((h >>> (i + 2)) & 1) * 0.06),
    );
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

let material: MeshLambertMaterial | undefined;
let users = 0;

export function createBuskers(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  clock: GameClock,
) {
  const placed = new Map<ChunkId, { spot: BuskerSpot; mesh: Mesh }[]>();
  const root = new Group();
  root.name = "lisbon:buskers";
  scene.add(root);
  material ??= new MeshLambertMaterial({ vertexColors: true });
  users++;
  let time = 0;

  function place(chunk: WorldChunk) {
    if (placed.has(chunk.id)) return;
    const spots = planBuskers(chunk, streamer.loaded.values());
    const entries = spots.flatMap((spot) => {
      const y = terrain.getHeightAt(spot.x, spot.z);
      if (y === undefined) return [];
      const mesh = new Mesh(buskerGeometry(spot), material);
      mesh.name = spot.id;
      mesh.position.set(spot.x, y, spot.z);
      mesh.rotation.y = spot.heading;
      mesh.castShadow = true;
      root.add(mesh);
      return [{ spot, mesh }];
    });
    placed.set(chunk.id, entries);
  }
  function remove(id: ChunkId, mesh: Mesh) {
    root.remove(mesh);
    mesh.geometry.dispose();
    const entries = placed.get(id);
    if (entries)
      placed.set(
        id,
        entries.filter((entry) => entry.mesh !== mesh),
      );
  }
  for (const chunk of streamer.loaded.values()) place(chunk);
  const offLoad = streamer.onLoad((chunk) => {
    // A wall on a neighbouring tile that streamed in later can stand where a
    // musician was placed: drop the ones it covers.
    for (const [id, entries] of placed)
      for (const { spot, mesh } of entries) if (!clearOfBuildings([chunk], spot)) remove(id, mesh);
    place(chunk);
  });
  const offUnload = streamer.onUnload(({ id }) => {
    for (const { mesh } of placed.get(id) ?? []) {
      root.remove(mesh);
      mesh.geometry.dispose();
    }
    placed.delete(id);
  });

  function* playing() {
    const hour = clock.state.timeOfDay;
    for (const entries of placed.values())
      for (const entry of entries) if (buskersPlay(entry.spot.district, hour)) yield entry;
  }

  return {
    /** Musicians on the loaded tiles and whether each is playing now, for QA. */
    get spots() {
      const hour = clock.state.timeOfDay;
      return [...placed.values()].flat().map(({ spot }) => ({
        ...spot,
        playing: buskersPlay(spot.district, hour),
      }));
    },
    /** Footprints the crowd walks round. */
    *obstacles() {
      for (const { spot, mesh } of playing())
        yield {
          position: { x: spot.x, y: mesh.position.y, z: spot.z },
          heading: spot.heading,
          halfLength: 0.75,
          halfWidth: 0.55,
        };
    },
    /** Distance to the nearest playing musician within `reach` metres. */
    nearest(point: Vec2, reach = 60) {
      let best: { x: number; z: number; distance: number } | undefined;
      for (const { spot } of playing()) {
        const distance = Math.hypot(spot.x - point.x, spot.z - point.z);
        if (distance < reach && (!best || distance < best.distance))
          best = { x: spot.x, z: spot.z, distance };
      }
      return best;
    },
    update(deltaSeconds: number, focus: Vec2) {
      time += deltaSeconds;
      const hour = clock.state.timeOfDay;
      for (const entries of placed.values())
        for (const { spot, mesh } of entries) {
          const on = buskersPlay(spot.district, hour);
          const near = Math.hypot(spot.x - focus.x, spot.z - focus.z) < 220;
          mesh.visible = on && near;
          if (!mesh.visible) continue;
          // Sway with the music: a slow lean and a beat in the shoulders.
          const phase = time * (spot.instrument === "guitar" ? 2.1 : 1.5) + spot.x;
          mesh.rotation.z = Math.sin(phase) * 0.035;
          mesh.rotation.y = spot.heading + Math.sin(phase * 0.5) * 0.09;
        }
    },
    dispose() {
      offLoad?.();
      offUnload?.();
      for (const entries of placed.values())
        for (const { mesh } of entries) mesh.geometry.dispose();
      placed.clear();
      scene.remove(root);
      if (--users === 0) {
        material?.dispose();
        material = undefined;
      }
    },
  };
}
