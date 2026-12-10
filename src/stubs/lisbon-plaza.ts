import type { GeoArea, WorldChunk } from "../contracts";

export async function loadPracaPaving(manifestUrl: URL): Promise<GeoArea | undefined> {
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

export function addPracaPaving(chunk: WorldChunk, plaza: GeoArea | undefined): WorldChunk {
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
  return { ...chunk, landuse: [plaza, ...chunk.landuse] };
}
