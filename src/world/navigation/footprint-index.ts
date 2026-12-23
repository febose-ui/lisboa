import type { PolygonFootprint, Vec2 } from "../../contracts";

export function inside({ x, z }: Vec2, ring: readonly Vec2[]) {
  let contained = false;
  let b = ring.at(-1);
  if (!b) return false;
  for (const a of ring) {
    if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z)) {
      contained = !contained;
    }
    b = a;
  }
  return contained;
}

interface Entry {
  footprint: PolygonFootprint;
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

const cell = (coordinate: number) => Math.floor(coordinate / 16);
const key = (x: number, z: number) => x + z * 65536;

/** Candidate buckets only. Test exact bounds and courtyards even if distant
 * cells alias. Very large footprints stay in a bounded overflow list. */
export function indexFootprints(buildings: readonly { footprint: PolygonFootprint }[]) {
  const buckets = new Map<number, Entry[]>();
  const large: Entry[] = [];
  for (const { footprint } of buildings) {
    if (!footprint.outer.length) continue;
    let minX = Infinity,
      minZ = Infinity,
      maxX = -Infinity,
      maxZ = -Infinity;
    for (const { x, z } of footprint.outer) {
      minX = Math.min(minX, x);
      minZ = Math.min(minZ, z);
      maxX = Math.max(maxX, x);
      maxZ = Math.max(maxZ, z);
    }
    const entry = { footprint, minX, minZ, maxX, maxZ };
    if ((cell(maxX) - cell(minX) + 1) * (cell(maxZ) - cell(minZ) + 1) > 256) {
      large.push(entry);
      continue;
    }
    for (let x = cell(minX); x <= cell(maxX); x++)
      for (let z = cell(minZ); z <= cell(maxZ); z++) {
        const id = key(x, z);
        const bucket = buckets.get(id);
        if (bucket) bucket.push(entry);
        else buckets.set(id, [entry]);
      }
  }
  function contains(entries: Entry[] | undefined, point: Vec2) {
    if (!entries) return false;
    for (const { minX, minZ, maxX, maxZ, footprint } of entries) {
      if (point.x < minX || point.x > maxX || point.z < minZ || point.z > maxZ) continue;
      if (inside(point, footprint.outer) && !footprint.holes.some((ring) => inside(point, ring)))
        return true;
    }
    return false;
  }
  return (point: Vec2) =>
    contains(buckets.get(key(cell(point.x), cell(point.z))), point) || contains(large, point);
}
