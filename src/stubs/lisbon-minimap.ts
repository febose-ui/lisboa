import { tagusHorizon } from "../world/env/tagus-horizon";
import type { BoundsXZ, GeoArea, RoadClass, Vec2, WorldChunk } from "../contracts";
import { roadProfile } from "../world/roads/profile";

/**
 * Minimap tiles for streamed Lisbon (R7 C7).
 *
 * The radar used to draw only the tile-bounded traffic graph as thin lines, so
 * at the Praça it showed one stroke on an empty disc. Each loaded tile is now
 * painted once into a small canvas: water, parks, squares, building blocks and
 * streets at their real width, coloured by class. The radar draws the few
 * tiles around the player each frame with one `drawImage` per tile.
 */

export type MinimapFill = "water" | "green" | "square" | "rail" | undefined;

export const MINIMAP_COLOURS = {
  ground: "#1b302d",
  water: "#1c4b63",
  green: "#2a4f3a",
  square: "#4a625b",
  rail: "#26332f",
  building: "#56716a",
  buildingEdge: "#6c8a81",
  casing: "#0f1f1d",
  street: "#8ea79c",
  pedestrian: "#6f8b80",
  main: "#d9c58e",
  motorway: "#e5a259",
} as const;

/** What a mapped area looks like on the radar, if it is drawn at all. */
export function minimapAreaFill(tags: Readonly<Record<string, string>>): MinimapFill {
  const natural = tags.natural;
  const landuse = tags.landuse;
  const leisure = tags.leisure;
  if (natural === "water" || natural === "bay" || landuse === "reservoir" || tags.waterway)
    return "water";
  if (
    natural === "wood" ||
    natural === "scrub" ||
    natural === "grassland" ||
    landuse === "forest" ||
    landuse === "grass" ||
    landuse === "meadow" ||
    landuse === "village_green" ||
    landuse === "recreation_ground" ||
    landuse === "cemetery" ||
    leisure === "park" ||
    leisure === "garden" ||
    leisure === "pitch" ||
    leisure === "golf_course"
  )
    return "green";
  if (
    tags.place === "square" ||
    (tags.highway === "pedestrian" && tags.area === "yes") ||
    tags.amenity === "marketplace"
  )
    return "square";
  if (landuse === "railway") return "rail";
  return undefined;
}

function roadColour(roadClass: RoadClass) {
  switch (roadClass) {
    case "motorway":
    case "trunk":
      return MINIMAP_COLOURS.motorway;
    case "primary":
    case "secondary":
      return MINIMAP_COLOURS.main;
    case "pedestrian":
    case "path":
    case "living_street":
      return MINIMAP_COLOURS.pedestrian;
    default:
      return MINIMAP_COLOURS.street;
  }
}

/** Pixels per metre inside a cached tile. */
const TILE_PX_PER_M = 1.2;
/** Roads stay legible on the radar even where they are mapped narrow. */
const MIN_ROAD_WIDTH_M = 4;
const MAX_TILES = 24;

function trace(context: CanvasRenderingContext2D, ring: readonly Vec2[]) {
  const first = ring[0];
  if (!first) return;
  context.moveTo(first.x, first.z);
  for (let i = 1; i < ring.length; i++) context.lineTo(ring[i]!.x, ring[i]!.z);
  context.closePath();
}

function fillAreas(context: CanvasRenderingContext2D, areas: readonly GeoArea[], colour: string) {
  if (!areas.length) return;
  context.fillStyle = colour;
  context.beginPath();
  for (const { footprint } of areas) {
    trace(context, footprint.outer);
    for (const hole of footprint.holes) trace(context, hole);
  }
  context.fill("evenodd");
}

/** Paints one tile in world units; the caller has set the tile's transform. */
export function paintMinimapTile(context: CanvasRenderingContext2D, chunk: WorldChunk) {
  const { minX, minZ, maxX, maxZ } = chunk.bounds;
  context.fillStyle = MINIMAP_COLOURS.ground;
  context.fillRect(minX, minZ, maxX - minX, maxZ - minZ);
  const byFill = { water: [] as GeoArea[], green: [] as GeoArea[], square: [] as GeoArea[] };
  const rail: GeoArea[] = [];
  for (const area of chunk.landuse) {
    const fill = minimapAreaFill(area.tags);
    if (fill === "rail") rail.push(area);
    else if (fill) byFill[fill].push(area);
  }
  fillAreas(context, rail, MINIMAP_COLOURS.rail);
  fillAreas(context, byFill.green, MINIMAP_COLOURS.green);
  fillAreas(context, byFill.square, MINIMAP_COLOURS.square);
  fillAreas(context, [...byFill.water, ...chunk.water], MINIMAP_COLOURS.water);

  context.lineJoin = "round";
  context.lineCap = "round";
  const roads = chunk.roads.filter((edge) => !edge.tunnel && edge.points.length > 1);
  const width = (edge: (typeof roads)[number]) =>
    Math.max(MIN_ROAD_WIDTH_M, roadProfile(edge).width);
  const stroke = (edge: (typeof roads)[number]) => {
    context.beginPath();
    context.moveTo(edge.points[0]!.x, edge.points[0]!.z);
    for (let i = 1; i < edge.points.length; i++)
      context.lineTo(edge.points[i]!.x, edge.points[i]!.z);
    context.stroke();
  };
  // Casings first so crossings merge cleanly.
  context.strokeStyle = MINIMAP_COLOURS.casing;
  for (const edge of roads) {
    context.lineWidth = width(edge) + 2.4;
    stroke(edge);
  }

  context.fillStyle = MINIMAP_COLOURS.building;
  context.strokeStyle = MINIMAP_COLOURS.buildingEdge;
  context.lineWidth = 0.8;
  context.beginPath();
  for (const { footprint } of chunk.buildings) {
    trace(context, footprint.outer);
    for (const hole of footprint.holes) trace(context, hole);
  }
  context.fill("evenodd");
  context.stroke();

  // Minor streets under main roads.
  const order = (edge: (typeof roads)[number]) =>
    edge.class === "motorway" || edge.class === "trunk"
      ? 3
      : edge.class === "primary" || edge.class === "secondary"
        ? 2
        : edge.class === "pedestrian" || edge.class === "path"
          ? 0
          : 1;
  for (const edge of [...roads].sort((a, b) => order(a) - order(b))) {
    context.strokeStyle = roadColour(edge.class);
    context.lineWidth = width(edge);
    stroke(edge);
  }
}

export interface MinimapTiles {
  /** Draws the cached tiles under a world-space transform, around `centre`. */
  draw(context: CanvasRenderingContext2D, centre: Vec2, radiusM: number): void;
}

export function createMinimapTiles(loaded: () => Iterable<WorldChunk>): MinimapTiles {
  const cache = new Map<
    WorldChunk,
    { canvas: HTMLCanvasElement; used: number; water?: BoundsXZ }
  >();
  let frame = 0;

  function tile(chunk: WorldChunk) {
    const hit = cache.get(chunk);
    if (hit) {
      hit.used = frame;
      return hit;
    }
    const { minX, minZ, maxX, maxZ } = chunk.bounds;
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil((maxX - minX) * TILE_PX_PER_M);
    canvas.height = Math.ceil((maxZ - minZ) * TILE_PX_PER_M);
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.scale(TILE_PX_PER_M, TILE_PX_PER_M);
    context.translate(-minX, -minZ);
    const surface = tagusHorizon(chunk);
    paintMinimapTile(context, surface);
    const entry = { canvas, used: frame, water: surface !== chunk ? surface.bounds : undefined };
    cache.set(chunk, entry);
    if (cache.size > MAX_TILES) {
      let oldest: WorldChunk | undefined;
      for (const [key, value] of cache)
        if (!oldest || value.used < cache.get(oldest)!.used) oldest = key;
      if (oldest) cache.delete(oldest);
    }
    return entry;
  }

  return {
    draw(context, centre, radiusM) {
      frame++;
      // At most one new tile per frame keeps streaming hitches off the radar.
      let painted = 0;
      for (const chunk of loaded()) {
        const { minX, minZ, maxX, maxZ } = chunk.bounds;
        if (
          minX > centre.x + radiusM ||
          maxX < centre.x - radiusM ||
          minZ > centre.z + radiusM ||
          maxZ < centre.z - radiusM
        )
          continue;
        if (!cache.has(chunk)) {
          if (painted > 0) continue;
          painted++;
        }
        const entry = tile(chunk);
        if (!entry) continue;
        // Continue the river beneath the radar rim without increasing the
        // backing canvas size or stretching any mapped streets.
        if (entry.water) {
          context.fillStyle = MINIMAP_COLOURS.water;
          context.fillRect(minX, minZ, entry.water.maxX - minX, entry.water.maxZ - minZ);
        }
        context.drawImage(entry.canvas, minX, minZ, maxX - minX, maxZ - minZ);
      }
    },
  };
}
