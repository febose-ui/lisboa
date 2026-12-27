import type { TerrainSampler, Vec2, Vec3, WorldChunk } from "../contracts";
import { insideBuilding, nearestRoad } from "../game/placement";
import { roadProfile } from "../world/roads";
import type { PracaHazard } from "./lisbon-praca-life";

// Game metres from the streamed OSM survey. Rua de Belém aligns with
// way/664870776, the stop with node/4379567943, just behind its street kerb.
export const sites = {
  cafe: { x: -5851.95, z: 1110.56, yaw: -0.098 },
  stop: { x: -5963.1, z: 1147.62, yaw: Math.PI + 0.308 },
  shore: { x: -6862.9, z: 1705.8, yaw: 0 },
};

export type Site = keyof typeof sites;
export function local(point: Vec2, yaw: number, side: number, forward: number) {
  return {
    x: point.x + Math.cos(yaw) * side + Math.sin(yaw) * forward,
    z: point.z - Math.sin(yaw) * side + Math.cos(yaw) * forward,
  };
}

export function siteGround(
  chunk: WorldChunk,
  terrain: TerrainSampler,
  widths: ReadonlyMap<string, number>,
  water?: (x: number, z: number) => boolean | undefined,
) {
  const chunks = [chunk];
  return (p: Vec2, margin: number): Vec3 | undefined => {
    const { x, z } = p;
    const y = terrain.getHeightAt(x, z);
    if (y === undefined || water?.(x, z) || insideBuilding(chunks, p, margin)) return;
    const road = nearestRoad(chunks, p, { maxDistance: margin + 13, groundOnly: true });
    if (
      road &&
      road.distance <
        margin + roadProfile(road.edge, widths.get(road.edge.id.split("#")[0]!)).width / 2
    )
      return;
    if (
      chunk.props.some(
        (q) =>
          q.tags.natural === "tree" &&
          Math.hypot(q.position.x - x, q.position.z - z) < margin + 0.38,
      )
    )
      return;
    return { x, y, z };
  };
}

export function safeFromCars(point: Vec3, vehicles: readonly PracaHazard[], margin = 0.55) {
  return !vehicles.some((v) => {
    const dx = point.x - v.position.x,
      dz = point.z - v.position.z;
    if (Math.abs(dx) > 12 || Math.abs(dz) > 12 || Math.abs(point.y - v.position.y) > 2.6)
      return false;
    const s = Math.sin(v.heading),
      c = Math.cos(v.heading);
    return (
      Math.abs(dx * c - dz * s) < v.halfWidth + margin &&
      Math.abs(dx * s + dz * c) < v.halfLength + margin
    );
  });
}

/** Follow a single mapped promenade from end to end. Offset the return leg so
 * opposing riders do not clip each other on the bends. */
export function promenade(chunk: WorldChunk, way: string) {
  const points = chunk.roads
    .filter((r) => r.class === "path" && r.id.startsWith(way + "#"))
    .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }))
    .flatMap((r) => r.points)
    .filter((p, i, list) => !i || Math.hypot(p.x - list[i - 1]!.x, p.z - list[i - 1]!.z) > 0.05);
  if (points.length < 3) return;
  const s = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length > 24) return;
    s.push(s[i - 1]! + length);
  }
  const length = s.at(-1)!;
  if (length < 15) return;
  function sample(distance: number) {
    const phase = ((distance % (2 * length)) + 2 * length) % (2 * length);
    const out = phase < length;
    const d = out ? phase : length * 2 - phase;
    const at = Math.max(
      1,
      s.findIndex((t) => t >= d),
    );
    const a = points[at - 1]!,
      b = points[at]!;
    const frac = (d - s[at - 1]!) / (s[at]! - s[at - 1]!);
    const yaw = Math.atan2(a.x - b.x, a.z - b.z) + (out ? 0 : Math.PI);
    const centre = { x: a.x + (b.x - a.x) * frac, z: a.z + (b.z - a.z) * frac };
    return { ...local(centre, yaw, 0.42 * Math.min(1, d / 2, (length - d) / 2), 0), yaw };
  }
  return { length, sample };
}
