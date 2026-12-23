import type { ChunkId, GeoSource } from "../contracts";
import type { InventoryPoint } from "../world/props";
import { fetchJsonAsset } from "./lisbon-json";

export interface StreetInventoryTile {
  readonly trees: readonly InventoryPoint[];
  readonly lamps: readonly InventoryPoint[];
}

interface StreetInventoryIndex {
  readonly version: 1;
  readonly sources: readonly GeoSource[];
  readonly tiles: readonly ChunkId[];
}

async function getInventoryJson<T>(url: URL, signal?: AbortSignal): Promise<T | undefined> {
  try {
    const response = await fetch(url, { signal });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
      return undefined;
    return (await response.json()) as T;
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
}

export async function loadStreetInventory(manifestUrl: URL) {
  const base = new URL("street-inventory/", manifestUrl);
  const index = await fetchJsonAsset<StreetInventoryIndex>(new URL("index.json", base));
  if (index?.version !== 1 || !Array.isArray(index.tiles) || !Array.isArray(index.sources)) return;
  const tileIds = new Set(index.tiles);
  return {
    sources: index.sources,
    async getTile(id: ChunkId, signal: AbortSignal) {
      if (!tileIds.has(id)) return;
      const tile = await getInventoryJson<StreetInventoryTile>(new URL(`${id}.json`, base), signal);
      if (tile && Array.isArray(tile.trees) && Array.isArray(tile.lamps)) return tile;
    },
  };
}
