import type { WorldChunk } from "../../contracts";
import { openRing } from "./water";

// The base Lisbon extract stops partway through its eastern and southern
// tiles. The DEM continues to the 250 m grid, exposing a strip of terrain
// under both ferry turnarounds. Only continue unbroken open river into fog.
const EAST = 1470;
const SOUTH = 3090;
const HORIZON = 750;

/** A private view for the water mesh and its foam mask. Never mutate map data. */
export function tagusHorizon(chunk: WorldChunk): WorldChunk {
  const b = chunk.bounds;
  const east = b.minX < EAST && b.maxX > EAST;
  // The supplemental Almada tiles have their own surveyed south bank.
  const south = b.minZ < SOUTH && b.maxZ > SOUTH && (b.maxX <= -3750 || b.minX >= -2750);
  if ((!east && !south) || chunk.water.length !== 1) return chunk;

  const area = chunk.water[0]!;
  if (area.id !== "relation/22661194" || area.footprint.holes.length) return chunk;
  const ring = openRing(area.footprint.outer);
  const x = east ? EAST : b.maxX;
  const z = south ? SOUTH : b.maxZ;
  // A real shoreline, island, inlet or angled edge must remain as mapped.
  if (
    ring.length !== 4 ||
    ![b.minX, x].every((cx) =>
      [b.minZ, z].every((cz) => ring.some((p) => p.x === cx && p.z === cz)),
    )
  )
    return chunk;
  const bounds = { ...b, maxX: east ? EAST + HORIZON : x, maxZ: south ? SOUTH + HORIZON : z };
  const outer = ring.map((p) => ({
    x: p.x === x ? bounds.maxX : p.x,
    z: p.z === z ? bounds.maxZ : p.z,
  }));
  return { ...chunk, bounds, water: [{ ...area, footprint: { ...area.footprint, outer } }] };
}
