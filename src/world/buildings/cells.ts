import { KIND_LIST, type KindShape } from "./looks";

/**
 * One facade cell is a window bay by a storey. `tools/blender/facades.py` models
 * each one, exports it as a part and bakes it into a layer of the facade atlas,
 * in this order. The wall shader and the parts placed near the player choose
 * cells by the same rule, `cellAt` here and `facadeCell` in GLSL.
 */
export const CELLS = [
  "pom_sash",
  "pom_balcony",
  "pom_door",
  "pom_shop",
  "pom_street",
  "old_sash",
  "old_balcony",
  "old_door",
  "old_street",
  "old_shop",
  "ave_sash",
  "ave_balcony",
  "ave_door",
  "ave_street",
  "modern_sash",
  "modern_balcony",
  "modern_door",
  "modern_shop",
  "office_upper",
  "office_lobby",
  "hall_panel",
  "hall_door",
  "hall_entrance",
  "monument_window",
  "monument_door",
  "annex_window",
  "annex_door",
  "praca_arch",
  "azulejo_blue",
  "azulejo_green",
  "azulejo_ochre",
  "clay",
] as const;
export type CellName = (typeof CELLS)[number];

/** Modelled width and height of each cell in metres, from `facades.py`. */
const NATIVE: Readonly<Record<CellName, readonly [width: number, height: number]>> = {
  pom_sash: [2.9, 3.15],
  pom_balcony: [2.9, 3.15],
  pom_door: [2.9, 4.1],
  pom_shop: [2.9, 4.1],
  pom_street: [2.9, 4.1],
  old_sash: [2.7, 2.75],
  old_balcony: [2.7, 2.75],
  old_door: [2.7, 3.2],
  old_street: [2.7, 3.2],
  old_shop: [2.7, 3.2],
  ave_sash: [2.75, 3.45],
  ave_balcony: [2.75, 3.45],
  ave_door: [2.75, 4.2],
  ave_street: [2.75, 4.2],
  modern_sash: [3.5, 2.9],
  modern_balcony: [3.5, 2.9],
  modern_door: [3.5, 3.3],
  modern_shop: [3.5, 3.3],
  office_upper: [1.6, 3.6],
  office_lobby: [1.6, 4.4],
  hall_panel: [6, 4.2],
  hall_door: [6, 6],
  hall_entrance: [6, 6],
  monument_window: [5.4, 5],
  monument_door: [5.4, 6],
  annex_window: [3.2, 2.7],
  annex_door: [3.2, 2.9],
  praca_arch: [4.6, 7.1],
  azulejo_blue: [0.56, 0.56],
  azulejo_green: [0.56, 0.56],
  azulejo_ochre: [0.56, 0.56],
  clay: [2, 2],
};

const layer = (name: CellName) => CELLS.indexOf(name);

/** Cells that fill their bay, so they stretch to its width. */
const WIDE: ReadonlySet<CellName> = new Set<CellName>([
  "pom_shop",
  "modern_shop",
  "office_upper",
  "office_lobby",
  "hall_panel",
  "hall_door",
  "hall_entrance",
]);

/** Which bays of the upper storeys get the kind's second, grander opening. */
const NOBLE = { never: 0, firstFloor: 1, columns: 2, scattered: 3, always: 4 } as const;

type Row = readonly [
  door: CellName,
  street: CellName,
  shop: CellName,
  noble: CellName,
  upper: CellName,
  rule: number,
  /** A door in every this many bays. */
  doors: number,
];

/** In `KindShape.code` order. */
const ROWS: readonly Row[] = [
  ["pom_door", "pom_street", "pom_shop", "pom_balcony", "pom_sash", NOBLE.firstFloor, 5],
  ["old_door", "old_street", "old_shop", "old_balcony", "old_sash", NOBLE.scattered, 4],
  ["ave_door", "ave_street", "pom_shop", "ave_balcony", "ave_sash", NOBLE.firstFloor, 5],
  ["modern_door", "modern_sash", "modern_shop", "modern_balcony", "modern_sash", NOBLE.columns, 6],
  ["office_lobby", "office_lobby", "office_lobby", "office_upper", "office_upper", NOBLE.never, 9],
  ["hall_door", "hall_panel", "hall_entrance", "hall_panel", "hall_panel", NOBLE.never, 5],
  [
    "monument_door",
    "monument_window",
    "monument_window",
    "monument_window",
    "monument_window",
    NOBLE.never,
    7,
  ],
  ["annex_door", "annex_window", "annex_window", "annex_window", "annex_window", NOBLE.never, 3],
  ["praca_arch", "praca_arch", "praca_arch", "pom_balcony", "pom_sash", NOBLE.always, 5],
  // The towers are a model of their own and canopies have no walls.
  ["praca_arch", "praca_arch", "praca_arch", "pom_balcony", "pom_sash", NOBLE.never, 5],
  ["hall_panel", "hall_panel", "hall_panel", "hall_panel", "hall_panel", NOBLE.never, 9],
  // Freestanding walls are always blind.
  ["hall_panel", "hall_panel", "hall_panel", "hall_panel", "hall_panel", NOBLE.never, 9],
];

export const FLAG_SHOPS = 1;
/** Azulejo pattern 1 to 3 in two bits. */
export const FLAG_TILES = 2;
export const FLAG_BLIND = 8;
export const FLAG_DECK = 16;
export const FLAG_SHEET = 32;
/** A wall round a courtyard: no shops. */
export const FLAG_COURT = 64;

/** Least headroom a street-level bay needs before its floor counts as buried. */
const HEADROOM = 2.35;
const MIN_CELL_SCALE = 0.6;
const MAX_CELL_SCALE = 1.12;
/** Panels and curtain walls must reach the next floor whatever its height. */
const MAX_WIDE_SCALE = 1.8;

/** Facade numbers shared by every bay of one wall. */
export interface WallLayout {
  readonly shape: KindShape;
  readonly bays: number;
  readonly span: number;
  /** Heights as built: the storeys share out the wall between ground and eave. */
  readonly ground: number;
  readonly storey: number;
  readonly storeys: number;
  readonly need: number;
}

export function layoutWall(
  code: number,
  storeys: number,
  width: number,
  height: number,
): WallLayout {
  const shape = KIND_LIST[code]!;
  const fit = height / (shape.ground + (storeys - 1) * shape.storey);
  const bays = Math.max(1, Math.floor(width / shape.bay + 0.5));
  return {
    shape,
    bays,
    span: width / bays,
    ground: shape.ground * fit,
    storey: shape.storey * fit,
    storeys,
    need: Math.min(HEADROOM, height * 0.8),
  };
}

export interface FacadeCell {
  readonly name: CellName;
  /** Floor of the cell above the wall's ground line. */
  readonly y: number;
  /** Scale from the modelled cell to the wall. */
  readonly scaleX: number;
  readonly scaleY: number;
}

/** Storey that meets the pavement in a bay whose ground is `pavement` above the wall's base. */
export function streetStorey(wall: WallLayout, pavement: number): number {
  return Math.max(0, Math.ceil((pavement + wall.need - wall.ground) / wall.storey));
}

/** Whether a bay holds the way in to the floors above. */
export function isDoorBay(code: number, bays: number, bay: number, seed: number): boolean {
  return (bay + seed) % Math.min(bays, ROWS[code]![6]) === 0;
}

/** The cell of one bay and storey, or undefined where the wall is plain. */
export function cellAt(
  wall: WallLayout,
  bay: number,
  storey: number,
  pavement: number,
  seed: number,
  flags: number,
): FacadeCell | undefined {
  const { shape, bays, span } = wall;
  const street = streetStorey(wall, pavement);
  if (flags & FLAG_BLIND || storey < street || storey >= wall.storeys || span < shape.bay * 0.7)
    return undefined;
  const [door, window, shop, noble, upper, rule] = ROWS[shape.code]!;
  let name: CellName;
  let y: number;
  let room: number;
  if (storey === street) {
    name = isDoorBay(shape.code, bays, bay, seed)
      ? door
      : (flags & (FLAG_SHOPS | FLAG_COURT)) === FLAG_SHOPS
        ? shop
        : window;
    y = Math.max(0, pavement);
    room = wall.ground + street * wall.storey - y;
  } else {
    const grand =
      rule === NOBLE.always || rule === NOBLE.firstFloor
        ? storey === street + 1 && (rule === NOBLE.always || seed % 4 > 0)
        : rule === NOBLE.columns
          ? (bay + seed) % 3 === 0
          : rule === NOBLE.scattered && (bay * 2 + storey + seed) % 5 === 0;
    name = grand ? noble : upper;
    y = wall.ground + (storey - 1) * wall.storey;
    room = wall.storey;
  }
  const [width, height] = NATIVE[name];
  const wide = WIDE.has(name);
  const most = wide ? MAX_WIDE_SCALE : MAX_CELL_SCALE;
  return {
    name,
    y,
    scaleX: wide ? span / width : 1,
    scaleY: Math.min(most, Math.max(MIN_CELL_SCALE, room / height)),
  };
}

const float = (value: number) => (Number.isInteger(value) ? `${value}.` : String(value));
const vec4s = (rows: readonly (readonly number[])[]) =>
  `vec4[${rows.length}](${rows.map((row) => `vec4(${row.map(float).join(",")})`).join(",")})`;

/** `cellAt` for the wall shader, written from the same tables. */
export const FACADE_CELL_GLSL = /* glsl */ `
  const vec4 kindShape[${KIND_LIST.length}] = ${vec4s(
    KIND_LIST.map(({ bay, ground, storey, trim }) => [bay, ground, storey, trim]),
  )};
  const vec4 kindStreet[${ROWS.length}] = ${vec4s(
    ROWS.map(([door, window, shop, , , , doors]) => [
      layer(door),
      layer(window),
      layer(shop),
      doors,
    ]),
  )};
  const vec4 kindUpper[${ROWS.length}] = ${vec4s(
    ROWS.map(([, , , noble, upper, rule]) => [layer(noble), layer(upper), rule, 0]),
  )};
  /** Modelled width and height, and whether the cell fills its bay. */
  const vec4 cellShape[${CELLS.length}] = ${vec4s(
    CELLS.map((name) => [...NATIVE[name], WIDE.has(name) ? 1 : 0, 0]),
  )};

  struct FacadeCell {
    /** Atlas layer, or -1 for plain wall. */
    float layer;
    vec2 uv;
    /** Metres from the wall to one unit of uv. */
    vec2 size;
    float bay, storey, street, centre;
    /** Height of the first upper floor, and the pavement here. */
    float ground, rise, pavement;
  };

  FacadeCell facadeCell(int kind, float storeys, float seed, float flags, vec2 wall, vec2 size, vec2 slope) {
    FacadeCell cell;
    vec4 shape = kindShape[kind];
    float fit = size.y / (shape.y + (storeys - 1.) * shape.z);
    float bays = max(1., floor(size.x / shape.x + .5));
    float span = size.x / bays;
    cell.ground = shape.y * fit;
    cell.rise = shape.z * fit;
    cell.bay = clamp(floor(wall.x / span), 0., bays - 1.);
    cell.centre = (cell.bay + .5) * span;
    cell.pavement = slope.x + slope.y * wall.x;
    float pavement = slope.x + slope.y * cell.centre;
    float need = min(${float(HEADROOM)}, size.y * .8);
    cell.street = max(0., ceil((pavement + need - cell.ground) / cell.rise));
    cell.storey = wall.y < cell.ground ? 0. : 1. + floor((wall.y - cell.ground) / cell.rise);
    cell.storey = min(cell.storey, storeys - 1.);
    cell.layer = -1.;
    cell.uv = vec2(.5);
    cell.size = vec2(1.);
    bool blind = mod(floor(flags / ${float(FLAG_BLIND)}), 2.) > .5;
    if (blind || cell.storey < cell.street || span < shape.x * .7) return cell;
    float base, room;
    if (cell.storey == cell.street) {
      vec4 row = kindStreet[kind];
      bool shops = mod(flags, 2.) > .5 && mod(floor(flags / ${float(FLAG_COURT)}), 2.) < .5;
      cell.layer = mod(cell.bay + seed, min(bays, row.w)) < .5 ? row.x : shops ? row.z : row.y;
      base = max(0., pavement);
      room = cell.ground + cell.street * cell.rise - base;
    } else {
      vec4 row = kindUpper[kind];
      bool first = cell.storey == cell.street + 1.;
      bool grand = row.z == 4. ? first
        : row.z == 1. ? first && mod(seed, 4.) > .5
        : row.z == 2. ? mod(cell.bay + seed, 3.) < .5
        : row.z == 3. && mod(cell.bay * 2. + cell.storey + seed, 5.) < .5;
      cell.layer = grand ? row.x : row.y;
      base = cell.ground + (cell.storey - 1.) * cell.rise;
      room = cell.rise;
    }
    vec4 model = cellShape[int(cell.layer)];
    bool wide = model.z > .5;
    cell.size.x = wide ? span : model.x;
    cell.size.y = model.y * clamp(room / model.y, ${float(MIN_CELL_SCALE)},
      wide ? ${float(MAX_WIDE_SCALE)} : ${float(MAX_CELL_SCALE)});
    cell.uv = vec2((wall.x - cell.centre) / cell.size.x + .5, (wall.y - base) / cell.size.y);
    if (abs(cell.uv.x - .5) > .5 || cell.uv.y < 0. || cell.uv.y > 1.) cell.layer = -1.;
    return cell;
  }
`;

/** Joinery colours for doors, window frames and shopfronts, in sRGB. */
export const JOINERY = [
  0x2c4a3c, 0x6b2f28, 0x5a3d2a, 0xe4e0d4, 0x35506a, 0x7b5a3a, 0x3a3f42, 0xd8d3c4,
] as const;
export const joineryOf = (seed: number) => Math.floor(seed / 8) % JOINERY.length;
