import type { ChunkId, WorldChunk } from "../contracts";
import { applyRoadworks, isGraded, parseRoadworks } from "../world/terrain/roadworks";
import type { Roadworks } from "../world/terrain/roadworks";

interface RoadworksIndex {
  readonly version: 1;
  /** Tiles along each side of a region. */
  readonly side: number;
  readonly regions: readonly string[];
}

export interface RoadworksSource {
  /** Grading for the part of the city around a tile. */
  around(id: ChunkId): Promise<Roadworks | undefined>;
}

const MAX_REGIONS = 16;

async function fetchFile(url: URL): Promise<Response | undefined> {
  const response = await fetch(url);
  // A development server answers a missing file with the start page.
  if (!response.ok || response.headers.get("content-type")?.includes("text/html")) return;
  return response;
}

const parse = async (response: Response) =>
  parseRoadworks(new Uint8Array(await response.arrayBuffer()));

/**
 * Ground graded to the streets by scripts/build-lisbon-roadworks.mjs, fetched a
 * region at a time as tiles stream in. It is optional: without it the city keeps
 * its surveyed, bumpier ground. Packs built before the regions have one file.
 */
export async function loadRoadworks(manifestUrl: URL): Promise<RoadworksSource | undefined> {
  try {
    const listed = await fetchFile(new URL("roadworks/index.json", manifestUrl));
    if (!listed) {
      const whole = await fetchFile(new URL("roadworks.bin", manifestUrl));
      const roadworks = whole && (await parse(whole));
      return roadworks && { around: async () => roadworks };
    }
    const { version, side, regions } = (await listed.json()) as RoadworksIndex;
    if (version !== 1) return;
    const known = new Set(regions);
    const loaded = new Map<string, Promise<Roadworks | undefined>>();
    const load = async (region: string) => {
      const file = await fetchFile(new URL(`roadworks/${region}.bin`, manifestUrl));
      if (!file) throw new Error(`Could not load the graded ground of region ${region}`);
      return parse(file);
    };
    return {
      async around(id) {
        const region = id
          .split(",")
          .map((at) => Math.floor(Number(at) / side))
          .join(",");
        if (!known.has(region)) return;
        const loading = loaded.get(region) ?? load(region);
        loaded.delete(region);
        loaded.set(region, loading);
        if (loaded.size > MAX_REGIONS) loaded.delete(loaded.keys().next().value!);
        try {
          return await loading;
        } catch (error) {
          // The next tile to need the region asks for it again.
          if (loaded.get(region) === loading) loaded.delete(region);
          throw error;
        }
      },
    };
  } catch (error) {
    console.warn("Could not load the graded ground", error);
    return undefined;
  }
}

/** Run before any step that drops road edges: deck heights go by position in `chunk.roads`. */
export function gradeChunk(chunk: WorldChunk, roadworks: Roadworks | undefined): WorldChunk {
  return roadworks && !isGraded(chunk) ? applyRoadworks(chunk, roadworks) : chunk;
}
