import type {
  BoundsXZ,
  ChunkId,
  GeoArea,
  HeightGrid,
  RoadClass,
  RoadEdge,
  WorldChunk,
} from "../../contracts";

export function makeGrid(
  bounds: BoundsXZ,
  columns: number,
  rows: number,
  samples: readonly (number | null)[],
): HeightGrid {
  return { bounds, columns, rows, samples };
}

export function flatGrid(bounds: BoundsXZ, columns: number, rows: number, height = 0): HeightGrid {
  return makeGrid(bounds, columns, rows, new Array(columns * rows).fill(height));
}

export function rampGrid(
  bounds: BoundsXZ,
  columns: number,
  rows: number,
  heightAt: (x: number, z: number) => number,
): HeightGrid {
  const samples: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = bounds.minX + (column * (bounds.maxX - bounds.minX)) / (columns - 1);
      const z = bounds.minZ + (row * (bounds.maxZ - bounds.minZ)) / (rows - 1);
      samples.push(heightAt(x, z));
    }
  }
  return makeGrid(bounds, columns, rows, samples);
}

export function makeChunk(
  id: ChunkId,
  heightmap: HeightGrid,
  extras: {
    roads?: readonly RoadEdge[];
    landuse?: readonly GeoArea[];
    buildings?: readonly GeoArea[];
    lod?: 0 | 1 | 2;
  } = {},
): WorldChunk {
  return {
    id,
    bounds: heightmap.bounds,
    lod: extras.lod ?? 0,
    terrain: { mesh: null, heightmap },
    roads: extras.roads ?? [],
    buildings: extras.buildings ?? [],
    props: [],
    landuse: extras.landuse ?? [],
    water: [],
    navData: { nodes: [], links: [] },
  };
}

export function makeRoad(
  id: string,
  points: readonly { x: number; z: number; y?: number }[],
  roadClass: RoadClass = "residential",
): RoadEdge {
  const lifted = points.map((point) => ({ x: point.x, y: point.y ?? 0, z: point.z }));
  return {
    id,
    from: `${id}:a`,
    to: `${id}:b`,
    points: lifted,
    class: roadClass,
    lanes: 2,
    oneway: "both",
    speedKph: 30,
    layer: 0,
    bridge: false,
    tunnel: false,
  };
}

export function makeArea(
  id: string,
  tags: Record<string, string>,
  minX: number,
  minZ: number,
  maxX: number,
  maxZ: number,
): GeoArea {
  return {
    id,
    tags,
    footprint: {
      outer: [
        { x: minX, z: minZ },
        { x: maxX, z: minZ },
        { x: maxX, z: maxZ },
        { x: minX, z: maxZ },
      ],
      holes: [],
    },
  };
}
