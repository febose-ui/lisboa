import { augustaPoint } from "./lisbon-terraces";
import { contactShadows } from "./contact-shadows";
import { cityModels } from "./lisbon-models";
import type { Scene } from "three";
import {
  createFigureBatch,
  createPedestrianBatch,
  createPedestrianSystem,
  hashId,
  type PedestrianBatchOptions,
  type PedestrianSimulation,
  type StreetCar,
} from "../ai/peds";
import type {
  ChunkId,
  ChunkStreamer,
  NavData,
  TerrainSampler,
  Vec2,
  Vec3,
  WorldChunk,
  VehicleSpawn,
} from "../contracts";

function inside({ x, z }: Vec2, ring: readonly Vec2[]) {
  let contained = false;
  let b = ring.at(-1);
  if (!b) return false;
  for (const a of ring) {
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z)) {
      contained = !contained;
    }
    b = a;
  }
  return contained;
}

/** True when a straight walk between two points runs through one of the outlines. */
function crosses(a: Vec2, b: Vec2, rings: readonly (readonly Vec2[])[]): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.75));
  for (let i = 0; i <= steps; i++) {
    const point = { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps };
    if (rings.some((ring) => inside(point, ring))) return true;
  }
  return false;
}

/** True when every step of a straight walk stays inside the ring. */
function staysInside(a: Vec2, b: Vec2, ring: readonly Vec2[]): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.75));
  for (let i = 0; i <= steps; i++) {
    const point = { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps };
    if (!inside(point, ring)) return false;
  }
  return true;
}

/** Where people may walk in one tile. Paths through buildings and the river are left out. */
export function walkNetwork(chunk: WorldChunk, terrain: TerrainSampler): NavData {
  const solid = [...chunk.buildings, ...chunk.water].map(({ footprint }) => {
    const { outer } = footprint;
    return {
      footprint,
      minX: Math.min(...outer.map(({ x }) => x)),
      maxX: Math.max(...outer.map(({ x }) => x)),
      minZ: Math.min(...outer.map(({ z }) => z)),
      maxZ: Math.max(...outer.map(({ z }) => z)),
    };
  });
  function blocked(a: Vec2, b: Vec2) {
    for (const { footprint, minX, maxX, minZ, maxZ } of solid) {
      if (
        Math.max(a.x, b.x) < minX ||
        Math.min(a.x, b.x) > maxX ||
        Math.max(a.z, b.z) < minZ ||
        Math.min(a.z, b.z) > maxZ
      )
        continue;
      if (!crosses(a, b, [footprint.outer])) continue;
      // Courtyards are open ground, as long as the whole walk stays in one.
      const courtyard = footprint.holes.find((hole) => inside(a, hole) && inside(b, hole));
      if (courtyard && staysInside(a, b, courtyard)) continue;
      return true;
    }
    return false;
  }
  const points = new Map<string, Vec3>();
  const links: { from: string; to: string }[] = [];
  const add = (point: Vec2) => {
    const { x, z } = point;
    const id = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (!points.has(id)) points.set(id, { x, z, y: terrain.getHeightAt(x, z) ?? 0 });
    return id;
  };
  function link(a: Vec2, b: Vec2) {
    if (blocked(a, b)) return;
    const from = add(a);
    const to = add(b);
    if (from !== to) links.push({ from, to });
  }

  for (const road of chunk.roads) {
    if (road.layer !== 0 || road.bridge || road.tunnel) continue;
    if (road.class !== "pedestrian" && road.class !== "path") continue;
    let previous: Vec2 | undefined;
    for (const point of road.points) {
      if (previous) link(previous, point);
      previous = point;
    }
  }
  // Follow the pedestrian boulevard on either side of the centre line,
  // clear of the café seating and the arch piers. Link at the intersections.
  if (chunk.id === "-1,-1") {
    for (let i = 16; i <= 132; i += 4) {
      for (const side of [-1, 1]) {
        const a = augustaPoint(side * 1.94, i);
        link(a, augustaPoint(side * 1.94, i + 4));
        if (side === 1 && i % 16 === 0) link(a, augustaPoint(-1.94, i));
      }
    }
  }
  const spacing = 8;
  for (const { footprint, tags } of chunk.landuse) {
    if (tags.highway !== "pedestrian") continue;
    const { outer, holes } = footprint;
    const contains = (point: Vec2) =>
      inside(point, outer) && !holes.some((ring) => inside(point, ring));
    const minX = Math.min(...outer.map(({ x }) => x));
    const maxX = Math.max(...outer.map(({ x }) => x));
    const minZ = Math.min(...outer.map(({ z }) => z));
    const maxZ = Math.max(...outer.map(({ z }) => z));
    for (let x = Math.ceil(minX / spacing) * spacing; x < maxX; x += spacing) {
      for (let z = Math.ceil(minZ / spacing) * spacing; z < maxZ; z += spacing) {
        const start = { x, z };
        if (!contains(start)) continue;
        for (const [dx, dz] of [
          [spacing, 0],
          [0, spacing],
        ] as const) {
          const end = { x: x + dx, z: z + dz };
          if (contains({ x: x + dx / 2, z: z + dz / 2 }) && contains(end)) link(start, end);
        }
      }
    }
  }
  return { nodes: Array.from(points, ([id, position]) => ({ id, position })), links };
}

export function createLisbonCrowd(scene: Scene, streamer: ChunkStreamer, terrain: TerrainSampler) {
  const crowds = new Map<ChunkId, PedestrianSimulation>();
  const peoplePerTile = 22;
  const maxTiles = 6;
  const shade = contactShadows(scene, peoplePerTile * maxTiles);
  const source = {
    *agents() {
      for (const crowd of crowds.values()) yield* crowd.agents();
    },
  };
  let cars: readonly StreetCar[] = [];
  const options: PedestrianBatchOptions = {
    capacity: peoplePerTile * maxTiles,
    cullDistance: 205,
    // The sculpts load only on hardware GPUs, which redraw shadows every frame.
    castShadow: !!cityModels.crowd,
    receiveShadow: true,
    groundAt: (x, z) => terrain.getHeightAt(x, z) ?? undefined,
    keepRight: 0.55,
    cars: () => cars,
    onVisible: (position, heading) => shade.add(position, 0.49, 0.38, heading),
  };
  const batch = cityModels.crowd
    ? createFigureBatch(source, cityModels.crowd, options)
    : createPedestrianBatch(source, options);
  batch.object3D.name = "Lisbon pedestrians";
  scene.add(batch.object3D);
  let nextRefresh = 0;
  const empty = new Set<ChunkId>();
  streamer.onUnload(({ id }) => {
    crowds.delete(id);
    empty.delete(id);
  });
  let ejected = 0;
  return {
    /** Puts someone out on the street here, running from whatever is at `from`. */
    flee(position: Vec3, from: Vec3) {
      const near = [...crowds.values()].find((crowd) => crowd.nav.nearest(position, 40));
      if (!near || near.population >= near.maxPedestrians) return;
      const heading = Math.atan2(from.x - position.x, from.z - position.z);
      near.spawn({ id: `driver-${ejected++}`, position, heading });
      near.reactTo(from, Math.hypot(position.x - from.x, position.z - from.z) + 0.5);
    },
    /** Everyone on foot, for the traffic to look out for. */
    *people(): Generator<Vec3> {
      for (const agent of source.agents()) yield agent.state.position;
    },
    update(
      deltaSeconds: number,
      focus: Vec3,
      hazards: readonly Vec3[],
      car: VehicleSpawn,
      walking: boolean,
      traffic: readonly StreetCar[] = [],
    ) {
      cars = traffic;
      nextRefresh -= deltaSeconds;
      if (nextRefresh <= 0) {
        nextRefresh = 0.6;
        const nearby = Array.from(streamer.loaded.values(), (chunk) => {
          const { minX, maxX, minZ, maxZ } = chunk.bounds;
          const dx = Math.max(minX - focus.x, 0, focus.x - maxX);
          const dz = Math.max(minZ - focus.z, 0, focus.z - maxZ);
          return { chunk, distance: Math.hypot(dx, dz) };
        })
          .filter(({ chunk, distance }) => distance < 180 && !empty.has(chunk.id))
          .sort((a, b) => a.distance - b.distance);
        const keep = new Set<ChunkId>();
        for (const { chunk } of nearby) {
          if (!crowds.has(chunk.id)) {
            const navData = walkNetwork(chunk, terrain);
            if (navData.links.length === 0) {
              empty.add(chunk.id);
              continue;
            }
            const crowd = createPedestrianSystem({
              navData,
              maxPedestrians: peoplePerTile,
              spawnIdPrefix: chunk.id,
              // One seed per tile, or every crowd would make the same choices.
              seed: hashId(chunk.id),
              paceVariation: 0.18,
            });
            crowd.spawnCrowd(Math.min(12, Math.ceil(navData.nodes.length / 5)));
            if (chunk.id === "-1,-1") {
              for (let i = 0; i < 10; i++) {
                const pt = augustaPoint((i % 2 ? 1 : -1) * 1.94, 20 + i * 8);
                crowd.spawn({
                  id: "baixa-" + i,
                  position: { ...pt, y: terrain.getHeightAt(pt.x, pt.z) ?? 0 },
                  heading: 0.294 + (i % 2 ? Math.PI : 0),
                });
              }
            }
            crowds.set(chunk.id, crowd);
          }
          keep.add(chunk.id);
          if (keep.size === maxTiles) break;
        }
        for (const id of crowds.keys()) if (!keep.has(id)) crowds.delete(id);
      }
      for (const crowd of crowds.values()) {
        crowd.setHazards(hazards);
        crowd.update(deltaSeconds);
      }
      shade.clear();
      const metrics = batch.update(focus, deltaSeconds, car, walking ? focus : undefined);
      shade.flush();
      return metrics;
    },
  };
}
