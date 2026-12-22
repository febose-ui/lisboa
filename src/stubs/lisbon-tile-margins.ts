import type { ChunkId, RoadClass } from "../contracts";
import type { SplatSurroundings } from "../world/terrain";

type Tile = readonly [
  buildings: readonly (readonly number[])[],
  roads: readonly (readonly [RoadClass, ...number[]])[],
];

/**
 * Buildings and streets just outside each tile, from
 * `scripts/build-lisbon-tile-margins.mjs`. Without the file the ground can
 * change colour along a tile line.
 */
export async function loadTileMargins(
  base: URL,
): Promise<((id: ChunkId) => SplatSurroundings | undefined) | undefined> {
  const response = await fetch(new URL("tile-margins.json", base)).catch(() => undefined);
  if (!response?.ok || !response.headers.get("content-type")?.includes("application/json"))
    return undefined;
  const data = (await response.json()) as { version: number; tiles: Record<ChunkId, Tile> };
  if (data.version !== 1) return undefined;
  return (id) => {
    const tile = data.tiles[id];
    if (!tile) return undefined;
    const [column = 0, row = 0] = id.split(",").map(Number);
    const x = (value: number) => column * 250 + value / 10;
    const z = (value: number) => row * 250 + value / 10;
    return {
      buildings: tile[0].map(([minX = 0, minZ = 0, maxX = 0, maxZ = 0]) => ({
        minX: x(minX),
        minZ: z(minZ),
        maxX: x(maxX),
        maxZ: z(maxZ),
      })),
      roads: tile[1].map(([kind, ...flat]) => ({
        class: kind,
        points: Array.from({ length: flat.length / 2 }, (_, index) => ({
          x: x(flat[index * 2]!),
          z: z(flat[index * 2 + 1]!),
        })),
      })),
    };
  };
}
