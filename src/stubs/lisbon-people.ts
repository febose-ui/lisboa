import type { Scene } from "three";
import {
  createPedestrianBatch,
  createPedestrianSystem,
  type PedestrianSimulation,
} from "../ai/peds";
import type {
  ChunkId,
  ChunkStreamer,
  NavData,
  TerrainSampler,
  Vec2,
  Vec3,
  WorldChunk,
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

function walkNetwork(chunk: WorldChunk, terrain: TerrainSampler): NavData {
  const points = new Map<string, Vec3>();
  const links: { from: string; to: string }[] = [];
  const add = (point: Vec2) => {
    const { x, z } = point;
    const id = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (!points.has(id)) points.set(id, { x, z, y: terrain.getHeightAt(x, z) ?? 0 });
    return id;
  };
  function link(a: Vec2, b: Vec2) {
    const from = add(a);
    const to = add(b);
    if (from !== to) links.push({ from, to });
  }

  for (const road of chunk.roads) {
    if (road.layer !== 0 || road.bridge || road.tunnel) continue;
    if (road.class !== "pedestrian" && road.class !== "path") continue;
    // Subdivide so long pedestrian streets (Rua Augusta) get people along their
    // whole length rather than only at the sparse OSM vertices; park paths stay sparser.
    const spacingM = road.class === "pedestrian" ? 6 : 12;
    let previous: Vec2 | undefined;
    for (const point of road.points) {
      if (previous) {
        const length = Math.hypot(point.x - previous.x, point.z - previous.z);
        const pieces = Math.max(1, Math.round(length / spacingM));
        let from = previous;
        for (let i = 1; i <= pieces; i++) {
          const t = i / pieces;
          const to =
            i === pieces
              ? point
              : {
                  x: previous.x + (point.x - previous.x) * t,
                  z: previous.z + (point.z - previous.z) * t,
                };
          link(from, to);
          from = to;
        }
      }
      previous = point;
    }
  }
  // Squares get a coarser grid so they do not soak up every spawn in the tile.
  const spacing = 12;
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
  // Pedestrian streets like Rua Augusta fill up; quiet tiles stay sparse.
  const peoplePerTile = 120;
  const maxTiles = 6;
  const batch = createPedestrianBatch(
    {
      *agents() {
        for (const crowd of crowds.values()) yield* crowd.agents();
      },
    },
    { capacity: peoplePerTile * maxTiles, cullDistance: 205 },
  );
  batch.object3D.name = "Lisbon pedestrians";
  scene.add(batch.object3D);
  let nextRefresh = 0;
  const empty = new Set<ChunkId>();
  streamer.onUnload(({ id }) => {
    crowds.delete(id);
    empty.delete(id);
  });
  return {
    update(deltaSeconds: number, focus: Vec3, hazards: readonly Vec3[]) {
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
            });
            crowd.spawnCrowd(Math.min(peoplePerTile, Math.ceil(navData.nodes.length / 1.5)));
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
      return batch.update(focus, deltaSeconds);
    },
    /** Punch or shove: knocks the nearest person in front down; onlookers flee. */
    strike(from: Vec3, direction: { x: number; z: number }, reach = 1.4) {
      for (const crowd of crowds.values()) {
        const id = crowd.strike(from, direction, reach);
        if (!id) continue;
        let witnesses = 0;
        for (const other of crowds.values()) witnesses += other.reactTo(from, 16);
        return { id, witnesses };
      }
      return undefined;
    },
    /** People within `radius` metres of a crime or crash run from it. */
    scare(at: Vec3, radius: number) {
      let count = 0;
      for (const crowd of crowds.values()) count += crowd.reactTo(at, radius);
      return count;
    },
    agents() {
      return Array.from(crowds.values(), (crowd) => [...crowd.agents()]).flat();
    },
  };
}
