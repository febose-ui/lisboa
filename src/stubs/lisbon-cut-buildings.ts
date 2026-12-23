import type { Vec2 } from "../contracts";
import type { WholeBuilding } from "../world/buildings";
import { fetchGzipAsset, fetchJsonAsset } from "./lisbon-json";
import { decodeCutBuildings, type CutBuildingsData } from "./lisbon-supplements";

function ring(flat: readonly number[]): Vec2[] {
  const points: Vec2[] = [];
  for (let index = 0; index + 1 < flat.length; index += 2)
    points.push({ x: flat[index]!, z: flat[index + 1]! });
  return points;
}

/**
 * Whole outlines of the buildings that tile lines cut, from
 * `scripts/build-lisbon-cut-buildings.mjs`. Without the file those buildings
 * keep flat roofs, one part per tile.
 */
export async function loadCutBuildings(
  base: URL,
): Promise<((id: string) => WholeBuilding | undefined) | undefined> {
  const binary = await fetchGzipAsset(new URL("cut-buildings.bin", base));
  if (binary) {
    const lookup = decodeCutBuildings(binary);
    if (lookup) return lookup;
  }
  const data = await fetchJsonAsset<CutBuildingsData>(new URL("cut-buildings.json", base));
  if (!data || data.version !== 1) return undefined;
  const entries = new Map(Object.entries(data.buildings));
  return (id) => {
    const entry = entries.get(id);
    if (!entry) return undefined;
    const [[low, high, storeys], outer, ...holes] = entry;
    return {
      ground: [low, high],
      ...(storeys ? { storeys } : {}),
      footprint: { outer: ring(outer), holes: holes.map(ring) },
    };
  };
}
