import type { RoadClass, RoadEdge, TerrainSampler, Vec2, Vec3, WorldChunk } from "../contracts";
import { insideBuilding, nearestRoad, DRIVABLE } from "../game/placement";
import type { Wall } from "../game/wall-visibility";
import { districtAt } from "../world/districts";
import { FACADE_LAYOUT } from "./lisbon-style";
import { roadProfile } from "../world/roads";

export type StreetPiece =
  | "shop"
  | "canopy"
  | "tiles"
  | "mural"
  | "line"
  | "terrace"
  | "bin"
  | "bike"
  | "crate"
  | "flowers"
  | "kiosk";

export interface StreetPlacement extends Vec3 {
  piece: StreetPiece;
  yaw: number;
  scaleX: number;
  scaleY?: number;
  style: number;
}

const streets = new Set<RoadClass>([...DRIVABLE, "pedestrian"]);
const districts = new Set([
  "baixa",
  "chiado",
  "alfama",
  "mouraria",
  "bairro-alto",
  "castelo",
  "cais-do-sodre",
]);
const clearance = {
  terrace: 1.55,
  bin: 0.29,
  bike: 0.34,
  crate: 0.42,
  flowers: 0.36,
  kiosk: 1.25,
};
function hash(x: number, z: number) {
  let h = Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

function carriageway(edge: RoadEdge, widths: ReadonlyMap<string, number>) {
  const way = /^(way\/\d+)/u.exec(edge.id)?.[1];
  return edge.class === "pedestrian"
    ? 2.45
    : roadProfile(edge, way ? widths.get(way) : undefined).width / 2;
}

/** Fixtures project along the outward wall normal. Keep through traffic and
 * the central pedestrian promenade clear, including crossing streets. */
export function planStreetWall(
  wall: Wall,
  chunk: WorldChunk,
  terrain: TerrainSampler,
  widths: ReadonlyMap<string, number>,
): StreetPlacement[] {
  const { width, height, nx, nz } = wall;
  if (width < 3.4 || height < 4.2 || height > 34) return [];
  const count = Math.ceil(width / 8.5);
  const bay = width / count;
  const yaw = Math.atan2(nx, nz);
  const results: StreetPlacement[] = [];
  for (let i = 0; i < count; i++) {
    const distance = (i + 0.5) * bay;
    const x = wall.x - nz * distance,
      z = wall.z + nx * distance;
    const district = districtAt({ x, z }).id;
    if (!districts.has(district) || (Math.abs(x) < 105 && z > -97)) continue;
    const road = nearestRoad(
      [chunk],
      { x: x + nx * 4, z: z + nz * 4 },
      { classes: streets, maxDistance: 9, groundOnly: true },
    );
    if (!road || Math.abs(nx * Math.sin(road.heading) + nz * Math.cos(road.heading)) > 0.52)
      continue;
    const gap = (road.x - x) * nx + (road.z - z) * nz;
    if (gap < 1.6 || gap > 12) continue;
    const seed = hash(x, z);
    const residential = district === "alfama" || district === "mouraria" || district === "castelo";
    const commercial = road.edge.name === "Rua Augusta" || road.edge.name === "Rua Garrett";
    const style = (seed >>> 9) % 12;
    const y = terrain.getHeightAt(x + nx * 0.18, z + nz * 0.18);
    if (y === undefined || y < wall.y - 0.55 || y > wall.y + height - 4) continue;
    const origin = { x, y, z, yaw, style };
    const scaleX = Math.min(1.37, (bay - 0.35) / 5);
    const groundBand = Math.min(FACADE_LAYOUT.maxGroundHeight, height * FACADE_LAYOUT.groundShare);
    // At steep streets the uphill side may have reached the first balcony.
    const available = wall.y + groundBand - y;
    const scaleY = Math.min(0.99 + style * 0.008, (available - 0.05) / 3.48);
    const shop =
      scaleY >= 0.855 &&
      seed % 100 < (commercial ? 88 : residential ? 24 : district === "bairro-alto" ? 53 : 69);
    if (shop) {
      results.push({ ...origin, scaleX, scaleY, piece: "shop" });
      if (gap > 3 && seed % 5 !== 1) results.push({ ...origin, scaleX, scaleY, piece: "canopy" });
    } else {
      // Align a glazed or painted panel with a pier between two openings.
      const columns = Math.max(1, Math.min(32, Math.round(width / FACADE_LAYOUT.bayWidth)));
      const step = width / columns;
      const centre = Math.max(1, Math.min(columns - 1, Math.round(distance / step))) * step;
      const offset = centre - distance;
      if (columns > 1 && available > 2.65 && Math.abs(offset) < bay * 0.45)
        results.push({
          ...origin,
          x: x - nz * offset,
          z: z + nx * offset,
          scaleX: Math.min(0.95, step * 0.335),
          piece: seed % 4 === 0 ? "mural" : "tiles",
        });
    }
    if (
      height >= 8 &&
      y + 5.25 < wall.y + height &&
      ((residential && seed % 6 !== 1) || (district === "bairro-alto" && seed % 3 === 0))
    ) {
      results.push({ ...origin, scaleX, y: Math.max(y + 3.8, wall.y + 4.5), piece: "line" });
    }
    const verge = gap - carriageway(road.edge, widths);
    const choice = (seed >>> 5) % 10;
    const piece: keyof typeof clearance =
      verge > 3.9 && commercial && choice === 7
        ? "kiosk"
        : verge > 3.9 && shop && choice <= 3
          ? "terrace"
          : choice === 7
            ? "bin"
            : choice === 8 || choice === 6
              ? "bike"
              : choice === 9
                ? "crate"
                : "flowers";
    const size = clearance[piece];
    const inset = piece === "terrace" || piece === "kiosk" ? size + 0.5 : size + 0.11;
    if (verge < inset + size || (!commercial && choice < 4 && piece === "flowers")) continue;
    const tangent = inset > 1 ? 0 : bay * 0.32;
    const pos = { x: x + nx * inset - nz * tangent, z: z + nz * inset + nx * tangent };
    if (insideBuilding([chunk], pos, size * 0.85)) continue;
    const nearest = nearestRoad([chunk], pos, {
      classes: streets,
      maxDistance: 14,
      groundOnly: true,
    });
    if (nearest && nearest.distance < carriageway(nearest.edge, widths) + size) continue;
    const ground = terrain.getHeightAt(pos.x, pos.z);
    if (ground === undefined || Math.abs(ground - y) > 0.4) continue;
    results.push({ ...origin, ...pos, y: ground, piece, scaleX: 1 });
  }
  return results;
}

export function nearDoor(p: Vec2, doors: readonly Vec2[]) {
  return doors.some((d) => (d.x - p.x) ** 2 + (d.z - p.z) ** 2 < 4.6 ** 2);
}
