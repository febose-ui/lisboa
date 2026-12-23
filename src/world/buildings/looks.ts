import type { GeoArea, PolygonFootprint, Vec2 } from "../../contracts";
import { ringArea } from "./footprint";
import {
  classifyDistrict,
  DEFAULT_FOUNDATION_DEPTH,
  parseLengthTag,
  parseLevelsTag,
  type GroundRange,
  type ResolvedBuildingHeight,
} from "./height";

/**
 * What a building is, read from its tags, size and place. Each kind has its own
 * storey heights, window rhythm, ground floor, palette and roof.
 */
export type BuildingKind =
  /** Post-1755 blocks of the Baixa and Chiado: tall shutterless sashes in stone frames. */
  | "pombaline"
  /** Small plaster houses of Alfama, Mouraria, Bica and the old villages. */
  | "old"
  /** Avenue blocks from about 1870 to 1940. */
  | "avenue"
  /** Concrete frame apartments and everyday institutions since then. */
  | "modern"
  /** Curtain walls. */
  | "office"
  /** Malls, warehouses, factories: panels, no windows to speak of. */
  | "hall"
  /** Churches, castle walls and other stone monuments. */
  | "monument"
  /** Sheds, garages, kiosks, plant rooms. */
  | "annex"
  /** Praça do Comércio wings, behind the sculpted arcades. */
  | "praca"
  /** The two corner towers of the square. */
  | "torreao"
  /** A roof on posts: fuel stations, market covers, shelters. */
  | "canopy"
  /** Boundary and castle walls, aqueducts, wall fountains: masonry with nobody inside. */
  | "wall";

export interface KindShape {
  /** Number the shader sees. */
  readonly code: number;
  /** Width of one window bay. */
  readonly bay: number;
  readonly ground: number;
  readonly storey: number;
  /** Window: half width, then sill and head above the floor. */
  readonly window: readonly [half: number, sill: number, head: number];
  /** Width of the stone or painted surround. */
  readonly trim: number;
  /** Tallest roof this kind carries. */
  readonly roof: number;
}

export const KINDS: Readonly<Record<BuildingKind, KindShape>> = {
  pombaline: shape(0, 2.9, 4.1, 3.15, [0.58, 0.72, 2.62], 0.17, 4.6),
  old: shape(1, 2.7, 3.2, 2.75, [0.47, 0.82, 2.14], 0.13, 3.4),
  avenue: shape(2, 2.75, 4.2, 3.45, [0.56, 0.3, 2.78], 0.19, 4.2),
  modern: shape(3, 3.5, 3.3, 2.9, [0.86, 0.95, 2.3], 0.05, 2.8),
  office: shape(4, 1.6, 4.4, 3.6, [0.74, 0.5, 3.1], 0.05, 2.5),
  hall: shape(5, 6, 6, 4.2, [2.3, 2.2, 3.4], 0.08, 3),
  monument: shape(6, 5.4, 6, 5, [0.62, 1.8, 4.1], 0.24, 6),
  annex: shape(7, 3.2, 2.9, 2.7, [0.42, 1.05, 2], 0.06, 1.6),
  praca: shape(8, 4.6, 7.1, 3.15, [0.62, 0.42, 2.5], 0.2, 5),
  torreao: shape(9, 4.6, 7.1, 5.6, [0.78, 0.7, 3.9], 0.24, 3.6),
  canopy: shape(10, 6, 4.4, 3, [0, 0, 0], 0, 0),
  wall: shape(11, 6, 2.6, 2.6, [0, 0, 0], 0, 0),
};

function shape(
  code: number,
  bay: number,
  ground: number,
  storey: number,
  window: readonly [number, number, number],
  trim: number,
  roof: number,
): KindShape {
  return { code, bay, ground, storey, window, trim, roof };
}

/** Shapes in shader order. */
export const KIND_LIST: readonly KindShape[] = Object.values(KINDS).sort((a, b) => a.code - b.code);

const MONUMENTS =
  /^(church|chapel|cathedral|basilica|monastery|convent|mosque|temple|synagogue|bridge|tower)$/;
const HISTORIC = /^(castle|monastery|fort|aqueduct|city_gate|tower|citywalls|church|chapel|ruins)$/;
const HALLS =
  /^(retail|industrial|warehouse|supermarket|hangar|parking|manufacture|sports_hall|sports_centre|stadium|grandstand|train_station|transportation|barn|farm_auxiliary)$/;
const HALL_SHOPS = /^(mall|supermarket|car|car_repair|car_parts|doityourself|furniture|wholesale)$/;
const ANNEXES =
  /^(shed|garage|garages|kiosk|hut|service|toilets|guardhouse|cabin|greenhouse|stable|storage_tank|bunker|aviary|elevator|container|ruins|sty)$/;
const HOUSES = /^(house|detached|semidetached_house|terrace|bungalow|villa|farm)$/;
const OFFICES = /^(office|commercial|hotel)$/;

const COLUMNS = /^(pillar|support)$/;
const BARRIERS = /^(wall|retaining_wall|city_wall|fence|hedge)$/;

/**
 * Masonry that OSM also tags `building=yes`. Extruded as a house it becomes a
 * slab one room deep with windows on both sides.
 */
function isFreeStanding(tags: GeoArea["tags"], { outer }: PolygonFootprint, size: number) {
  if (tags.building === "roof") return false;
  let around = 0;
  for (let index = 0; index < outer.length; index++) {
    const a = outer[index]!;
    const b = outer[(index + 1) % outer.length]!;
    around += Math.hypot(b.x - a.x, b.z - a.z);
  }
  // Mean depth: twice the area over the perimeter, exact for a long strip.
  const depth = around > 0 ? (2 * size) / around : 0;
  // Towers, substations and viewpoints carry barrier tags too.
  if (BARRIERS.test(tags.barrier ?? "")) return depth < 2.6;
  if (tags.wall === "castle_wall") return true;
  if (tags.amenity === "fountain") return true;
  if (tags.historic === "aqueduct") return depth < 3;
  const named = tags.name ?? tags["addr:housenumber"] ?? tags["building:levels"] ?? tags.shop;
  return (tags.building ?? "yes") === "yes" && !named && depth < 1.7 && around > 40;
}

const STONE_WALLS = /^(city_wall|retaining_wall)$/;

/** Bare stone rather than rendered and painted. */
export function isStoneWall(tags: GeoArea["tags"]): boolean {
  return (
    STONE_WALLS.test(tags.barrier ?? "") ||
    tags.wall === "castle_wall" ||
    tags.historic !== undefined ||
    tags.amenity === "fountain"
  );
}

/** Height of a freestanding wall above the ground at its foot. */
export function wallHeight(tags: GeoArea["tags"]): number {
  const height = parseLengthTag(tags["height"]);
  if (height && height > 0) return Math.min(height, 30);
  if (tags.barrier === "city_wall" || tags.wall === "castle_wall") return 7;
  if (tags.historic === "aqueduct") return 5;
  if (tags.amenity === "fountain") return 3.6;
  if (tags.barrier === "retaining_wall") return 1.6;
  return tags.barrier === "fence" || tags.barrier === "hedge" ? 1.8 : 2.6;
}

/** Kerbs and buried tanks: mapped as buildings, with nothing standing on the ground. */
export function standsAboveGround(tags: GeoArea["tags"]): boolean {
  return tags.barrier !== "kerb" && tags.location !== "underground";
}

/** The two towers at the river end of Praça do Comércio, modelled in Blender. */
export const TOWER_IDS: ReadonlySet<string> = new Set(["way/96313047", "way/96315907"]);

/** The yellow ministries round the square share one cornice, 16.6 m up. */
function inMinistries({ x, z }: Vec2, tags: GeoArea["tags"]): boolean {
  return tags["building:colour"] === "#dbbe39" && x > -260 && x < 260 && z > -150 && z < 130;
}

/** The grid laid out after 1755, from the square to Rossio, along Rua Augusta's bearing. */
function inBaixa({ x, z }: Vec2): boolean {
  const across = 0.957 * (x + 28) - 0.29 * (z + 92);
  const along = -0.29 * (x + 28) - 0.957 * (z + 92);
  return across > -330 && across < 235 && along > -200 && along < 860;
}

type Zone = "baixa" | "chiado" | "old" | "avenue" | "outer";

const box = ({ x, z }: Vec2, minX: number, maxX: number, minZ: number, maxZ: number) =>
  x > minX && x < maxX && z > minZ && z < maxZ;

/** Which part of the city a point is in, by when it was mostly built. */
export function cityZone(point: Vec2): Zone {
  if (inBaixa(point)) return "baixa";
  // Alfama, Castelo, Mouraria and Graça; Bairro Alto and Bica; Madragoa; Belém.
  if (box(point, 140, 1650, -1700, 400) || box(point, -1150, -560, -1250, 40)) return "old";
  if (box(point, -560, 140, -1150, 60)) return "chiado";
  if (box(point, -2350, -1150, -950, 250) || box(point, -7100, -5100, 700, 1700)) return "old";
  if (box(point, -3300, 1300, -4700, 250)) return "avenue";
  return "outer";
}

export interface Classified {
  readonly kind: BuildingKind;
  readonly zone: Zone;
  /** Gross outline area in square metres. */
  readonly size: number;
  readonly centre: Vec2;
  /** A one-family house rather than a block. */
  readonly house: boolean;
}

function middle({ outer }: PolygonFootprint): Vec2 {
  let x = 0;
  let z = 0;
  for (const point of outer) {
    x += point.x;
    z += point.z;
  }
  return { x: x / outer.length, z: z / outer.length };
}

export function classifyBuilding(
  tags: GeoArea["tags"],
  footprint: PolygonFootprint,
  id = "",
): Classified {
  const use = (tags.building ?? "yes").split(";")[0]!;
  const size = ringArea(footprint.outer);
  const centre = middle(footprint);
  const zone = cityZone(centre);
  const levels = parseLevelsTag(tags["building:levels"]) ?? 0;
  const tall = levels || (parseLengthTag(tags["height"]) ?? 0) / 3.1;
  const house = HOUSES.test(use) || (zone === "outer" && size < 130 && tall < 4);
  const historic = zone !== "outer";
  const kind = ((): BuildingKind => {
    if (TOWER_IDS.has(id)) return "torreao";
    if (inMinistries(centre, tags)) return "praca";
    if (use === "roof" || use === "carport" || tags.amenity === "shelter") return "canopy";
    if (isFreeStanding(tags, footprint, size)) return "wall";
    const palace = /^(palace|manor|stately)$/.test(tags.castle_type ?? "");
    if (
      MONUMENTS.test(use) ||
      COLUMNS.test(use) ||
      tags.amenity === "place_of_worship" ||
      (HISTORIC.test(tags.historic ?? "") && !palace)
    )
      return "monument";
    if (ANNEXES.test(use) || size < 24) return "annex";
    // Above three storeys a mall or supermarket is a proper building with shops in it.
    const low = tall <= 3.5;
    if (HALL_SHOPS.test(tags.shop ?? "") && size > 500 && low) return "hall";
    if (
      HALLS.test(use) &&
      (size > 700 || (!historic && use !== "retail")) &&
      (use === "retail" || use === "supermarket" ? low : tall < 6)
    )
      return "hall";
    if (palace) return zone === "baixa" || zone === "chiado" ? "pombaline" : "avenue";
    if (use === "yes" && zone === "outer" && size > 4500 && tall < 5 && !tags.amenity)
      return "hall";
    if (tall > 8.5) return OFFICES.test(use) || tags.office ? "office" : "modern";
    if (zone === "baixa" || zone === "chiado") return "pombaline";
    if (zone === "old") return size > 420 && tall > 3.5 ? "avenue" : "old";
    if (OFFICES.test(use) && (size > 600 || !historic)) return "office";
    if (house) return "old";
    if (zone === "avenue") return tall > 6.5 || size > 1100 ? "modern" : "avenue";
    return "modern";
  })();
  return { kind, zone, size, centre, house };
}

/** 32-bit hash with well mixed low bits, so neighbours with close ids differ. */
export function hashId(id: string): number {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** Independent fractions in [0, 1) from one hash. */
export function dice(hash: number, face: number): number {
  let mixed = Math.imul(hash ^ Math.imul(face + 1, 0x9e3779b9), 0x85ebca6b);
  mixed ^= mixed >>> 15;
  mixed = Math.imul(mixed, 0xc2b2ae35);
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

export interface Storeyed extends Classified {
  /** Storeys from the map, when it has them. */
  readonly mapped?: number;
}

/** Storeys the map states or implies, or undefined when it says nothing usable. */
export function mappedStoreys(tags: GeoArea["tags"], kind: BuildingKind): number | undefined {
  const levels = parseLevelsTag(tags["building:levels"]);
  const height = parseLengthTag(tags["height"]);
  if (levels && !(height && swapped(levels, height))) return Math.max(1, Math.round(levels));
  if (!height || height <= 0) return undefined;
  if (levels && swapped(levels, height)) return Math.max(1, Math.round(height));
  if (typedFromStoreys(tags, kind, height)) return Math.max(1, height / 3);
  const { ground, storey } = KINDS[kind];
  return Math.max(1, Math.round((height * 0.88 - ground) / storey) + 1);
}

/**
 * Baixa heights were typed in at three metres a storey, often without the
 * storeys, so 12 m there is the cornice of a four-storey block.
 */
function typedFromStoreys(tags: GeoArea["tags"], kind: BuildingKind, height: number): boolean {
  return kind === "pombaline" && !tags.source && height % 3 === 0 && height < 28;
}

/** Fifteen levels in five metres: the two values were entered the wrong way round. */
export function swapped(levels: number, height: number): boolean {
  return levels > 6 && height < levels * 1.5 && height === Math.round(height) && height > 1;
}

const NEAR = 75;

/**
 * Storeys for a building the map gives no height for: what its kind usually has
 * at that size and place, pulled towards comparable mapped neighbours. Lisbon
 * streets keep a fairly even cornice line, so neighbours count for most.
 */
export function inferStoreys(
  building: Classified,
  hash: number,
  neighbours: Iterable<Storeyed>,
): number {
  const { kind, zone, size, centre, house } = building;
  if (kind === "annex" || kind === "canopy" || kind === "wall") return 1;
  if (kind === "hall") return size > 12000 ? 3 : size > 4000 ? 2 : 1;
  if (kind === "monument") return size > 260 ? 2 : 1;
  if (kind === "praca" || kind === "torreao") return 4;
  const roll = dice(hash, 0);
  const usual = house
    ? 1.8 + roll * 0.6
    : kind === "pombaline"
      ? (zone === "baixa" ? 4.6 : 4) + roll * 0.8 - (size < 70 ? 1.2 : 0)
      : kind === "old"
        ? 2.1 + roll * 1.3 + (size > 110 ? 0.4 : 0) - (size < 45 ? 0.6 : 0)
        : kind === "avenue"
          ? (size < 100 ? 2.8 : 3.9) + roll * 1.2
          : kind === "office"
            ? 3.5 + roll * 3
            : size < 110
              ? 1.6 + roll
              : size > 1500
                ? 2.4 + roll
                : 3.4 + roll * 2.4;
  let total = usual * 1.2;
  let weight = 1.2;
  for (const other of neighbours) {
    if (!other.mapped || other.mapped > 12) continue;
    if (other.kind !== kind && !(isBlock(other.kind) && isBlock(kind))) continue;
    if (other.house !== house) continue;
    const distance = Math.hypot(other.centre.x - centre.x, other.centre.z - centre.z);
    if (distance > NEAR) continue;
    // A shed says little about the block beside it.
    const alike = Math.min(other.size, size) / Math.max(other.size, size);
    const pull = (0.35 + 0.65 * Math.sqrt(alike)) * (1 - distance / (NEAR * 1.15)) ** 2 * 2;
    total += other.mapped * pull;
    weight += pull;
  }
  return Math.max(1, Math.round(total / weight));
}

const isBlock = (kind: BuildingKind) =>
  kind === "pombaline" || kind === "old" || kind === "avenue" || kind === "modern";

export type Rgb = readonly [number, number, number];

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

function swatch(hex: number): Rgb {
  return [
    linear(((hex >> 16) & 255) / 255),
    linear(((hex >> 8) & 255) / 255),
    linear((hex & 255) / 255),
  ];
}

/** Swatches with the share of buildings that get them. */
function palette(...entries: readonly (readonly [share: number, hex: number])[]) {
  const total = entries.reduce((sum, [share]) => sum + share, 0);
  let running = 0;
  return entries.map(([share, hex]) => {
    running += share / total;
    return { upTo: running, colour: swatch(hex) };
  });
}

type Palette = ReturnType<typeof palette>;

const LIME = 0xe9e4d8;
const WARM_WHITE = 0xe6dcc6;
const CREAM = 0xe8d8b2;
const STRAW = 0xe2c88f;
const OCHRE = 0xd6ad66;
const PINK = 0xdcb8a6;
const ROSE = 0xc98f7c;
const SAGE = 0xc3cbb4;
const GREY = 0xcfcbc1;
const FADED_BLUE = 0xb9c7cd;
const BRICK = 0xa86a50;

const WALLS: Readonly<Record<BuildingKind, Palette>> = {
  pombaline: palette(
    [22, LIME],
    [20, WARM_WHITE],
    [19, CREAM],
    [13, STRAW],
    [6, OCHRE],
    [9, PINK],
    [3, ROSE],
    [5, SAGE],
    [2, GREY],
    [1, FADED_BLUE],
  ),
  old: palette(
    [38, LIME],
    [19, WARM_WHITE],
    [12, CREAM],
    [8, STRAW],
    [5, OCHRE],
    [8, PINK],
    [3, ROSE],
    [3, SAGE],
    [2, FADED_BLUE],
    [2, GREY],
  ),
  avenue: palette(
    [18, LIME],
    [20, WARM_WHITE],
    [17, CREAM],
    [11, STRAW],
    [5, OCHRE],
    [11, PINK],
    [5, ROSE],
    [6, SAGE],
    [6, GREY],
    [1, FADED_BLUE],
  ),
  modern: palette(
    [34, 0xe6e3dc],
    [20, 0xddd5c5],
    [13, 0xd9cbb0],
    [9, 0xc9c6bf],
    [6, 0xd6b99f],
    [5, BRICK],
    [5, 0xb9b2a4],
    [4, 0xdcc79a],
    [2, SAGE],
  ),
  office: palette([4, 0xc4c7c8], [3, 0x9ea4a7], [3, 0xd8d6d0], [2, 0x7f8587], [1, 0xb5a488]),
  hall: palette([5, 0xd4d5d3], [4, 0xb7babb], [3, 0xe2e0da], [2, 0xc9c1b0], [1, 0x8d9498]),
  monument: palette([5, 0xe2dac6], [3, 0xd8ccb2], [2, 0xeae6dc]),
  annex: palette([5, 0xddd7ca], [3, 0xcfc8ba], [2, 0xc8b79a], [2, 0xb3b1aa]),
  praca: palette([1, 0xe0b04e]),
  torreao: palette([1, 0xe0b04e]),
  canopy: palette([4, 0xe2e2de], [1, 0xb9bcbc]),
  wall: palette([4, 0xddd6c6], [3, 0xd2c8b2], [2, 0xe2ddd0]),
};

const CLAY = palette(
  [5, 0xb0694b],
  [5, 0xa8624a],
  [4, 0xb97758],
  [3, 0x9c5b45],
  [3, 0xb58064],
  [2, 0x8f6452],
);
const DECK = palette([4, 0xa9a59c], [3, 0xb8b3a8], [2, 0x95938e], [2, 0xa98a76], [1, 0xc6c2b8]);
const SHEET = palette([4, 0xa9adad], [3, 0xc2c4c1], [2, 0x8f9596], [1, 0x9b7c69]);

function pick(swatches: Palette, roll: number, light: number): Rgb {
  const { colour } = swatches.find(({ upTo }) => roll < upTo) ?? swatches[swatches.length - 1]!;
  return [colour[0] * light, colour[1] * light, colour[2] * light];
}

export type RoofCover = "clay" | "deck" | "sheet";

export interface BuildingLook {
  readonly wall: Rgb;
  readonly roof: Rgb;
  readonly cover: RoofCover;
  readonly pitched: boolean;
  /** Shopfronts along the ground floor. */
  readonly shops: boolean;
  /** 0 for paint, else one of three azulejo patterns. */
  readonly tiles: 0 | 1 | 2 | 3;
  /** Fraction in [0, 1) that varies everything else. */
  readonly seed: number;
}

const TILED: Partial<Record<BuildingKind, number>> = {
  pombaline: 0.08,
  old: 0.13,
  avenue: 0.17,
  modern: 0.04,
};

/** Colours, ground floor and roof cover for one building, the same on every rebuild. */
export function dressBuilding(
  building: Classified,
  storeys: number,
  hash: number,
  tags: GeoArea["tags"],
): BuildingLook {
  const { kind, zone, size, house } = building;
  const light = 0.92 + 0.13 * dice(hash, 2);
  const shape = tags["roof:shape"];
  const pitched =
    shape !== undefined
      ? shape !== "flat"
      : kind === "modern"
        ? storeys < 4
          ? dice(hash, 3) < 0.72 && size < 1400
          : storeys < 7 && size < 700 && dice(hash, 3) < 0.42
        : kind === "avenue"
          ? storeys < 7
          : kind === "annex"
            ? size > 22 && dice(hash, 3) < 0.6
            : kind === "hall"
              ? size < 900
              : kind === "monument"
                ? !/^(castle|fort|citywalls|aqueduct|ruins)$/.test(tags.historic ?? "")
                : kind !== "office" && kind !== "canopy" && kind !== "wall";
  const cover: RoofCover =
    kind === "hall" || kind === "canopy" ? "sheet" : pitched && kind !== "office" ? "clay" : "deck";
  const share = tags.shop
    ? 1
    : /^(restaurant|cafe|bar|bank|pharmacy|fast_food)$/.test(tags.amenity ?? "") ||
        tags.building === "retail"
      ? 1
      : house || size < 45
        ? 0
        : kind === "pombaline"
          ? zone === "baixa"
            ? 0.74
            : 0.5
          : kind === "old"
            ? 0.12
            : kind === "avenue"
              ? 0.34
              : kind === "modern"
                ? storeys > 3
                  ? 0.26
                  : 0.06
                : 0;
  const tiled = dice(hash, 4) < (TILED[kind] ?? 0);
  return {
    wall: tiled
      ? (swatch(0xe4e2d8).map((channel) => channel * light) as unknown as Rgb)
      : pick(WALLS[kind], dice(hash, 1), light),
    roof: pick(
      cover === "clay" ? CLAY : cover === "sheet" ? SHEET : DECK,
      dice(hash, 5),
      0.9 + 0.2 * dice(hash, 6),
    ),
    cover,
    pitched,
    shops:
      dice(hash, 7) < share &&
      kind !== "hall" &&
      kind !== "annex" &&
      kind !== "canopy" &&
      kind !== "wall",
    tiles: tiled ? ((1 + Math.floor(dice(hash, 8) * 2.999)) as 1 | 2 | 3) : 0,
    seed: 0.02 + 0.96 * dice(hash, 9),
  };
}

/** Least height of a storey and the roof share a surveyed total is split into. */
const LEAST_STOREY = 2.6;
const ROOF_SHARE = 0.3;
/** A roof clears the highest ground under the building by at least this much. */
const MIN_CLEAR_HEIGHT = 2.6;
const TALLEST = 200;

/**
 * Walls and roof for a classified building. Tagged height and levels win. A
 * height that is exactly three metres a level was typed in from the levels, so
 * it is the cornice; measured heights reach the ridge.
 */
export function placeBuilding(
  tags: GeoArea["tags"],
  building: Classified,
  storeys: number,
  ground: GroundRange,
): ResolvedBuildingHeight {
  const { kind, centre } = building;
  const shape = KINDS[kind];
  const [low, high] = ground;
  const levels = parseLevelsTag(tags["building:levels"]);
  const height = parseLengthTag(tags["height"]);
  const roofTag = parseLengthTag(tags["roof:height"]);
  const lift = Math.max(0, parseLengthTag(tags["min_height"]) ?? 0);
  const measured =
    height && height > 0 && !(levels && swapped(levels, height)) ? height : undefined;
  const natural = shape.ground + (storeys - 1) * shape.storey;
  const column = COLUMNS.test(tags.building ?? "");
  let cornice: number | undefined;
  let total = 0;
  if (kind === "praca") cornice = natural;
  else if (measured === undefined)
    cornice = column ? (building.zone === "baixa" ? 6.8 : 3.4) : natural;
  else if (levels ? Math.abs(measured / levels - 3) < 0.01 : typedFromStoreys(tags, kind, measured))
    cornice = measured;
  else total = measured;
  const clear = high - low + MIN_CLEAR_HEIGHT;
  if (cornice !== undefined) cornice = Math.min(TALLEST, Math.max(cornice, clear, lift + 0.5));
  total = Math.min(TALLEST, Math.max(total, cornice ?? 0, clear, 2.4, lift + 0.5));
  const leastWall = Math.max(
    clear,
    lift + 0.5,
    total * (1 - ROOF_SHARE),
    levels ? Math.min(total - 0.6, levels * LEAST_STOREY) : 0,
  );
  const elevated = lift > 0 && lift < total;
  return {
    baseY: low + (elevated ? lift : -DEFAULT_FOUNDATION_DEPTH),
    height: total,
    topY: low + total,
    levels: storeys,
    district: classifyDistrict(centre),
    source: measured !== undefined ? "height" : levels ? "levels" : "district",
    clamped: false,
    roofHeight: roofTag ?? 0,
    groundY: low,
    elevationAboveGround: elevated ? lift : 0,
    fitRoof(rise) {
      const most = Math.max(0.4, Math.min(shape.roof || 0.4, 8));
      if (cornice !== undefined) {
        const roofHeight = Math.max(0.4, Math.min(rise, Math.max(most, Math.min(roofTag ?? 0, 8))));
        return { eaveY: low + cornice, ridgeY: low + cornice + roofHeight, roofHeight };
      }
      const roofHeight = Math.max(0.4, Math.min(rise, most, total - leastWall));
      return { eaveY: low + total - roofHeight, ridgeY: low + total, roofHeight };
    },
  };
}

/** Storeys to draw between ground and eave: the mapped count unless they would be absurd. */
export function drawnStoreys(kind: BuildingKind, storeys: number, wallHeight: number): number {
  const { ground, storey } = KINDS[kind];
  const fit = wallHeight / (ground + (storeys - 1) * storey);
  if (fit > 0.74 && fit < 1.32) return storeys;
  return Math.max(1, Math.round((wallHeight - ground) / storey) + 1);
}
