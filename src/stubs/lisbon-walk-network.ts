import type {
  NavData,
  RoadEdge,
  TerrainSampler,
  Vec2,
  Vec3,
  WalkLink,
  WorldChunk,
} from "../contracts";
import { roadProfile } from "../world/roads";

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

interface WalkEndpoint {
  readonly road: RoadEdge;
  readonly position: Vec2;
  readonly centre: Vec2;
}

function extendSidewalks(
  chunk: WorldChunk,
  widths: ReadonlyMap<string, number>,
  existing: readonly Vec3[],
  link: (a: Vec2, b: Vec2, crossing?: boolean) => void,
): void {
  const roads = chunk.roads.filter(
    (road) =>
      road.layer === 0 &&
      !road.bridge &&
      !road.tunnel &&
      road.lanes > 0 &&
      road.class !== "motorway" &&
      road.class !== "trunk" &&
      road.class !== "path" &&
      road.class !== "pedestrian",
  );
  const degree = new Map<string, number>();
  const corners = new Map<string, WalkEndpoint[]>();
  const crossingMarks = chunk.props.filter(({ tags }) => tags.highway === "crossing");
  const occupied = chunk.buildings.map(({ footprint }) => ({
    footprint,
    minX: Math.min(...footprint.outer.map((p) => p.x)),
    minZ: Math.min(...footprint.outer.map((p) => p.z)),
    maxX: Math.max(...footprint.outer.map((p) => p.x)),
    maxZ: Math.max(...footprint.outer.map((p) => p.z)),
  }));
  const checked = new Map<string, boolean>();
  function clear(point: Vec2) {
    const key = `${point.x.toFixed(2)},${point.z.toFixed(2)}`;
    const cached = checked.get(key);
    if (cached !== undefined) return cached;
    const free = !occupied.some(
      ({ minX, minZ, maxX, maxZ, footprint }) =>
        point.x >= minX &&
        point.x <= maxX &&
        point.z >= minZ &&
        point.z <= maxZ &&
        inside(point, footprint.outer) &&
        !footprint.holes.some((ring) => inside(point, ring)),
    );
    checked.set(key, free);
    return free;
  }
  function connect(a: Vec2, b: Vec2, crossing = false) {
    if (clear(a) && clear(b) && clear({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }))
      link(a, b, crossing);
  }

  const paths = new Map<string, Vec2[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  for (const point of existing) {
    const key = cell(point.x, point.z);
    const bucket = paths.get(key);
    if (bucket) bucket.push(point);
    else paths.set(key, [point]);
  }
  function connectPath(point: Vec2) {
    let best: Vec2 | undefined;
    let distance = 2.5;
    for (const dx of [-4, 0, 4]) {
      for (const dz of [-4, 0, 4]) {
        for (const other of paths.get(cell(point.x + dx, point.z + dz)) ?? []) {
          const d = Math.hypot(point.x - other.x, point.z - other.z);
          if (d >= distance) continue;
          best = other;
          distance = d;
        }
      }
    }
    if (best) connect(point, best);
  }
  function sidewalk(centre: Vec2, across: Vec2, side: number, halfWidth: number) {
    for (const offset of [1.05, 0.46]) {
      const shift = side * (halfWidth + offset);
      const point = { x: centre.x + across.x * shift, z: centre.z + across.z * shift };
      if (clear(point)) return point;
    }
    return undefined;
  }
  for (const road of roads) {
    degree.set(road.from, 1 + (degree.get(road.from) ?? 0));
    degree.set(road.to, 1 + (degree.get(road.to) ?? 0));
  }
  for (const road of roads) {
    const way = /^(way\/\d+)/u.exec(road.id)?.[1];
    const halfWidth = roadProfile(road, way ? widths.get(way) : undefined).width / 2;
    let previous: (Vec2 | undefined)[] = [];
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1]!;
      const b = road.points[i]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.2) continue;
      const across = { x: -dz / length, z: dx / length };
      const steps = Math.max(1, Math.ceil(length / 8));
      const marks = new Map<number, boolean>();
      for (let j = 0; j <= steps; j++) marks.set(j / steps, false);
      if (i === 1 && (degree.get(road.from) ?? 0) > 2)
        marks.set(Math.min(0.45, 3.8 / length), true);
      if (i === road.points.length - 1 && (degree.get(road.to) ?? 0) > 2)
        marks.set(Math.max(0.55, 1 - 3.8 / length), true);
      for (const { position } of crossingMarks) {
        const x = position.x - a.x;
        const z = position.z - a.z;
        const t = (x * dx + z * dz) / (length * length);
        if (t >= 0 && t <= 1 && Math.abs(x * across.x + z * across.z) < halfWidth)
          marks.set(t, true);
      }
      for (const [t, crossing] of [...marks].sort((a, b) => a[0] - b[0])) {
        const centre = { x: a.x + dx * t, z: a.z + dz * t };
        const sides = [-1, 1].map((side) => sidewalk(centre, across, side, halfWidth));
        for (const [side, point] of sides.entries()) {
          if (!point) continue;
          const last = previous[side];
          if (last) connect(last, point);
          connectPath(point);
          const endNode =
            i === 1 && t === 0
              ? road.from
              : i === road.points.length - 1 && t === 1
                ? road.to
                : undefined;
          if (endNode) {
            const entry = { road, position: point, centre };
            const bucket = corners.get(endNode);
            if (bucket) bucket.push(entry);
            else corners.set(endNode, [entry]);
          }
        }
        if (crossing && sides[0] && sides[1]) connect(sides[0], sides[1], true);
        previous = sides;
      }
    }
  }
  for (const endpoints of corners.values()) {
    for (const [i, a] of endpoints.entries()) {
      for (const b of endpoints.slice(i + 1)) {
        if (
          a.road === b.road ||
          Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 5
        )
          continue;
        const ax = a.position.x - a.centre.x;
        const az = a.position.z - a.centre.z;
        const bx = b.position.x - b.centre.x;
        const bz = b.position.z - b.centre.z;
        if (ax * bx + az * bz >= -0.5) connect(a.position, b.position);
      }
    }
  }
}

export function walkNetwork(
  chunk: WorldChunk,
  terrain: TerrainSampler,
  widths: ReadonlyMap<string, number>,
  water?: (x: number, z: number) => boolean | undefined,
) {
  const points = new Map<string, Vec3>();
  const links: WalkLink[] = [];
  const promenade = new Set<string>();
  const add = (point: Vec2) => {
    const { x, z } = point;
    const id = `${x.toFixed(2)},${z.toFixed(2)}`;
    if (!points.has(id)) points.set(id, { x, z, y: terrain.getHeightAt(x, z) ?? 0 });
    return id;
  };
  function link(a: Vec2, b: Vec2, crossing = false) {
    const from = add(a);
    const to = add(b);
    if (from !== to) links.push({ from, to, ...(crossing ? { crossing: true } : {}) });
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
      // Riverside footpaths are promenades too, not only Rua Augusta. The
      // shore field is sampled a few metres either side of the centreline, so
      // paths behind a narrow grass verge still qualify while park paths do
      // not. Their points receive the extra visitor population in the crowd
      // service, which concentrates life on the Belém and Tagus waterfronts.
      const dirX = length > 0 ? (end.x - start.x) / length : 0;
      const dirZ = length > 0 ? (end.z - start.z) / length : 0;
      let waterfront = false;
      if (water && length > 0) {
        for (const t of [0, 0.5, 1]) {
          const x = start.x + (end.x - start.x) * t;
          const z = start.z + (end.z - start.z) * t;
          for (const reach of [5, 10, 16]) {
            for (const side of [-1, 1]) {
              if (water(x - dirZ * reach * side, z + dirX * reach * side)) waterfront = true;
            }
          }
        }
      }
      let previous: Vec2 = start;
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const next = { x: start.x + (end.x - start.x) * t, z: start.z + (end.z - start.z) * t };
        link(previous, next);
        if (waterfront) {
          promenade.add(add(previous));
          promenade.add(add(next));
        }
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
  extendSidewalks(chunk, widths, [...points.values()], link);
  const navData: NavData = {
    nodes: Array.from(points, ([id, position]) => ({ id, position })),
    links,
  };
  return {
    navData,
    promenade: [...promenade].map((id) => points.get(id)!).sort((a, b) => a.z - b.z),
  };
}
