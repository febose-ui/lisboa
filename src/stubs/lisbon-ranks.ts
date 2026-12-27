import type { Vec2, WorldChunk } from "../contracts";
import { insideBuilding, nearestRoad } from "../game/placement";

/**
 * Kerbside spots for the hire ranks (R7 C11): the taxi at Rossio and the
 * tuk-tuk at the Sé wait parked at the kerb of the nearest ordinary street, so
 * a fare always has its vehicle.
 */

const STREETS = new Set([
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
] as const);

export interface RankSpot {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

/** The kerb on the right of travel by the nearest street to `anchor`, or undefined until loaded. */
export function fitRankSpot(anchor: Vec2, chunks: Iterable<WorldChunk>): RankSpot | undefined {
  const all = [...chunks];
  const road = nearestRoad(all, anchor, { maxDistance: 70, classes: STREETS, groundOnly: true });
  if (!road) return undefined;
  // Right of travel: (−dz, dx) for forward (dx, dz) = (−sin h, −cos h).
  const rightX = Math.cos(road.heading);
  const rightZ = -Math.sin(road.heading);
  const kerb = Math.max(1.2, Math.min(5, Math.max(1, road.edge.lanes) * 1.6 - 1.1));
  for (const offset of [kerb, kerb * 0.6, 0]) {
    const spot = { x: road.x + rightX * offset, z: road.z + rightZ * offset };
    if (!insideBuilding(all, spot, 1.2)) return { ...spot, heading: road.heading };
  }
  return undefined;
}
