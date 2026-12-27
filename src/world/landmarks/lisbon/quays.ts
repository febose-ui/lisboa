import type { HeightGrid, Vec2, WorldChunk } from "../../../contracts";
import { preparedHeightGrid, sampleHeight } from "../../terrain/height-grid";
import { isRoadworksDeck, keepGraded } from "../../terrain/roadworks";

/** Lowest believable quay above the river, which is drawn at 0.35 m. */
const QUAY_Y = 1;
/** Sample just either side of a row, so an outline running along it counts. */
const EDGE = 1e-3;

type Span = readonly [from: number, to: number];

/** Stretches of the line at `z` inside a closed ring, its outline included. */
function rowSpans(ring: readonly Vec2[], z: number): Span[] {
  const spans: Span[] = [];
  for (const line of [z - EDGE, z + EDGE]) {
    const crossings: number[] = [];
    let a = ring.at(-1);
    for (const b of ring) {
      if (a && a.z > line !== b.z > line)
        crossings.push(a.x + ((b.x - a.x) * (line - a.z)) / (b.z - a.z));
      a = b;
    }
    crossings.sort((p, q) => p - q);
    for (let i = 1; i < crossings.length; i += 2)
      spans.push([crossings[i - 1]! - EDGE, crossings[i]! + EDGE]);
  }
  return spans;
}

const covers = (spans: readonly Span[], x: number) => spans.some(([a, b]) => x >= a && x <= b);

/**
 * GLO-30 is noisy beside the Tagus and drops some dry quays to -9 m, which
 * drags roads and lawns below the river. Lift those samples and leave the bed
 * under mapped water alone. Water is clipped at tile edges, so counting its
 * outline as wet gives both tiles the same height along the edge they share.
 * Exactly 0 is open river beyond the survey, without mapped water.
 * Run after the roadworks: their changes start from the ground as published.
 */
export function raiseDryGround(chunk: WorldChunk): WorldChunk {
  const grid: HeightGrid | undefined = (chunk as Partial<WorldChunk>).terrain?.heightmap;
  if (!grid) return chunk;
  const { bounds, rows, columns, samples } = grid;
  const low = (surface: number | null): surface is number =>
    surface !== null && surface < QUAY_Y && Math.abs(surface) > 0.01;
  if (!samples.some(low)) return chunk;
  let row = -1;
  let water: { outer: Span[]; holes: Span[][] }[] = [];
  const raised = samples.map((surface, index) => {
    if (!low(surface)) return surface;
    const at = Math.floor(index / columns);
    if (at !== row) {
      row = at;
      const z = bounds.minZ + ((bounds.maxZ - bounds.minZ) * row) / (rows - 1);
      water = chunk.water.map(({ footprint }) => ({
        outer: rowSpans(footprint.outer, z),
        holes: footprint.holes.map((hole) => rowSpans(hole, z)),
      }));
    }
    const x = bounds.minX + ((bounds.maxX - bounds.minX) * (index % columns)) / (columns - 1);
    const wet = water.some(
      ({ outer, holes }) => covers(outer, x) && !holes.some((hole) => covers(hole, x)),
    );
    return wet ? surface : QUAY_Y;
  });
  const heightmap = { ...grid, samples: raised };
  const ground = preparedHeightGrid(heightmap);
  const roads = chunk.roads.map((edge) => {
    if (edge.bridge || edge.tunnel || edge.id.startsWith("ramp:") || isRoadworksDeck(edge))
      return edge;
    if (!edge.points.some(({ y }) => y < QUAY_Y)) return edge;
    const points = edge.points.map((p) =>
      p.y < QUAY_Y ? { ...p, y: Math.max(p.y, sampleHeight(ground, p.x, p.z) ?? p.y) } : p,
    );
    return { ...edge, points };
  });
  return keepGraded(chunk, { ...chunk, terrain: { ...chunk.terrain, heightmap }, roads });
}
