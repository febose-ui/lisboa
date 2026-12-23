import type { GeoArea, WorldChunk } from "../contracts";
import {
  applyRoadworks,
  isGraded,
  keepGraded,
  parseRoadworks,
  type Roadworks,
} from "../world/terrain/roadworks";

let roadworks: Roadworks | undefined;

/** Ground graded to the roads. Without the file the city keeps its surveyed ground. */
async function loadRoadworks(manifestUrl: URL): Promise<Roadworks | undefined> {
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

/** Loads both ground supplements; `addPracaPaving` applies them to each tile. */
export async function loadPracaPaving(manifestUrl: URL): Promise<GeoArea | undefined> {
  const [plaza, works] = await Promise.all([loadPlaza(manifestUrl), loadRoadworks(manifestUrl)]);
  roadworks = works;
  return plaza;
}

async function loadPlaza(manifestUrl: URL): Promise<GeoArea | undefined> {
  try {
    const response = await fetch(new URL("praca-paving.json", manifestUrl));
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      return;
    }

    const area = (await response.json()) as Partial<GeoArea> | null;
    const outer = area?.footprint?.outer;
    if (
      area?.id === "way/677181958" &&
      area.tags?.place === "square" &&
      area.tags.surface === "sett" &&
      Array.isArray(outer) &&
      outer.length >= 3 &&
      outer.every((point) => point && Number.isFinite(point.x) && Number.isFinite(point.z)) &&
      Array.isArray(area.footprint?.holes) &&
      area.footprint.holes.length === 0
    ) {
      return { id: area.id, tags: area.tags, footprint: area.footprint };
    }
  } catch {
    // The local paving asset is optional. The streamed terrain can still load.
    return undefined;
  }
}

/** Grades roads before landmark filtering drops bridge edges, keeping deck indices aligned. */
export function applyRoadworksBeforeLandmarks(chunk: WorldChunk): WorldChunk {
  if (!roadworks || isGraded(chunk)) return chunk;
  return applyRoadworks(chunk, roadworks);
}

export function addPracaPaving(source: WorldChunk, plaza: GeoArea | undefined): WorldChunk {
  const chunk = roadworks && !isGraded(source) ? applyRoadworks(source, roadworks) : source;
  if (!plaza) return chunk;
  const { bounds } = chunk;
  const { outer } = plaza.footprint;
  if (
    outer.every(({ x }) => x <= bounds.minX) ||
    outer.every(({ x }) => x >= bounds.maxX) ||
    outer.every(({ z }) => z <= bounds.minZ) ||
    outer.every(({ z }) => z >= bounds.maxZ) ||
    chunk.landuse.some(({ id }) => id === plaza.id)
  ) {
    return chunk;
  }
  return keepGraded(chunk, { ...chunk, landuse: [plaza, ...chunk.landuse] });
}
