export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface Vec3 extends Vec2 {
  readonly y: number;
}

export interface BoundsXZ {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export interface GeographicPoint {
  readonly latitude: number;
  readonly longitude: number;
}

export const CRS = "EPSG:32629" as const;
export const ORIGIN = { latitude: 38.707616, longitude: -9.13649 } as const;
export const ORIGIN_UTM = { easting: 488132.60158269166, northing: 4284340.070580035 } as const;
export const GEOGRAPHIC_BOUNDS = { south: 38.68, west: -9.25, north: 38.78, east: -9.12 } as const;
export const CHUNK_SIZE = 250;

export type ChunkId = `${number},${number}`;

export function chunkIdAt({ x, z }: Vec2): ChunkId {
  return `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
}

export function chunkBounds(column: number, row: number): BoundsXZ {
  return {
    minX: column * CHUNK_SIZE,
    minZ: row * CHUNK_SIZE,
    maxX: (column + 1) * CHUNK_SIZE,
    maxZ: (row + 1) * CHUNK_SIZE,
  };
}
