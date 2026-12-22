import type { ChunkStreamer, RoadEdge, Vec2, WorldChunk } from "../contracts";
import type { RoutePlan } from "./route";

// Cache geometry by streamed tile. Eviction or an LOD swap frees the old paths.
function tilePaths(chunk: WorldChunk) {
  function areas(features: WorldChunk["water"]) {
    const path = new Path2D();
    for (const { footprint } of features) {
      for (const ring of [footprint.outer, ...footprint.holes]) {
        trace(path, ring);
        path.closePath();
      }
    }
    return path;
  }
  const streets = new Path2D();
  const alleys = new Path2D();
  for (const road of chunk.roads) {
    if (!road.tunnel) trace(road.lanes ? streets : alleys, road.points);
  }
  return { water: areas(chunk.water), buildings: areas(chunk.buildings), streets, alleys };
}

function trace(path: Path2D, points: readonly Vec2[]) {
  const first = points[0];
  if (!first) return;
  path.moveTo(first.x, first.z);
  for (let i = 1; i < points.length; i++) path.lineTo(points[i]!.x, points[i]!.z);
}

export function nearestStreet(roads: Iterable<RoadEdge>, p: Vec2, range = 24) {
  let nearest = range * range;
  let name: string | undefined;
  for (const road of roads) {
    if (!road.name || road.tunnel) continue;
    for (let i = 1; i < road.points.length; i++) {
      const a = road.points[i - 1]!,
        b = road.points[i]!;
      const dx = b.x - a.x,
        dz = b.z - a.z;
      const length2 = dx * dx + dz * dz;
      const u = length2
        ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / length2))
        : 0;
      const d = (p.x - a.x - u * dx) ** 2 + (p.z - a.z - u * dz) ** 2;
      if (d < nearest) {
        nearest = d;
        name = road.name;
      }
    }
  }
  return { name, distance: Math.sqrt(nearest) };
}

export function createStreetMap(streamer: ChunkStreamer) {
  const button = document.querySelector<HTMLButtonElement>("#street-map")!;
  const canvas = button.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const cache = new WeakMap<WorldChunk, ReturnType<typeof tilePaths>>();
  const arrow = new Path2D("M0 -11 L8 8 L0 5 L-8 8 Z");
  const auto = new Path2D("M-6 3V-1L-4 -5H4L6 -1V3H4V5H2V3H-2V5H-4V3Z M-4 -1H4L3 -4H-3Z");
  const siren = new Path2D("M-5 4V1A5 5 0 0 1 5 1V4Z M-6 5H6V6H-6Z");
  const flag = new Path2D("M-4 6V-6L6 -3L-2 1V6Z");
  const destination = new Path2D("M0 -6L5 0L0 6L-5 0Z");
  let nextDraw = 0;
  let routePath = new Path2D(),
    lastRoute: RoutePlan | null | undefined;
  button.hidden = false;
  button.onclick = () => document.querySelector<HTMLButtonElement>("#road-map")!.click();
  return (
    now: number,
    p: Vec2,
    heading: number,
    car: Vec2 | undefined,
    objective: Vec2 | undefined,
    route: RoutePlan | null | undefined,
    northUp: boolean,
    police: readonly Vec2[] = [],
  ) => {
    if (now < nextDraw) return;
    nextDraw = now + 65;
    const radius = car ? 115 : 180;
    const tiles = [];
    for (const chunk of streamer.loaded.values()) {
      const { minX, maxX, minZ, maxZ } = chunk.bounds;
      if (p.x < minX - radius || p.x > maxX + radius || p.z < minZ - radius || p.z > maxZ + radius)
        continue;
      let paths = cache.get(chunk);
      if (!paths) {
        paths = tilePaths(chunk);
        cache.set(chunk, paths);
      }
      tiles.push(paths);
    }
    const rotation = northUp ? 0 : heading;
    const scale = 80 / radius;
    ctx.setTransform(2, 0, 0, 2, 160, 160);
    ctx.fillStyle = "#233946";
    ctx.fillRect(-80, -80, 160, 160);
    ctx.save();
    ctx.rotate(rotation);
    ctx.scale(scale, scale);
    ctx.translate(-p.x, -p.z);
    ctx.lineJoin = ctx.lineCap = "round";
    for (const tile of tiles) {
      ctx.fillStyle = "#23748b";
      ctx.fill(tile.water, "evenodd");
      ctx.fillStyle = "#51636a";
      ctx.fill(tile.buildings, "evenodd");
      ctx.strokeStyle = "#98a6a4";
      ctx.lineWidth = 1.6 / scale;
      ctx.stroke(tile.alleys);
      ctx.strokeStyle = "#efe4cb";
      ctx.lineWidth = 3.6 / scale;
      ctx.stroke(tile.streets);
    }
    if (route !== lastRoute) {
      routePath = new Path2D();
      lastRoute = route;
      if (route?.status === "ok") trace(routePath, route.points);
    }
    ctx.lineWidth = 4 / scale;
    ctx.strokeStyle = "#ff9952";
    ctx.stroke(routePath);
    ctx.restore();
    function pin(point: Vec2, icon: Path2D, color: string) {
      const x = (point.x - p.x) * scale,
        z = (point.z - p.z) * scale;
      const distance = Math.hypot(x, z);
      const factor = distance ? Math.max(18, Math.min(distance, 67)) / distance : 0;
      ctx.save();
      ctx.rotate(rotation);
      ctx.translate(x * factor, z * factor);
      ctx.rotate(-rotation);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#12232d";
      ctx.fill(icon, "evenodd");
      ctx.restore();
    }
    if (car && Math.hypot(p.x - car.x, p.z - car.z) > 4) pin(car, auto, "#85e2d4");
    for (const unit of police) pin(unit, siren, Math.floor(now / 260) % 2 ? "#5d8dff" : "#ff6a5e");
    if (route?.status === "ok")
      pin(route.goal?.point ?? route.requestedGoal, destination, "#ff9952");
    if (objective) pin(objective, flag, "#ffd36d");
    ctx.rotate(rotation - heading);
    ctx.strokeStyle = "#12232d";
    ctx.lineWidth = 3;
    ctx.stroke(arrow);
    ctx.fillStyle = "#ffb365";
    ctx.fill(arrow);
    ctx.rotate(heading - rotation);
    ctx.font = "bold 11px system-ui";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff6dc";
    const nx = Math.sin(rotation) * 69,
      nz = -Math.cos(rotation) * 69;
    ctx.strokeText("N", nx, nz);
    ctx.fillText("N", nx, nz);
  };
}
