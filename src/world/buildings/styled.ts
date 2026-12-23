import * as THREE from "three";
import type { GeoArea, PolygonFootprint, Vec2, WorldChunk } from "../../contracts";
import type {
  BuildingPaint,
  BuildingsBuildOptions,
  ChunkBuildingGeometry,
  ChunkBuildingsStats,
} from "./builder";
import {
  FLAG_BLIND,
  FLAG_COURT,
  FLAG_DECK,
  FLAG_SHEET,
  FLAG_SHOPS,
  FLAG_TILES,
  isDoorBay,
  layoutWall,
} from "./cells";
import {
  normalizeCutFootprint,
  pointInRing,
  repairFootprint,
  triangulateFootprint,
  validateFootprint,
  type NormalizedFootprint,
} from "./footprint";
import { sampleGround, type GroundRange } from "./height";
import {
  classifyBuilding,
  dice,
  dressBuilding,
  drawnStoreys,
  hashId,
  inferStoreys,
  isStoneWall,
  KINDS,
  mappedStoreys,
  placeBuilding,
  standsAboveGround,
  wallHeight,
  type BuildingLook,
  type Classified,
  type Rgb,
  type Storeyed,
} from "./looks";
import { shareBays, shopPlaces, type ShopPlace, type ShopRun } from "./places";
import {
  clipRoofFaces,
  minimumAreaRectangle,
  planHippedRoof,
  planPitchedRoof,
  roofHeightAt,
  type PitchedRoofPlan,
} from "./roof";
import { CHUNK_SEAM_EPSILON, footprintTouchesChunkBoundary, isBoundaryEdge } from "./seams";
import { chunkSoftware } from "../streaming/quality";

/** One outward wall, or the stretch of it over which the pavement is straight. */
export interface FacadeFront {
  /** Middle of the wall at its ground line, and the way it faces. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly width: number;
  /** Ground line to eave. */
  readonly height: number;
  readonly code: number;
  readonly storeys: number;
  readonly seed: number;
  readonly flags: number;
  /** Pavement above the ground line at the left end, and its rise per metre rightwards. */
  readonly pavement: number;
  readonly slope: number;
  /** Stretch this front covers, in metres from the left end. */
  readonly from: number;
  readonly to: number;
  readonly pitched: boolean;
  readonly wall: Rgb;
  readonly roof: Rgb;
  /** Mapped shops along the whole wall, by bay. */
  readonly shops?: readonly ShopRun[];
}

/** A name on a building that has no shopfront for it. */
export interface NameBoard {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly width: number;
  readonly height: number;
  readonly name: string;
  readonly paint: number;
  readonly ink: number;
}

export type RoofPart =
  | "dormer"
  | "chimney"
  | "vent"
  | "skylight"
  | "plant"
  | "stairhead"
  | "solar"
  | "post"
  | "ridge"
  | "torreao";

export interface RoofItem {
  readonly part: RoofPart;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Direction the part's front faces. */
  readonly nx: number;
  readonly nz: number;
  readonly scale: readonly [number, number, number];
  readonly wall: Rgb;
  readonly roof: Rgb;
}

/** What the frontage instancer reads from a styled tile. */
export interface BuildingDressing {
  readonly fronts: readonly FacadeFront[];
  readonly items: readonly RoofItem[];
  readonly boards: readonly NameBoard[];
}

const PARAPET = 0.85;
/** A pavement that bends more than this along one wall splits it at a bay. */
const BEND = 0.35;

/** Growing vertex buffers; plain arrays cost most of the old build time. */
class TileWriter {
  position = new Float32Array(3 * 8192);
  facade = new Float32Array(4 * 8192);
  slope = new Float32Array(2 * 8192);
  normal = new Int16Array(4 * 8192);
  color = new Uint8Array(4 * 8192);
  style = new Uint8Array(4 * 8192);
  index = new Uint32Array(3 * 6144);
  vertices = 0;
  indices = 0;
  private kind = 0;
  private storeys = 1;
  private seed = 0;
  private flags = 0;
  private r = 255;
  private g = 255;
  private b = 255;

  wear(kind: number, storeys: number, seed: number, flags: number, tint: Rgb) {
    this.kind = kind;
    this.storeys = Math.min(255, storeys);
    this.seed = seed;
    this.flags = flags;
    // Square roots keep dark tints apart in eight bits; the shader squares them.
    this.r = Math.round(255 * Math.sqrt(Math.min(1, tint[0])));
    this.g = Math.round(255 * Math.sqrt(Math.min(1, tint[1])));
    this.b = Math.round(255 * Math.sqrt(Math.min(1, tint[2])));
  }

  private grow() {
    const wider = <T extends Float32Array | Int16Array | Uint8Array>(old: T): T => {
      const next = new (old.constructor as new (length: number) => T)(old.length * 2);
      next.set(old);
      return next;
    };
    this.position = wider(this.position);
    this.facade = wider(this.facade);
    this.slope = wider(this.slope);
    this.normal = wider(this.normal);
    this.color = wider(this.color);
    this.style = wider(this.style);
  }

  vertex(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u = 0,
    v = 0,
    width = 0,
    height = 0,
    pavement = 0,
    slope = 0,
  ): number {
    const at = this.vertices++;
    if ((at + 1) * 3 > this.position.length) this.grow();
    const three = at * 3;
    const four = at * 4;
    this.position[three] = x;
    this.position[three + 1] = y;
    this.position[three + 2] = z;
    this.normal[four] = nx * 32767;
    this.normal[four + 1] = ny * 32767;
    this.normal[four + 2] = nz * 32767;
    this.color[four] = this.r;
    this.color[four + 1] = this.g;
    this.color[four + 2] = this.b;
    this.color[four + 3] = 255;
    this.style[four] = this.kind;
    this.style[four + 1] = this.storeys;
    this.style[four + 2] = this.seed;
    this.style[four + 3] = this.flags;
    this.facade[four] = u;
    this.facade[four + 1] = v;
    this.facade[four + 2] = width;
    this.facade[four + 3] = height;
    this.slope[at * 2] = pavement;
    this.slope[at * 2 + 1] = slope;
    return at;
  }

  triangle(a: number, b: number, c: number) {
    if (this.indices + 3 > this.index.length) {
      const next = new Uint32Array(this.index.length * 2);
      next.set(this.index);
      this.index = next;
    }
    this.index[this.indices++] = a;
    this.index[this.indices++] = b;
    this.index[this.indices++] = c;
  }
}

/** Kept between tiles so the buffers only ever grow once. */
const writer = new TileWriter();

interface Planned {
  readonly area: GeoArea;
  readonly pieces: NormalizedFootprint[];
  /** Whole outline when the tile edge cuts the building. */
  readonly whole?: { readonly footprint: NormalizedFootprint; readonly ground: GroundRange };
  readonly outline: PolygonFootprint;
  readonly hash: number;
  readonly building: Classified;
  mapped?: number;
  storeys: number;
}

const edgeKey = (a: Vec2, b: Vec2) => (a.x + b.x) * 7919.77 + (a.z + b.z);

/** Tells the two directions of one edge apart. Coordinates are 32-bit in tiles. */
const pointKey = ({ x, z }: Vec2) => `${Math.round(x * 50)},${Math.round(z * 50)}`;
const directedKey = (a: Vec2, b: Vec2) => `${pointKey(a)}>${pointKey(b)}`;

/** Share of its outline that a second mapping of one building has in common with the first. */
const SAME_OUTLINE = 0.8;

/**
 * Some buildings are mapped twice, once as a way and once as a relation. Drawn
 * twice they flicker, so the tags of both go onto the one with more of them.
 */
function dropDoubles(buildings: Planned[]): Planned[] {
  const edges = new Map<string, number[]>();
  const outlines = buildings.map(({ whole, pieces }) => (whole?.footprint ?? pieces[0]!).outer);
  outlines.forEach((outer, at) =>
    outer.forEach((a, index) => {
      const key = directedKey(a, outer[(index + 1) % outer.length]!);
      const owners = edges.get(key);
      if (owners) owners.push(at);
      else edges.set(key, [at]);
    }),
  );
  const dropped = new Set<number>();
  const merged = [...buildings];
  outlines.forEach((outer, at) => {
    const common = new Map<number, number>();
    let around = 0;
    outer.forEach((a, index) => {
      const b = outer[(index + 1) % outer.length]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      around += length;
      for (const other of edges.get(directedKey(a, b)) ?? [])
        if (other !== at) common.set(other, (common.get(other) ?? 0) + length);
    });
    for (const [other, length] of common) {
      if (dropped.has(at) || dropped.has(other) || length < around * SAME_OUTLINE) continue;
      const mine = merged[at]!;
      const theirs = merged[other]!;
      const ratio = mine.building.size / theirs.building.size;
      if (ratio < 0.85 || ratio > 1.18) continue;
      const detail = ({ area }: Planned) => Object.keys(area.tags).length;
      const [keep, lose] = detail(mine) > detail(theirs) ? [at, other] : [other, at];
      const kept = merged[keep]!;
      const tags = { ...merged[lose]!.area.tags, ...kept.area.tags };
      const building = classifyBuilding(tags, kept.outline, kept.area.id);
      const mapped = mappedStoreys(tags, building.kind);
      merged[keep] = {
        ...kept,
        area: { ...kept.area, tags },
        building,
        mapped,
        storeys: mapped ?? kept.storeys,
      };
      dropped.add(lose);
    }
  });
  return dropped.size ? merged.filter((_, at) => !dropped.has(at)) : buildings;
}

function plan(chunk: WorldChunk, options: BuildingsBuildOptions, warnings: string[]) {
  const planned = new Map<string, Planned>();
  let rejected = 0;
  for (const area of chunk.buildings) {
    if (!standsAboveGround(area.tags)) continue;
    const pieces: NormalizedFootprint[] = [];
    const validation = validateFootprint(area.footprint);
    if (validation.ok) pieces.push(validation.footprint);
    else {
      for (const part of repairFootprint(area.footprint)) {
        const repaired = validateFootprint(part);
        if (repaired.ok) pieces.push(repaired.footprint);
      }
      if (!pieces.length) {
        rejected++;
        warnings.push(`${area.id}: ${validation.reason} (${validation.detail})`);
        continue;
      }
    }
    const known = planned.get(area.id);
    if (known) {
      // The tile edge left several parts of one building.
      known.pieces.push(...pieces);
      continue;
    }
    const touches = pieces.some((piece) => footprintTouchesChunkBoundary(piece, chunk.bounds));
    const cut = touches ? options.whole?.(area.id) : undefined;
    const normalized = cut ? normalizeCutFootprint(cut.footprint) : undefined;
    const outline: PolygonFootprint = normalized ?? cut?.footprint ?? area.footprint;
    const building = classifyBuilding(area.tags, outline, area.id);
    const mapped = mappedStoreys(area.tags, building.kind);
    planned.set(area.id, {
      area,
      pieces,
      ...(cut && normalized ? { whole: { footprint: normalized, ground: cut.ground } } : {}),
      outline,
      hash: hashId(area.id),
      building,
      mapped,
      storeys: mapped ?? cut?.storeys ?? 0,
    });
  }
  const buildings = dropDoubles([...planned.values()]);
  const neighbours: Storeyed[] = buildings
    .filter(({ mapped }) => mapped !== undefined)
    .map(({ building, mapped }) => ({ ...building, mapped }));
  for (const entry of buildings)
    if (!entry.storeys) entry.storeys = inferStoreys(entry.building, entry.hash, neighbours);
  return { buildings, rejected };
}

/**
 * Lisbon's buildings for one tile in one mesh. Every wall vertex says what its
 * building is, so a single material can draw the right windows, and `dressing`
 * tells the frontage instancer where the modelled parts go.
 */
export function buildStyledGeometry(
  chunk: WorldChunk,
  options: BuildingsBuildOptions,
): ChunkBuildingGeometry {
  const started = performance.now();
  const lod = options.lod ?? chunk.lod;
  const software = chunkSoftware(chunk);
  const light = software || lod > 0;
  const { bounds } = chunk;
  const { sampler } = options;
  const warnings: string[] = [];
  const { buildings, rejected } = plan(chunk, options, warnings);

  // Buildings in a row share their party walls: no windows there. Outlines all
  // wind one way, so a neighbour walks the shared edge in the other direction.
  // A building that stands inside another one walks it in the same direction.
  const walked = new Set<string>();
  for (const { pieces, whole, building } of buildings) {
    if (building.kind === "wall" || building.kind === "canopy") continue;
    for (const { outer } of whole ? [whole.footprint] : pieces)
      for (let index = 0; index < outer.length; index++)
        walked.add(directedKey(outer[index]!, outer[(index + 1) % outer.length]!));
  }
  const shared = (a: Vec2, b: Vec2) => walked.has(directedKey(b, a));

  writer.vertices = writer.indices = 0;
  const fronts: FacadeFront[] = [];
  const items: RoofItem[] = [];
  const boards: NameBoard[] = [];
  const { trading, signedFuel } = findWalls(buildings, options.places, chunk, shared, software);
  const totems = fuelTotems(options.places, signedFuel, chunk, sampler, bounds);
  boards.push(...totems.boards);
  items.push(...totems.items);
  let wallQuads = 0;
  let roofTriangles = 0;
  let pitchedRoofs = 0;
  let roofGableTriangles = 0;
  let seamEdgesSkipped = 0;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const entry of buildings) {
    const { area, whole, building, hash } = entry;
    const { kind } = building;
    const ground: GroundRange =
      whole?.ground ?? (sampler ? sampleGround(entry.outline, sampler) : [0, 0]);
    const look = dressBuilding(building, entry.storeys, hash, area.tags);
    const paint: BuildingPaint | undefined = options.paint?.(
      whole ? { ...area, footprint: entry.outline } : area,
    );
    const wallTint = paint?.wall ?? look.wall;
    const roofTint = paint?.roof ?? look.roof;
    const resolved = placeBuilding(area.tags, building, entry.storeys, ground);
    const { code } = KINDS[kind];
    const seed = Math.floor(look.seed * 256) % 256;
    const cover = look.cover === "deck" ? FLAG_DECK : look.cover === "sheet" ? FLAG_SHEET : 0;

    if (kind === "torreao") {
      const tower = placeTower(entry.outline, ground[0], wallTint);
      if (tower) {
        const { x, z } = tower;
        const outline = (whole?.footprint ?? entry.pieces[0]!).outer;
        // A core inside the model for people and cars to bump into.
        const core = outline.map((point) => ({
          x: x + (point.x - x) * 0.89,
          z: z + (point.z - z) * 0.89,
        }));
        writer.wear(code, 4, seed, FLAG_BLIND, wallTint);
        core.forEach((a, index) => {
          const b = core[(index + 1) % core.length]!;
          const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
          if (!owns(bounds, middle)) return;
          const length = Math.hypot(b.x - a.x, b.z - a.z);
          const nx = (b.z - a.z) / length;
          const nz = -(b.x - a.x) / length;
          wallQuad(a, b, nx, nz, ground[0] - 1, ground[0] + 22, 0, length, length, 22, ground[0]);
          wallQuads++;
        });
        if (lod === 0 && owns(bounds, tower)) items.push(tower);
        // Software tiles and distant LODs do not draw the modelled corners.
        // Close their core with a low hipped roof so the towers never read as open shells.
        const eave = ground[0] + 22;
        const apexY = eave + 3.3;
        let accentX = 0;
        let accentZ = 0;
        for (const point of core) {
          accentX += point.x;
          accentZ += point.z;
        }
        accentX /= core.length;
        accentZ /= core.length;
        writer.wear(code, 4, seed, cover, roofTint);
        const apex = writer.vertex(accentX, apexY, accentZ, 0, 1, 0);
        core.forEach((a, index) => {
          const b = core[(index + 1) % core.length]!;
          const abx = b.x - a.x;
          const abz = b.z - a.z;
          const acx = accentX - a.x;
          const acz = accentZ - a.z;
          const h = apexY - eave;
          let nx = -h * abz;
          let ny = abz * acx - abx * acz;
          let nz = h * abx;
          let first = a;
          let second = b;
          if (ny < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
            first = b;
            second = a;
          }
          const size = Math.hypot(nx, ny, nz) || 1;
          const p0 = writer.vertex(first.x, eave, first.z, nx / size, ny / size, nz / size);
          const p1 = writer.vertex(second.x, eave, second.z, nx / size, ny / size, nz / size);
          writer.triangle(p0, p1, apex);
          roofTriangles++;
        });
      }
      minY = Math.min(minY, ground[0]);
      maxY = Math.max(maxY, ground[0] + 27);
      continue;
    }

    if (kind === "wall") {
      const stone = isStoneWall(area.tags);
      const top = wallHeight(area.tags);
      writer.wear(code, stone ? 2 : 1, seed, FLAG_BLIND, paint?.wall ?? wallTint);
      for (const piece of entry.pieces) {
        const built = buildWall(piece, bounds, top, (point) => {
          const y = sampler?.getHeightAt(point.x, point.z);
          return y !== undefined && Number.isFinite(y) ? y : ground[0];
        });
        wallQuads += built.quads;
        roofTriangles += built.caps;
      }
      minY = Math.min(minY, ground[0] - 1);
      maxY = Math.max(maxY, ground[1] + top);
      continue;
    }

    let roof: PitchedRoofPlan | undefined;
    const roofOutline =
      whole?.footprint ?? (entry.pieces.length === 1 ? entry.pieces[0] : undefined);
    const loose =
      !whole && entry.pieces.some((piece) => footprintTouchesChunkBoundary(piece, bounds));
    if (look.pitched && !paint?.flatRoof && roofOutline && !loose && options.pitchedRoofs) {
      const footprint = whole ? entry.outline : area.footprint;
      roof =
        planPitchedRoof(footprint, roofOutline, area.tags, resolved) ??
        planHippedRoof(roofOutline, area.tags, resolved);
      pitchedRoofs += roof ? 1 : 0;
    }
    const eaveY =
      roof?.eaveY ?? resolved.fitRoof!(0.4).eaveY + (resolved.source === "height" ? 0.4 : 0);
    const baseLine = resolved.groundY + resolved.elevationAboveGround;
    const height = Math.max(0.5, eaveY - baseLine);
    const storeys = drawnStoreys(kind, entry.storeys, height);
    const canopy = kind === "canopy";
    const bottomY = canopy ? eaveY - 0.45 : resolved.baseY;
    const parapet = roof || canopy || kind === "annex" || kind === "monument" ? 0 : PARAPET;
    const flags = (look.shops ? FLAG_SHOPS : 0) + look.tiles * FLAG_TILES;
    const column = area.tags.building === "pillar" || area.tags.building === "support";

    const rings: { ring: readonly Vec2[]; court: boolean }[] = [];
    for (const piece of whole ? [whole.footprint] : entry.pieces) {
      rings.push({ ring: piece.outer, court: false });
      if (lod === 0) for (const hole of piece.holes) rings.push({ ring: hole, court: true });
    }
    let longest = 0;
    let axis: Vec2 = { x: 0, z: 1 };
    for (const { ring, court } of rings) {
      for (let index = 0; index < ring.length; index++) {
        const a = ring[index]!;
        const b = ring[(index + 1) % ring.length]!;
        const width = Math.hypot(b.x - a.x, b.z - a.z);
        if (width <= CHUNK_SEAM_EPSILON) continue;
        const nx = (b.z - a.z) / width;
        const nz = -(b.x - a.x) / width;
        if (!court && width > longest) {
          longest = width;
          axis = { x: nx, z: nz };
        }
        if (!whole && (options.skipSeamWalls ?? true) && isBoundaryEdge(a, b, bounds)) {
          seamEdgesSkipped++;
          continue;
        }
        // Metres from the left end as seen from outside, which is `b`.
        const [from, to] = whole ? clipEdge(b, a, width, bounds) : [0, width];
        if (to - from < 1e-3) continue;
        const blind = canopy || column || (!court && shared(a, b));
        const worn = flags + (blind ? FLAG_BLIND : 0) + (court ? FLAG_COURT : 0);
        writer.wear(code, storeys, seed, worn, wallTint);
        const stretches =
          blind || !sampler || light
            ? [{ from, to, pavement: 0, slope: 0 }]
            : pavementAlong(
                b,
                a,
                nx,
                nz,
                width,
                from,
                to,
                baseLine,
                sampler,
                code,
                storeys,
                height,
              );
        const wanted = trading.get(entry)?.get(ring)?.get(index);
        const shops =
          wanted && !canopy && !wanted.some(({ place }) => place.fuel)
            ? openShops(wanted, code, storeys, width, height, seed, from, to)
            : [];
        if (wanted && lod === 0 && !(shops.length && SHOP_KINDS.has(kind)))
          boards.push(
            ...nameWall(
              wanted,
              { a, b, nx, nz, width, from, to, baseLine, eaveY },
              kind,
              stretches,
            ),
          );
        const trades = SHOP_KINDS.has(kind) ? shops : [];
        for (const { shop, ...stretch } of splitAtShops(
          stretches,
          trades,
          code,
          storeys,
          width,
          height,
        )) {
          const dress = shop ? worn | FLAG_SHOPS : worn;
          writer.wear(code, storeys, seed, dress, wallTint);
          wallQuad(
            a,
            b,
            nx,
            nz,
            bottomY,
            eaveY + parapet,
            stretch.from,
            stretch.to,
            width,
            height,
            baseLine,
            stretch.pavement,
            stretch.slope,
          );
          wallQuads++;
          if (lod === 0 && !software && !blind && width > 1.8)
            fronts.push({
              x: (a.x + b.x) / 2,
              y: baseLine,
              z: (a.z + b.z) / 2,
              nx,
              nz,
              width,
              height,
              code,
              storeys,
              seed,
              flags: dress,
              ...(trades.length ? { shops: trades } : {}),
              ...stretch,
              pitched: !!roof,
              wall: wallTint,
              roof: roofTint,
            });
        }
        if (parapet && !light) {
          // Its inner face, seen from above.
          const left = along(b, a, from / width);
          const right = along(b, a, to / width);
          const c0 = writer.vertex(left.x, eaveY, left.z, -nx, 0, -nz, 0, 0, -1);
          const c1 = writer.vertex(left.x, eaveY + parapet, left.z, -nx, 0, -nz, 0, 0, -1);
          const c2 = writer.vertex(right.x, eaveY + parapet, right.z, -nx, 0, -nz, 0, 0, -1);
          const c3 = writer.vertex(right.x, eaveY, right.z, -nx, 0, -nz, 0, 0, -1);
          writer.triangle(c0, c1, c2);
          writer.triangle(c0, c2, c3);
        }
      }
    }

    if (roof) {
      const clay = look.cover === "clay";
      const faces = whole ? clipRoofFaces(roof.faces, bounds) : roof.faces;
      for (const { a, b, c, kind: side } of faces) {
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const abz = b.z - a.z;
        const acx = c.x - a.x;
        const acy = c.y - a.y;
        const acz = c.z - a.z;
        const nx = aby * acz - abz * acy;
        const ny = abz * acx - abx * acz;
        const nz = abx * acy - aby * acx;
        const size = Math.hypot(nx, ny, nz);
        if (size <= 1e-9) continue;
        const gable = side === "gable";
        // The level top of a cut-off hip is a terrace, not tiles.
        const level = ny / size > 0.9995;
        writer.wear(
          code,
          storeys,
          seed,
          gable ? FLAG_BLIND : level && clay ? FLAG_DECK : cover,
          gable ? wallTint : level && clay ? TERRACE : roofTint,
        );
        const flat = gable ? -1 : 0;
        writer.triangle(
          writer.vertex(a.x, a.y, a.z, nx / size, ny / size, nz / size, 0, 0, flat),
          writer.vertex(b.x, b.y, b.z, nx / size, ny / size, nz / size, 0, 0, flat),
          writer.vertex(c.x, c.y, c.z, nx / size, ny / size, nz / size, 0, 0, flat),
        );
        if (gable) roofGableTriangles++;
        else roofTriangles++;
      }
    } else {
      writer.wear(code, storeys, seed, cover, roofTint);
      for (const piece of entry.pieces)
        for (const { a, b, c } of triangulateFootprint(piece.outer, lod === 0 ? piece.holes : [])) {
          writer.triangle(
            writer.vertex(a.x, eaveY, a.z, 0, 1, 0),
            writer.vertex(b.x, eaveY, b.z, 0, 1, 0),
            writer.vertex(c.x, eaveY, c.z, 0, 1, 0),
          );
          roofTriangles++;
          if (canopy)
            writer.triangle(
              writer.vertex(a.x, bottomY, a.z, 0, -1, 0, 0, 0, -1),
              writer.vertex(c.x, bottomY, c.z, 0, -1, 0, 0, 0, -1),
              writer.vertex(b.x, bottomY, b.z, 0, -1, 0, 0, 0, -1),
            );
        }
      if (canopy && light) {
        // The lighter path has no instanced posts; give its roof supports of its own.
        writer.wear(code, storeys, seed, FLAG_BLIND, wallTint);
        const size = 0.36;
        const base = baseLine - 0.25;
        const lift = bottomY - baseLine;
        for (const piece of entry.pieces) {
          const outer = piece.outer;
          const centre = centreOf(outer);
          const step = Math.max(1, Math.ceil(outer.length / 10));
          for (let index = 0; index < outer.length; index += step) {
            const spot = along(outer[index]!, centre, 0.12);
            if (!inside(piece, spot)) continue;
            const x = spot.x;
            const z = spot.z;
            const h = size / 2;
            const corners = [
              { x: x - h, z: z - h },
              { x: x + h, z: z - h },
              { x: x + h, z: z + h },
              { x: x - h, z: z + h },
            ];
            for (let edge = 0; edge < 4; edge++) {
              const a = corners[edge]!;
              const b = corners[(edge + 1) % 4]!;
              const nx = edge === 0 ? 0 : edge === 1 ? 1 : edge === 2 ? 0 : -1;
              const nz = edge === 0 ? -1 : edge === 1 ? 0 : edge === 2 ? 1 : 0;
              wallQuad(a, b, nx, nz, base, bottomY, 0, size, size, lift + 0.35, baseLine);
            }
            wallQuads += 4;
          }
        }
      }
    }
    if (lod === 0 && !software) {
      const outline = whole?.footprint ?? entry.pieces[0]!;
      const place = { outline, axis, eaveY, baseLine, bottomY, hash, wallTint, roofTint };
      const count = items.length;
      if (canopy) addPosts(items, place);
      else if (roof) addPitchedFurniture(items, place, building, look, roof, shared, area.tags);
      else if (parapet) addDeckFurniture(items, place, building);
      // Every tile plans a cut building alike and keeps what stands in it.
      for (let index = items.length - 1; index >= count; index--)
        if (!owns(bounds, items[index]!)) items.splice(index, 1);
    }
    minY = Math.min(minY, resolved.baseY);
    maxY = Math.max(maxY, roof?.ridgeY ?? eaveY + parapet);
  }

  const { vertices, indices } = writer;
  const geometry = new THREE.BufferGeometry();
  const attribute = (
    name: string,
    source: Float32Array | Int16Array | Uint8Array,
    size: number,
    normalized = false,
  ) => {
    const array = source.slice(0, vertices * size);
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size, normalized));
    return array.byteLength;
  };
  let bytes = attribute("position", writer.position, 3);
  bytes += attribute("normal", writer.normal, 4, true);
  bytes += attribute("color", writer.color, 4, true);
  bytes += attribute("lisbonFacade", writer.facade, 4);
  bytes += attribute("lisbonSlope", writer.slope, 2);
  bytes += attribute("lisbonStyle", writer.style, 4);
  const used = writer.index.subarray(0, indices);
  const index = vertices > 65535 ? used.slice() : Uint16Array.from(used);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setDrawRange(0, indices);
  if (vertices > 0) {
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  } else {
    geometry.boundingBox = new THREE.Box3();
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0);
  }
  const stats: ChunkBuildingsStats = {
    chunkId: chunk.id,
    lod,
    buildings: chunk.buildings.length,
    accepted: chunk.buildings.length - rejected,
    rejected,
    heightClamped: 0,
    wallQuads,
    roofTriangles,
    pitchedRoofs,
    roofGableTriangles,
    seamEdgesSkipped,
    vertices,
    triangles: indices / 3,
    drawCalls: indices > 0 ? 1 : 0,
    estimatedBytes: bytes + index.byteLength,
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
    buildMs: performance.now() - started,
  };
  geometry.userData.buildings = stats;
  geometry.userData.dressing = { fronts, items, boards } satisfies BuildingDressing;
  return { geometry, stats, warnings };
}

const TERRACE: Rgb = [0.4, 0.37, 0.32];

const along = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  z: a.z + (b.z - a.z) * t,
});

/** Half-open, so a point on a tile line belongs to one tile. */
const owns = ({ minX, maxX, minZ, maxZ }: WorldChunk["bounds"], { x, z }: Vec2) =>
  x >= minX && x < maxX && z >= minZ && z < maxZ;

/** The part of an edge inside the tile, in metres from `a`. */
function clipEdge(
  a: Vec2,
  b: Vec2,
  width: number,
  { minX, maxX, minZ, maxZ }: WorldChunk["bounds"],
): [number, number] {
  let from = 0;
  let to = 1;
  for (const [start, step, low, high] of [
    [a.x, b.x - a.x, minX, maxX],
    [a.z, b.z - a.z, minZ, maxZ],
  ] as const) {
    if (Math.abs(step) < 1e-9) {
      if (start < low || start >= high) return [0, 0];
      continue;
    }
    const first = (low - start) / step;
    const second = (high - start) / step;
    from = Math.max(from, Math.min(first, second));
    to = Math.min(to, Math.max(first, second));
  }
  return from < to ? [from * width, to * width] : [0, 0];
}

/** Writes the wall from `a` to `b`; `u` runs from `b`, its left end from outside. */
function wallQuad(
  a: Vec2,
  b: Vec2,
  nx: number,
  nz: number,
  bottom: number,
  top: number,
  from: number,
  to: number,
  width: number,
  height: number,
  baseLine: number,
  pavement = 0,
  slope = 0,
) {
  const left = along(b, a, from / width);
  const right = along(b, a, to / width);
  const v0 = bottom - baseLine;
  const v1 = top - baseLine;
  const add = (point: Vec2, y: number, u: number, v: number) =>
    writer.vertex(point.x, y, point.z, nx, 0, nz, u, v, width, height, pavement, slope);
  const bottomRight = add(right, bottom, to, v0);
  const topRight = add(right, top, to, v1);
  const topLeft = add(left, top, from, v1);
  const bottomLeft = add(left, bottom, from, v0);
  writer.triangle(bottomRight, topRight, topLeft);
  writer.triangle(bottomRight, topLeft, bottomLeft);
}

/** A wall follows the ground in steps no longer than this. */
const WALL_STEP = 5;

/** A freestanding wall that keeps its height along a slope, with a flat coping. */
function buildWall(
  { outer, holes }: NormalizedFootprint,
  bounds: WorldChunk["bounds"],
  height: number,
  groundAt: (point: Vec2) => number,
) {
  let quads = 0;
  let caps = 0;
  const dense = [outer, ...holes].map((ring) =>
    ring.flatMap((a, index) => {
      const b = ring[(index + 1) % ring.length]!;
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / WALL_STEP));
      return Array.from({ length: steps }, (_, step) => along(a, b, step / steps));
    }),
  );
  for (const ring of dense)
    ring.forEach((a, index) => {
      const b = ring[(index + 1) % ring.length]!;
      const width = Math.hypot(b.x - a.x, b.z - a.z);
      // The tile line runs through the masonry there; the next tile carries on.
      if (width <= CHUNK_SEAM_EPSILON || isBoundaryEdge(a, b, bounds)) return;
      const nx = (b.z - a.z) / width;
      const nz = -(b.x - a.x) / width;
      const corner = (point: Vec2, u: number, foot: number, v: number) =>
        writer.vertex(point.x, foot + v, point.z, nx, 0, nz, u, v, width, height);
      const [left, right] = [groundAt(b), groundAt(a)];
      const c0 = corner(a, width, right, -1);
      const c1 = corner(a, width, right, height);
      const c2 = corner(b, 0, left, height);
      const c3 = corner(b, 0, left, -1);
      writer.triangle(c0, c1, c2);
      writer.triangle(c0, c2, c3);
      quads++;
    });
  const cap = (point: Vec2) =>
    writer.vertex(point.x, groundAt(point) + height, point.z, 0, 1, 0, 0, 0, -1);
  for (const { a, b, c } of triangulateFootprint(dense[0]!, dense.slice(1))) {
    writer.triangle(cap(a), cap(b), cap(c));
    caps++;
  }
  return { quads, caps };
}

/** Kinds whose ground floor has a shopfront to put a shop in. */
const SHOP_KINDS: ReadonlySet<string> = new Set(["pombaline", "old", "avenue", "modern"]);
/** Kinds that never carry a name. */
const NAMELESS: ReadonlySet<string> = new Set(["wall", "praca", "torreao"]);
/** A hall or mall this large has its shops inside; only its own name goes on the wall. */
const INDOORS = 2500;
const shopsInside = ({ building: { kind, size }, area }: Planned) =>
  size > INDOORS && (kind === "hall" || area.tags.shop === "mall");

interface Wanted {
  readonly place: ShopPlace;
  /** Metres from the wall's left end, seen from outside. */
  readonly u: number;
}
type Trading = Map<Planned, Map<readonly Vec2[], Map<number, Wanted[]>>>;

/** Finds the wall each mapped shop trades from: near its point and facing a street. */
function findWalls(
  buildings: readonly Planned[],
  places: readonly ShopPlace[] | undefined,
  chunk: WorldChunk,
  shared: (a: Vec2, b: Vec2) => boolean,
  fuelOnly = false,
): { trading: Trading; signedFuel: Set<string> } {
  const found: Trading = new Map();
  const signedFuel = new Set<string>();
  if (!places) return { trading: found, signedFuel };
  if (fuelOnly && !places.some((place) => place.fuel)) return { trading: found, signedFuel };
  const sites = buildings
    .filter(({ building }) => !NAMELESS.has(building.kind))
    .map((entry) => {
      const outlines = entry.whole ? [entry.whole.footprint] : entry.pieces;
      const points = outlines.flatMap(({ outer }) => outer);
      const xs = points.map(({ x }) => x);
      const zs = points.map(({ z }) => z);
      return {
        entry,
        outlines,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minZ: Math.min(...zs),
        maxZ: Math.max(...zs),
      };
    });
  const streets = (chunk.roads ?? []).filter(({ class: use }) => use !== "path");
  const toStreet = (point: Vec2) => {
    let nearest = 40;
    for (const { points } of streets)
      for (let index = 1; index < points.length; index++)
        nearest = Math.min(nearest, segmentDistance(point, points[index - 1]!, points[index]!));
    return nearest;
  };
  const named = new Set<string>();
  const hang = (
    entry: Planned,
    ring: readonly Vec2[],
    index: number,
    place: ShopPlace,
    u: number,
  ) => {
    const rings = found.get(entry) ?? new Map<readonly Vec2[], Map<number, Wanted[]>>();
    found.set(entry, rings);
    const walls = rings.get(ring) ?? new Map<number, Wanted[]>();
    rings.set(ring, walls);
    walls.set(index, [...(walls.get(index) ?? []), { place, u }]);
  };
  // A mall shows its name on every side, and each tile hangs the signs it holds.
  if (!fuelOnly)
    for (const { entry, outlines } of sites) {
      if (!shopsInside(entry)) continue;
      const { id, tags } = entry.area;
      const [place] = shopPlaces([{ id, tags, position: entry.building.centre }]);
      if (!place) continue;
      named.add(`${place.name}@${id}`);
      const sides = new Map<number, { ring: readonly Vec2[]; index: number; width: number }>();
      for (const { outer } of outlines)
        outer.forEach((a, index) => {
          const b = outer[(index + 1) % outer.length]!;
          const width = Math.hypot(b.x - a.x, b.z - a.z);
          if (width < 14 || shared(a, b)) return;
          const side = Math.round(Math.atan2(b.x - a.x, b.z - a.z) / (Math.PI / 2)) & 3;
          if (width > (sides.get(side)?.width ?? 0)) sides.set(side, { ring: outer, index, width });
        });
      for (const { ring, index, width } of sides.values()) {
        const a = ring[index]!;
        const b = ring[(index + 1) % ring.length]!;
        const { x, z } = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        const { minX, maxX, minZ, maxZ } = chunk.bounds;
        if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
        hang(entry, ring, index, place, width / 2);
      }
    }
  // A fuel brand goes on its canopy when mapped, otherwise on the station building.
  const stationRank = (entry: Planned) => {
    const { kind } = entry.building;
    const tags = entry.area.tags;
    if (kind === "canopy" || tags.amenity === "fuel") return 2;
    const type = tags.building;
    if (
      type === "yes" ||
      type === "industrial" ||
      type === "retail" ||
      type === "commercial" ||
      type === "warehouse" ||
      /car/.test(tags.shop ?? "")
    )
      return 1;
    return 0;
  };
  for (const place of places) {
    if (fuelOnly && !place.fuel) continue;
    const { at } = place;
    const reach = place.fuel ? 40 : 12;
    const near = sites.filter(
      ({ minX, maxX, minZ, maxZ, entry }) =>
        at.x > minX - reach &&
        at.x < maxX + reach &&
        at.z > minZ - reach &&
        at.z < maxZ + reach &&
        (!place.fuel || entry.area.id === place.id || stationRank(entry) > 0),
    );
    const holding = near
      .filter(
        ({ entry, outlines }) =>
          (entry.building.kind !== "canopy" || place.fuel) &&
          (entry.area.id === place.id || outlines.some((outline) => inside(outline, at))),
      )
      .sort((a, b) =>
        place.fuel
          ? stationRank(b.entry) - stationRank(a.entry) ||
            a.entry.building.size - b.entry.building.size
          : a.entry.building.size - b.entry.building.size,
      );
    const candidates = holding.length ? holding.slice(0, 1) : near;
    let best: { entry: Planned; ring: readonly Vec2[]; index: number; u: number } | undefined;
    let least = Infinity;
    for (const { entry, outlines } of candidates) {
      if (entry.building.kind === "canopy" && !place.fuel) continue;
      if (shopsInside(entry) && !place.anchor && entry.area.id !== place.id) continue;
      for (const { outer } of outlines)
        for (let index = 0; index < outer.length; index++) {
          const a = outer[index]!;
          const b = outer[(index + 1) % outer.length]!;
          const width = Math.hypot(b.x - a.x, b.z - a.z);
          if (width < 2 || shared(a, b)) continue;
          const away = segmentDistance(at, a, b);
          // Outside every outline, only a wall right beside the point will do.
          if (!holding.length && away > reach) continue;
          if (away >= least) continue;
          // The rest of a cut wall belongs to a tile that does not know this place.
          const [low, high] = entry.whole ? clipEdge(b, a, width, chunk.bounds) : [0, width];
          if (high - low < 2) continue;
          const nx = (b.z - a.z) / width;
          const nz = -(b.x - a.x) / width;
          const t =
            Math.min(
              high,
              Math.max(low, ((at.x - b.x) * (a.x - b.x) + (at.z - b.z) * (a.z - b.z)) / width),
            ) / width;
          const door = along(b, a, t);
          const cost =
            away +
            0.8 * toStreet({ x: door.x + nx * 1.5, z: door.z + nz * 1.5 }) +
            (width < 3.5 ? 6 : 0) +
            (place.fuel ? (2 - stationRank(entry)) * 8 : 0);
          if (cost < least) {
            least = cost;
            best = { entry, ring: outer, index, u: t * width };
          }
        }
    }
    if (!best) continue;
    if (place.fuel) signedFuel.add(place.id);
    if (fuelOnly) continue;
    // One shop is often mapped as a point and as its building.
    const once = `${place.name}@${best.entry.area.id}`;
    if (named.has(once)) continue;
    named.add(once);
    hang(best.entry, best.ring, best.index, place, best.u);
  }
  return { trading: found, signedFuel };
}

/**
 * Standalone brand totems for fuel stations whose only mapped neighbours are
 * houses: a double-sided board on a post at the mapped POI, facing the street.
 */
function fuelTotems(
  places: readonly ShopPlace[] | undefined,
  signedFuel: ReadonlySet<string>,
  chunk: WorldChunk,
  sampler: BuildingsBuildOptions["sampler"],
  bounds: WorldChunk["bounds"],
): { boards: NameBoard[]; items: RoofItem[] } {
  const boards: NameBoard[] = [];
  const items: RoofItem[] = [];
  if (!places) return { boards, items };
  const streets = (chunk.roads ?? []).filter(({ class: use }) => use !== "path");
  for (const place of places) {
    if (!place.fuel || signedFuel.has(place.id) || !owns(bounds, place.at)) continue;
    const { x, z } = place.at;
    let nx = 0;
    let nz = 1;
    let nearest = Infinity;
    let road = place.at;
    for (const { points } of streets)
      for (let index = 1; index < points.length; index++) {
        const a = points[index - 1]!;
        const b = points[index]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const long = dx * dx + dz * dz;
        const t = long ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / long)) : 0;
        const px = a.x + dx * t;
        const pz = a.z + dz * t;
        const distance = Math.hypot(px - x, pz - z);
        if (distance > 0.5 && distance < nearest) {
          nearest = distance;
          nx = (px - x) / distance;
          nz = (pz - z) / distance;
          road = { x: px, z: pz };
        }
      }
    // A POI mapped inside a building (some stations sit under apartments) gets
    // its totem on the pavement between that building and the street.
    const spot = outsideBuildings(place.at, chunk.buildings, road);
    if (!owns(bounds, spot)) continue;
    const ground = sampler?.getHeightAt(spot.x, spot.z);
    const base = ground !== undefined && Number.isFinite(ground) ? ground : 0;
    const height = 0.9;
    const width = 3.2;
    // The post rises 3.1 m; seat the board above it rather than through it.
    const y = base + 3.1 + height / 2 + 0.06;
    for (const side of [1, -1] as const)
      boards.push({
        x: spot.x + nx * 0.03 * side,
        y,
        z: spot.z + nz * 0.03 * side,
        nx: nx * side,
        nz: nz * side,
        width,
        height,
        name: place.name,
        paint: place.paint,
        ink: place.ink,
      });
    const metal: Rgb = [0.32, 0.34, 0.35];
    items.push({
      part: "post",
      x: spot.x,
      y: base,
      z: spot.z,
      nx,
      nz,
      scale: [1.8, 3.1, 1.8],
      wall: metal,
      roof: metal,
    });
  }
  return { boards, items };
}

/** Moves a point out of any building footprint toward the street, onto the pavement. */
function outsideBuildings(point: Vec2, buildings: readonly GeoArea[], toward: Vec2): Vec2 {
  const blocked = (p: Vec2) =>
    buildings.some(
      ({ footprint }) =>
        pointInRing(p, footprint.outer) && !footprint.holes.some((hole) => pointInRing(p, hole)),
    );
  if (!blocked(point)) return point;
  const dx = toward.x - point.x;
  const dz = toward.z - point.z;
  const length = Math.hypot(dx, dz) || 1;
  const ux = dx / length;
  const uz = dz / length;
  for (let step = 0.5; step <= length + 6; step += 0.5) {
    const candidate = { x: point.x + ux * step, z: point.z + uz * step };
    if (!blocked(candidate))
      return { x: point.x + ux * (step + 1.5), z: point.z + uz * (step + 1.5) };
  }
  return point;
}

function segmentDistance(point: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const long = dx * dx + dz * dz;
  const t = long
    ? Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.z - a.z) * dz) / long))
    : 0;
  return Math.hypot(a.x + dx * t - point.x, a.z + dz * t - point.z);
}

function openShops(
  wanted: readonly Wanted[],
  code: number,
  storeys: number,
  width: number,
  height: number,
  seed: number,
  from: number,
  to: number,
): ShopRun[] {
  const { bays, span, shape } = layoutWall(code, storeys, width, height);
  if (span < shape.bay * 0.7) return [];
  const free = Array.from({ length: bays }, (_, bay) => {
    const middle = (bay + 0.5) * span;
    return middle >= from && middle < to && !isDoorBay(code, bays, bay, seed);
  });
  return shareBays(wanted, span, free);
}

/** Cuts the stretches of a wall wherever a shopfront starts or stops. */
function splitAtShops(
  stretches: readonly Stretch[],
  shops: readonly ShopRun[],
  code: number,
  storeys: number,
  width: number,
  height: number,
): (Stretch & { readonly shop: boolean })[] {
  if (!shops.length) return stretches.map((stretch) => ({ ...stretch, shop: false }));
  const { span } = layoutWall(code, storeys, width, height);
  const cuts = [...new Set(shops.flatMap(({ from, to }) => [from * span, to * span]))].sort(
    (a, b) => a - b,
  );
  return stretches.flatMap((stretch) => {
    const edges = [
      stretch.from,
      ...cuts.filter((u) => u > stretch.from + 1e-3 && u < stretch.to - 1e-3),
      stretch.to,
    ];
    return edges.slice(1).map((to, index) => {
      const from = edges[index]!;
      const middle = (from + to) / 2;
      const shop = shops.some((run) => middle > run.from * span && middle < run.to * span);
      return { ...stretch, from, to, shop };
    });
  });
}

/** Names on walls without shopfronts: halls, offices, kiosks and fuel canopies. */
function nameWall(
  wanted: readonly Wanted[],
  wall: {
    readonly a: Vec2;
    readonly b: Vec2;
    readonly nx: number;
    readonly nz: number;
    readonly width: number;
    readonly from: number;
    readonly to: number;
    readonly baseLine: number;
    readonly eaveY: number;
  },
  kind: string,
  stretches: readonly Stretch[],
): NameBoard[] {
  const { a, b, nx, nz, width, from, to, baseLine, eaveY } = wall;
  const room = (to - from) / wanted.length;
  if (room < 1.4) return [];
  return [...wanted]
    .sort((one, other) => one.u - other.u)
    .map(({ place, u }, index) => {
      const { name, paint, ink } = place;
      const tall = eaveY - baseLine;
      const height =
        kind === "hall"
          ? Math.min(2.6, Math.max(0.7, tall * 0.2))
          : kind === "canopy"
            ? 0.42
            : place.fuel
              ? 0.72
              : 0.52;
      const long = Math.min(room * 0.92, height * (1.6 + 0.62 * name.length));
      const low = from + index * room + long / 2;
      const high = from + (index + 1) * room - long / 2;
      const middle = Math.min(Math.max(u, low), high);
      const spot = along(b, a, middle / width);
      const foot = stretches.find((part) => middle >= part.from && middle <= part.to);
      const pavement = Math.max(0, foot ? foot.pavement + foot.slope * middle : 0);
      const y =
        kind === "canopy"
          ? eaveY - 0.225
          : kind === "hall"
            ? eaveY - height * 0.75
            : Math.min(eaveY - height * 0.7, baseLine + pavement + 3.35);
      return {
        x: spot.x + nx * 0.16,
        y,
        z: spot.z + nz * 0.16,
        nx,
        nz,
        width: long,
        height,
        name,
        paint,
        ink,
      };
    });
}

interface Stretch {
  readonly from: number;
  readonly to: number;
  readonly pavement: number;
  readonly slope: number;
}

/** Straight-line pavement under a wall, split at bay edges where the street bends. */
function pavementAlong(
  left: Vec2,
  right: Vec2,
  nx: number,
  nz: number,
  width: number,
  from: number,
  to: number,
  baseLine: number,
  sampler: NonNullable<BuildingsBuildOptions["sampler"]>,
  code: number,
  storeys: number,
  height: number,
): Stretch[] {
  const at = (u: number) => {
    const { x, z } = along(left, right, u / width);
    const y = sampler.getHeightAt(x + nx * 0.4, z + nz * 0.4);
    return y === undefined || !Number.isFinite(y) ? 0 : y - baseLine;
  };
  const line = (u0: number, g0: number, u1: number, g1: number): Stretch => {
    const slope = u1 > u0 ? (g1 - g0) / (u1 - u0) : 0;
    return { from: Math.max(u0, from), to: Math.min(u1, to), pavement: g0 - slope * u0, slope };
  };
  const g0 = at(0);
  const g1 = at(width);
  if (width < 9 || Math.abs(at(width / 2) - (g0 + g1) / 2) < BEND) return [line(0, g0, width, g1)];
  const { bays, span } = layoutWall(code, storeys, width, height);
  const step = Math.max(1, Math.round(9 / span));
  const result: Stretch[] = [];
  let u = 0;
  let g = g0;
  for (let bay = step; u < width; bay += step) {
    const next = bay + step > bays ? width : bay * span;
    const high = at(next);
    const stretch = line(u, g, next, high);
    if (stretch.to - stretch.from > 1e-3) result.push(stretch);
    u = next;
    g = high;
  }
  return result;
}

/** Size and bearing of a square tower, from its mapped outline. */
function placeTower(outline: PolygonFootprint, y: number, wall: Rgb): RoofItem | undefined {
  const rect = minimumAreaRectangle(outline.outer);
  if (!rect) return undefined;
  const { centre, axis, halfAlong, halfAcross } = rect;
  return {
    part: "torreao",
    x: centre.x,
    y,
    z: centre.z,
    nx: axis.x,
    nz: axis.z,
    scale: [halfAcross / 11.8, 1, halfAlong / 11.8],
    wall,
    roof: wall,
  };
}

interface RoofPlace {
  readonly outline: NormalizedFootprint;
  /** Outward normal of the longest wall. */
  readonly axis: Vec2;
  readonly eaveY: number;
  readonly baseLine: number;
  readonly bottomY: number;
  readonly hash: number;
  readonly wallTint: Rgb;
  readonly roofTint: Rgb;
}

const inside = ({ outer, holes }: NormalizedFootprint, point: Vec2) =>
  pointInRing(point, outer) && !holes.some((hole) => pointInRing(point, hole));

function item(
  place: RoofPlace,
  part: RoofPart,
  { x, z }: Vec2,
  y: number,
  facing: Vec2 = place.axis,
  scale: RoofItem["scale"] = [1, 1, 1],
): RoofItem {
  return {
    part,
    x,
    y,
    z,
    nx: facing.x,
    nz: facing.z,
    scale,
    wall: place.wallTint,
    roof: place.roofTint,
  };
}

function centreOf(ring: readonly Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const point of ring) {
    x += point.x;
    z += point.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

function addPosts(items: RoofItem[], place: RoofPlace) {
  const { outer } = place.outline;
  const centre = centreOf(outer);
  const step = Math.max(1, Math.ceil(outer.length / 10));
  const lift = place.bottomY - place.baseLine;
  for (let index = 0; index < outer.length; index += step) {
    const spot = along(outer[index]!, centre, 0.12);
    if (inside(place.outline, spot))
      items.push(item(place, "post", spot, place.baseLine - 0.3, place.axis, [1, lift + 0.3, 1]));
  }
}

function addPitchedFurniture(
  items: RoofItem[],
  place: RoofPlace,
  { kind, size, house }: Classified,
  { cover }: BuildingLook,
  roof: PitchedRoofPlan,
  shared: (a: Vec2, b: Vec2) => boolean,
  tags: GeoArea["tags"],
) {
  if (cover !== "clay" || size < 24) return;
  addRidges(items, place, roof);
  if (kind === "annex" || kind === "monument" || size < 36) return;
  const { outer } = place.outline;
  const { hash } = place;
  const chance = parseFloat(tags["roof:levels"] ?? "0") >= 1 ? 1 : (DORMERS[kind] ?? 0);
  if (!house && dice(hash, 20) < chance) {
    let budget = 14;
    for (let index = 0; index < outer.length && budget > 0; index++) {
      const a = outer[index]!;
      const b = outer[(index + 1) % outer.length]!;
      const width = Math.hypot(b.x - a.x, b.z - a.z);
      if (width < 6 || shared(a, b)) continue;
      const facing = { x: (b.z - a.z) / width, z: -(b.x - a.x) / width };
      const { bays, span } = layoutWall(KINDS[kind].code, 1, width, 4);
      const every = bays > 5 ? 2 : 1;
      for (
        let bay = bays > 2 ? 1 : 0;
        bay < bays - (bays > 2 ? 1 : 0) && budget > 0;
        bay += every
      ) {
        const spot = along(b, a, ((bay + 0.5) * span) / width);
        const over = (inset: number) =>
          roofHeightAt(roof.faces, spot.x - facing.x * inset, spot.z - facing.z * inset);
        const front = over(1);
        const back = over(2.6);
        // Only on a slope that climbs away from the street and carries the ridge.
        if (front === undefined || back === undefined || back - front < 0.45) continue;
        items.push(
          item(
            place,
            "dormer",
            { x: spot.x - facing.x, z: spot.z - facing.z },
            front + 0.12,
            facing,
            [0.9, 0.9, 1],
          ),
        );
        budget--;
      }
    }
  }
  const centre = centreOf(outer);
  const stacks = house || size < 90 ? 1 : 1 + Math.floor(dice(hash, 21) * 2.2);
  for (let stack = 0; stack < stacks; stack++) {
    if (dice(hash, 22 + stack) > 0.72) continue;
    const corner = outer[Math.floor(dice(hash, 25 + stack) * outer.length)]!;
    const spot = along(centre, corner, 0.35 + 0.3 * dice(hash, 28 + stack));
    const y = inside(place.outline, spot) ? roofHeightAt(roof.faces, spot.x, spot.z) : undefined;
    if (y !== undefined)
      items.push(item(place, kind === "modern" ? "vent" : "chimney", spot, y, place.axis));
  }
}

/** Half-round tiles along every level line where two slopes meet at the top. */
function addRidges(items: RoofItem[], place: RoofPlace, { faces, eaveY }: PitchedRoofPlan) {
  const open = new Map<number, number>();
  for (const { a, b, c, kind } of faces) {
    if (kind !== "roof") continue;
    const facing = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      if (Math.abs(p.y - q.y) > 0.05 || p.y < eaveY + 0.5) continue;
      const length = Math.hypot(q.x - p.x, q.z - p.z);
      if (length < 0.8) continue;
      const key = edgeKey(p, q);
      const other = open.get(key);
      if (other === undefined) open.set(key, facing);
      // Two halves of one slope share an edge too, but they face the same way.
      else if (Math.abs(other - facing) > 0.05)
        items.push(
          item(
            place,
            "ridge",
            { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2 },
            p.y,
            { x: (q.z - p.z) / length, z: -(q.x - p.x) / length },
            [length, 1, 1],
          ),
        );
    }
  }
}

const DORMERS: Partial<Record<Classified["kind"], number>> = {
  pombaline: 0.62,
  avenue: 0.4,
  old: 0.08,
  praca: 0,
};

const SOUTH: Vec2 = { x: 0, z: 1 };

function addDeckFurniture(items: RoofItem[], place: RoofPlace, { kind, size }: Classified) {
  if (size < 90) return;
  const { hash, axis } = place;
  const { outer } = place.outline;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const { x, z } of outer) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const hall = kind === "hall";
  const wanted = Math.min(hall ? 46 : 14, Math.max(1, Math.round(size / (hall ? 420 : 150))));
  const placed: Vec2[] = [];
  for (let attempt = 0; attempt < wanted * 3 && placed.length < wanted; attempt++) {
    const spot = {
      x: minX + (maxX - minX) * dice(hash, 40 + attempt * 2),
      z: minZ + (maxZ - minZ) * dice(hash, 41 + attempt * 2),
    };
    const reach = 3.4;
    const fits =
      inside(place.outline, { x: spot.x + reach, z: spot.z + reach }) &&
      inside(place.outline, { x: spot.x - reach, z: spot.z + reach }) &&
      inside(place.outline, { x: spot.x + reach, z: spot.z - reach }) &&
      inside(place.outline, { x: spot.x - reach, z: spot.z - reach }) &&
      placed.every((other) => Math.hypot(other.x - spot.x, other.z - spot.z) > 7.5);
    if (!fits) continue;
    const roll = dice(hash, 140 + attempt);
    const part: RoofPart =
      !hall && placed.length === 0
        ? "stairhead"
        : hall
          ? roll < 0.5
            ? "skylight"
            : roll < 0.8
              ? "plant"
              : "solar"
          : kind === "office"
            ? roll < 0.75
              ? "plant"
              : "skylight"
            : roll < 0.42
              ? "vent"
              : roll < 0.7
                ? "solar"
                : "plant";
    placed.push(spot);
    items.push(item(place, part, spot, place.eaveY, part === "solar" ? SOUTH : axis));
  }
}
