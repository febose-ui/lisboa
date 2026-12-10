import type { BoundsXZ, NavData, PedestrianSpawn, Vec2, WorldChunk } from "../../contracts";
import { chunkBounds } from "../../contracts";
import { createSeededRandom } from "./random";

/**
 * Original synthetic walk data. None of these coordinates describe Lisbon; they
 * are deterministic local fixtures for tests, the demo and the transit rider
 * hand-off. Real sidewalks arrive as `WorldChunk.navData` from the lead.
 */
export interface PlazaFixture {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly attribution: "original-cc0";
  readonly navData: NavData;
  readonly bounds: BoundsXZ;
  /** Nodes on the open plaza edge, useful for a visible crowd. */
  readonly plazaEdgeIds: readonly string[];
  readonly spawnPoints: readonly PedestrianSpawn[];
}

export interface PlazaFixtureOptions {
  readonly columns?: number;
  readonly rows?: number;
  readonly spacing?: number;
  readonly seed?: number;
  readonly jitter?: number;
  readonly origin?: Vec2;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Builds an open plaza surrounded by a walkable sidewalk grid. The centre cells
 * are omitted so pedestrians occupy the arcades and the plaza rim instead of
 * standing in an empty block.
 */
export function createPlazaFixture(options: PlazaFixtureOptions = {}): PlazaFixture {
  const columns = clamp(Math.floor(options.columns ?? 12), 3, 48);
  const rows = clamp(Math.floor(options.rows ?? 10), 3, 48);
  const spacing = clamp(options.spacing ?? 7.5, 1, 40);
  const jitter = clamp(options.jitter ?? 0.85, 0, spacing * 0.3);
  const origin = options.origin ?? { x: 5, z: 5 };
  const random = createSeededRandom(options.seed ?? 0x11_2026);

  const openLeft = Math.floor(columns * 0.3);
  const openRight = Math.floor(columns * 0.7);
  const openTop = Math.floor(rows * 0.3);
  const openBottom = Math.floor(rows * 0.7);

  const positions = new Map<string, { x: number; y: number; z: number }>();
  const plazaEdgeIds: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const inner = column > openLeft && column < openRight && row > openTop && row < openBottom;
      if (inner) continue;
      const id = `plaza:${column}:${row}`;
      const x = origin.x + column * spacing + (random() * 2 - 1) * jitter;
      const z = origin.z + row * spacing + (random() * 2 - 1) * jitter;
      positions.set(id, { x, y: 0, z });
      const onRim =
        (row === openTop || row === openBottom) && column >= openLeft && column <= openRight;
      const sideRim =
        (column === openLeft || column === openRight) && row >= openTop && row <= openBottom;
      if (onRim || sideRim) plazaEdgeIds.push(id);
    }
  }

  const links: { from: string; to: string }[] = [];
  const key = (column: number, row: number) => `plaza:${column}:${row}`;
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const id = key(column, row);
      if (!positions.has(id)) continue;
      const east = key(column + 1, row);
      const south = key(column, row + 1);
      if (positions.has(east)) links.push({ from: id, to: east });
      if (positions.has(south)) links.push({ from: id, to: south });
    }
  }

  const nodes = [...positions.entries()]
    .map(([id, position]) => ({ id, position }))
    .sort((a, b) => a.id.localeCompare(b.id));

  let minX = Number.POSITIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;
  for (const node of nodes) {
    minX = Math.min(minX, node.position.x);
    minZ = Math.min(minZ, node.position.z);
    maxX = Math.max(maxX, node.position.x);
    maxZ = Math.max(maxZ, node.position.z);
  }
  const bounds: BoundsXZ = { minX, minZ, maxX, maxZ };

  const spawnPoints: PedestrianSpawn[] = nodes.map((node, index) => ({
    id: `plaza-ped-${String(index).padStart(3, "0")}`,
    position: { ...node.position },
    heading: (index / Math.max(1, nodes.length)) * Math.PI * 2,
  }));

  return {
    id: "fixture:plaza",
    name: "Praça fixture",
    description: "Open plaza rim with four-neighbour sidewalk grid and deterministic jitter.",
    attribution: "original-cc0",
    navData: { nodes, links },
    bounds,
    plazaEdgeIds: [...plazaEdgeIds].sort(),
    spawnPoints,
  };
}

/** Wraps the plaza nav data in a contract `WorldChunk` for streaming integration tests. */
export function createPedestrianChunkFixture(options: PlazaFixtureOptions = {}): WorldChunk {
  const plaza = createPlazaFixture(options);
  const bounds = chunkBounds(0, 0);
  return {
    id: "0,0",
    bounds,
    lod: 0,
    terrain: {
      mesh: null,
      heightmap: {
        bounds,
        columns: 3,
        rows: 3,
        samples: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      },
    },
    roads: [],
    buildings: [],
    props: [],
    landuse: [],
    water: [],
    navData: plaza.navData,
  };
}

/** Takes the first `count` distinct spawn points without mutating the fixture. */
export function takeSpawnPoints(fixture: PlazaFixture, count: number): readonly PedestrianSpawn[] {
  return fixture.spawnPoints.slice(0, Math.max(0, Math.floor(count)));
}
