import type { WorldChunk } from "../contracts";
import { applyRoadworks, isGraded, parseRoadworks } from "../world/terrain/roadworks";
import type { Roadworks } from "../world/terrain/roadworks";

/**
 * Ground graded to the streets by scripts/build-lisbon-roadworks.mjs. The file is
 * optional: without it the city keeps its surveyed, bumpier ground.
 */
export async function loadRoadworks(manifestUrl: URL): Promise<Roadworks | undefined> {
  try {
    const response = await fetch(new URL("roadworks.bin", manifestUrl));
    // A development server answers a missing file with the start page.
    if (!response.ok || response.headers.get("content-type")?.includes("text/html")) return;
    return await parseRoadworks(new Uint8Array(await response.arrayBuffer()));
  } catch (error) {
    console.warn("Could not load the graded ground", error);
    return undefined;
  }
}

/** Run before any step that drops road edges: deck heights go by position in `chunk.roads`. */
export function gradeChunk(chunk: WorldChunk, roadworks: Roadworks | undefined): WorldChunk {
  return roadworks && !isGraded(chunk) ? applyRoadworks(chunk, roadworks) : chunk;
}
