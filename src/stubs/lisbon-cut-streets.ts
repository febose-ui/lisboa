import type { ChunkId, RoadClass, RoadEdge, TravelDirection } from "../contracts";
import { markRoadworksDeck } from "../world/terrain";

/** One street piece; `form` is 1 for a bridge and 2 for a deck from the roadworks. */
type Entry = readonly [
  id: string,
  from: string,
  to: string,
  kind: RoadClass,
  lanes: number,
  oneway: TravelDirection,
  speedKph: number,
  layer: number,
  form: 0 | 1 | 2,
  points: readonly number[],
];

function readEdge(entry: Entry): RoadEdge {
  const [id, from, to, kind, lanes, oneway, speedKph, layer, form, flat] = entry;
  const points = [];
  for (let at = 0; at + 2 < flat.length; at += 3)
    points.push({ x: flat[at]!, y: flat[at + 1]!, z: flat[at + 2]! });
  const edge: RoadEdge = {
    id,
    from,
    to,
    points,
    class: kind,
    lanes,
    oneway,
    speedKph,
    layer,
    bridge: form === 1,
    tunnel: false,
  };
  return form === 2 ? markRoadworksDeck(edge) : edge;
}

/**
 * The street pieces each tile needs from its neighbours to shape junctions on
 * a tile line, from `scripts/build-lisbon-cut-streets.mjs`. Without the file
 * those junctions keep the kerbs of the street cut off beside them.
 */
export async function loadCutStreets(
  base: URL,
): Promise<((id: ChunkId) => readonly RoadEdge[]) | undefined> {
  const response = await fetch(new URL("cut-streets.json", base)).catch(() => undefined);
  if (!response?.ok || !response.headers.get("content-type")?.includes("application/json"))
    return undefined;
  const data = (await response.json()) as {
    version: number;
    edges: readonly Entry[];
    tiles: Record<ChunkId, readonly number[]>;
  };
  if (data.version !== 1) return undefined;
  const read = new Map<number, RoadEdge>();
  return (id) =>
    (data.tiles[id] ?? []).flatMap((index) => {
      const entry = data.edges[index];
      if (!entry) return [];
      let edge = read.get(index);
      if (!edge) read.set(index, (edge = readEdge(entry)));
      return [edge];
    });
}
