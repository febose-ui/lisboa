import type { PedestrianExit, PedestrianSimulation } from "../ai/peds/system";
import type { ChunkId, NavData, Vec2, WorldChunk } from "../contracts";
import { chunkIdAt } from "../contracts";
import { indexFootprints } from "../world/navigation/footprint-index";

/** Two ends of one street, cut at a tile line, land this close together. */
const SAME_PATH_M = 2.2;
/** Spacing of the grid that covers open squares, anchored to the city origin. */
const SQUARE_GRID_M = 8;
/** Paths shorter than this in all lead nowhere worth walking. */
const SHORTEST_PATH_M = 24;

/** Open ground over the loaded tiles: outside every building and off the water. */
export function openGround(
  loaded: ReadonlyMap<ChunkId, WorldChunk>,
  water?: (x: number, z: number) => boolean | undefined,
) {
  const indexed = new WeakMap<WorldChunk["buildings"], ReturnType<typeof indexFootprints>>();
  function occupied(chunk: WorldChunk | undefined, point: Vec2) {
    if (!chunk) return false;
    let index = indexed.get(chunk.buildings);
    if (!index) {
      // A mass lifted on min_height, an arcade or a covered passage, is open underneath.
      index = indexFootprints(
        chunk.buildings.filter(({ tags }) => !(Number.parseFloat(tags.min_height ?? "0") >= 2.5)),
      );
      indexed.set(chunk.buildings, index);
    }
    return index(point);
  }
  return (point: Vec2) =>
    !occupied(loaded.get(chunkIdAt(point)), point) && !water?.(point.x, point.z);
}

function open(a: Vec2, b: Vec2, clear: (point: Vec2) => boolean) {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.75));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!clear({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })) return false;
  }
  return true;
}

/** The walk network without links through walls or water, and without the scraps they leave. */
export function openPaths(navData: NavData, clear: (point: Vec2) => boolean): NavData {
  const nodes = new Map(navData.nodes.map((node) => [node.id, node]));
  const links = navData.links.filter(({ from, to }) =>
    open(nodes.get(from)!.position, nodes.get(to)!.position, clear),
  );
  const parent = new Map<string, string>();
  const root = (id: string): string => {
    let top = id;
    while (parent.has(top)) top = parent.get(top)!;
    if (top !== id) parent.set(id, top);
    return top;
  };
  for (const { from, to } of links) {
    const a = root(from);
    const b = root(to);
    if (a !== b) parent.set(a, b);
  }
  const lengths = new Map<string, number>();
  for (const { from, to } of links) {
    const a = nodes.get(from)!.position;
    const b = nodes.get(to)!.position;
    const id = root(from);
    lengths.set(id, (lengths.get(id) ?? 0) + Math.hypot(a.x - b.x, a.z - b.z));
  }
  const kept = links.filter(({ from }) => lengths.get(root(from))! >= SHORTEST_PATH_M);
  const used = new Set(kept.flatMap(({ from, to }) => [from, to]));
  return { nodes: navData.nodes.filter(({ id }) => used.has(id)), links: kept };
}

const onGrid = ({ x, z }: Vec2) => x % SQUARE_GRID_M === 0 && z % SQUARE_GRID_M === 0;

/** Where the paths of `from` carry on in the neighbouring tile `to`. */
export function pathExits(
  from: PedestrianSimulation,
  to: PedestrianSimulation,
  clear: (point: Vec2) => boolean,
): Map<string, PedestrianExit> {
  const exits = new Map<string, PedestrianExit>();
  const reach = SQUARE_GRID_M + 0.1;
  const near = (p: Vec2, { minX, maxX, minZ, maxZ }: PedestrianSimulation["bounds"]) =>
    p.x > minX - reach && p.x < maxX + reach && p.z > minZ - reach && p.z < maxZ + reach;
  const targets = [...to.nav.nodes.values()].filter(({ position }) => near(position, from.bounds));
  if (!targets.length) return exits;
  for (const { id, position } of from.nav.nodes.values()) {
    if (!near(position, to.bounds)) continue;
    let best: { nodeId: string; distance: number } | undefined;
    for (const target of targets) {
      const distance = Math.hypot(target.position.x - position.x, target.position.z - position.z);
      const square = distance <= reach && onGrid(position) && onGrid(target.position);
      if (distance > SAME_PATH_M && !square) continue;
      if (best && best.distance <= distance) continue;
      if (open(position, target.position, clear)) best = { nodeId: target.id, distance };
    }
    if (best) exits.set(id, { to, nodeId: best.nodeId });
  }
  return exits;
}
