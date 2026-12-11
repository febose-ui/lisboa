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

function walkNetwork(chunk: WorldChunk, terrain: TerrainSampler) {
  const points = new Map<string, Vec3>();
  const links: { from: string; to: string }[] = [];
  const promenade = new Set<string>();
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
    for (let i = 1; i < road.points.length; i++) {
      const start = road.points[i - 1]!;
      const end = road.points[i]!;
      const length = Math.hypot(end.x - start.x, end.z - start.z);
      const steps = Math.max(1, Math.ceil(length / 6));
      const busy = road.name === "Rua Augusta" && length > 4;
      const rightX = busy ? (start.z - end.z) / length : 0;
      const rightZ = busy ? (end.x - start.x) / length : 0;
      let previous: Vec2 = start;
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const next = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
        link(previous, next);
        if (busy) {
          for (const side of [-1.4, 1.4]) {
            const a = { x: previous.x + rightX * side, z: previous.z + rightZ * side };
            const b = { x: next.x + rightX * side, z: next.z + rightZ * side };
            link(a, b);
            link(previous, a);
            link(next, b);
            promenade.add(add(a));
            promenade.add(add(b));
          }
        }
        previous = next;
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
  const navData: NavData = {
    nodes: Array.from(points, ([id, position]) => ({ id, position })),
    links,
  };
  return {
    navData,
    promenade: [...promenade].map((id) => points.get(id)!).sort((a, b) => a.z - b.z),
  };
}

export function createLisbonCrowd(scene: Scene, streamer: ChunkStreamer, terrain: TerrainSampler) {
  const crowds = new Map<ChunkId, PedestrianSimulation>();
  const peoplePerTile = 12;
  const promenadeExtra = 8;
  const maxTiles = 6;
  const batch = createPedestrianBatch(
    {
      *agents() {
        for (const crowd of crowds.values()) yield* crowd.agents();
      },
    },
    { capacity: (peoplePerTile + promenadeExtra) * maxTiles, cullDistance: 205 },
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
    *agents() {
      for (const crowd of crowds.values()) yield* crowd.agents();
    },
    strike(position: Vec3, heading: number) {
      let victim: { crowd: PedestrianSimulation; id: string; position: Vec3 } | undefined;
      let nearest = 1.65;
      const forwardX = -Math.sin(heading);
      const forwardZ = -Math.cos(heading);
      for (const crowd of crowds.values()) {
        for (const agent of crowd.agents()) {
          const state = agent.state;
          if (state.activity === "ride" || state.activity === "stumble") continue;
          const x = state.position.x - position.x;
          const z = state.position.z - position.z;
          const distance = Math.hypot(x, z);
          if (
            distance > nearest ||
            Math.abs(state.position.y - position.y) > 1 ||
            forwardX * x + forwardZ * z < distance * 0.55
          )
            continue;
          nearest = distance;
          victim = { crowd, id: state.id, position: state.position };
        }
      }
      if (!victim?.crowd.strike(victim.id, position)) return undefined;
      for (const crowd of crowds.values()) crowd.reactTo(victim.position, 4.8);
      return { pedestrianId: victim.id, position: victim.position };
    },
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
            const { navData, promenade } = walkNetwork(chunk, terrain);
            if (navData.links.length === 0) {
              empty.add(chunk.id);
              continue;
            }
            const crowd = createPedestrianSystem({
              navData,
              maxPedestrians: peoplePerTile + promenadeExtra,
              spawnIdPrefix: chunk.id,
            });
            crowd.spawnCrowd(Math.min(peoplePerTile, Math.ceil(navData.nodes.length / 5)));
            const extra = Math.min(promenadeExtra, Math.floor(promenade.length / 2));
            for (let i = 0; i < extra; i++) {
              const index = Math.floor((i * (promenade.length - 1)) / extra);
              const position = promenade[index]!;
              const next = Math.max(
                0,
                Math.min(promenade.length - 1, index + (i % 2 === 0 ? 4 : -4)),
              );
              const target = promenade[next]!;
              const person = crowd.spawn({
                id: `${chunk.id}-augusta-${i}`,
                position,
                heading: Math.atan2(position.x - target.x, position.z - target.z),
              });
              person.setDestination(target);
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
      return batch.update(focus, deltaSeconds);
    },
  };
}
