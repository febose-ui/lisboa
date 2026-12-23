import type { ChunkId } from "../contracts";
import type { SplatSurroundings } from "../world/terrain";
import { fetchGzipAsset, fetchJsonAsset } from "./lisbon-json";
import { decodeTileMargins, type TileMarginsData } from "./lisbon-supplements";

/**
 * Buildings and streets just outside each tile, from
 * `scripts/build-lisbon-tile-margins.mjs`. Without the file the ground can
 * change colour along a tile line.
 */
export async function loadTileMargins(
  base: URL,
): Promise<((id: ChunkId) => SplatSurroundings | undefined) | undefined> {
  const binary = await fetchGzipAsset(new URL("tile-margins.bin", base));
  if (binary) {
    const lookup = decodeTileMargins(binary);
    if (lookup) return lookup;
  }
  const data = await fetchJsonAsset<TileMarginsData>(new URL("tile-margins.json", base));
  if (!data || data.version !== 1) return undefined;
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
