import {
  chunkIdAt,
  type ClockState,
  type GeoArea,
  type HeightGrid,
  type Vec2,
  type WeatherKind,
  type WeatherState,
  type WorldChunk,
} from "../../contracts";

/**
 * Original synthetic fixtures for the Tagus environment.
 *
 * The shapes are authored, not OSM data: a meandering north bank, a river
 * crossing four tile seams, an islet hole, a harbour basin and an inland pond.
 * They exist so water welding, shoreline depth, weather and time-of-day can be
 * tested and seen without downloading or copying generated world tiles.
 */

export type EnvironmentFixtureName = "tagus-bank" | "seam-channel";

export interface EnvironmentFixtureCamera {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

export interface EnvironmentFixture {
  readonly name: EnvironmentFixtureName;
  readonly label: string;
  readonly description: string;
  readonly chunks: readonly WorldChunk[];
  readonly waterLevel: number;
  readonly camera: EnvironmentFixtureCamera;
  readonly shoreHint: { readonly x: number; readonly z: number };
  heightAt(x: number, z: number): number;
}

export const FIXTURE_COLUMNS = 4;
export const FIXTURE_ROWS = 2;
export const FIXTURE_TILE = 250;
export const FIXTURE_WATER_LEVEL = 0.35;

/** Meandering north bank of the Tagus in fixture metres. */
export function fixtureBankZ(x: number): number {
  return 150 + 95 * Math.sin(x / 380 + 0.6) + 22 * Math.sin(x / 130 + 2.1);
}

const BASIN = { minX: 812, maxX: 946, minZ: 42, maxZ: 132 };
const POND = { minX: 118, maxX: 196, minZ: 34, maxZ: 86 };
const ISLAND = { minX: 612, maxX: 690, minZ: 312, maxZ: 356 };

function insideRect(
  x: number,
  z: number,
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
) {
  return x >= rect.minX && x <= rect.maxX && z >= rect.minZ && z <= rect.maxZ;
}

/** Authored ground: a rising city bank, a river bed, a basin and a pond. */
export function fixtureHeightAt(x: number, z: number): number {
  if (insideRect(x, z, BASIN)) return -1.6;
  if (insideRect(x, z, ISLAND)) return 2.4;
  if (insideRect(x, z, POND)) return -0.6;
  const bank = fixtureBankZ(x);
  if (z >= bank) {
    // River bed drops away from the quay.
    return Math.max(-7, -1.4 - (z - bank) * 0.022);
  }
  const rise = Math.min(22, (bank - z) * 0.16);
  const texture = 1.1 * Math.sin(x / 47 + 0.4) * Math.cos(z / 61) + 0.5 * Math.sin(x / 19 + z / 23);
  return 2.6 + rise + texture;
}

function tileBounds(column: number, row: number) {
  return {
    minX: column * FIXTURE_TILE,
    minZ: row * FIXTURE_TILE,
    maxX: (column + 1) * FIXTURE_TILE,
    maxZ: (row + 1) * FIXTURE_TILE,
  };
}

function heightmapFor(column: number, row: number, samples = 26): HeightGrid {
  const bounds = tileBounds(column, row);
  const values: number[] = [];
  for (let sampleRow = 0; sampleRow < samples; sampleRow++) {
    const z = bounds.minZ + (sampleRow * (bounds.maxZ - bounds.minZ)) / (samples - 1);
    for (let sampleColumn = 0; sampleColumn < samples; sampleColumn++) {
      const x = bounds.minX + (sampleColumn * (bounds.maxX - bounds.minX)) / (samples - 1);
      values.push(fixtureHeightAt(x, z));
    }
  }
  return { bounds, columns: samples, rows: samples, samples: values };
}

/** Sutherland–Hodgman clip so fixtures arrive clipped like the W02 streamer. */
function clipRing(ring: readonly Vec2[], bounds: ReturnType<typeof tileBounds>): Vec2[] {
  let output = ring.map((point) => ({ x: point.x, z: point.z }));
  const planes = [
    { axis: "x" as const, value: bounds.minX, keepGreater: true },
    { axis: "x" as const, value: bounds.maxX, keepGreater: false },
    { axis: "z" as const, value: bounds.minZ, keepGreater: true },
    { axis: "z" as const, value: bounds.maxZ, keepGreater: false },
  ];
  for (const plane of planes) {
    if (output.length === 0) return [];
    const clipped: Vec2[] = [];
    for (let index = 0; index < output.length; index++) {
      const current = output[index] as Vec2;
      const previous = output[(index + output.length - 1) % output.length] as Vec2;
      const currentValue = plane.axis === "x" ? current.x : current.z;
      const previousValue = plane.axis === "x" ? previous.x : previous.z;
      const currentInside = plane.keepGreater
        ? currentValue >= plane.value
        : currentValue <= plane.value;
      const previousInside = plane.keepGreater
        ? previousValue >= plane.value
        : previousValue <= plane.value;
      if (currentInside !== previousInside) {
        const t = (plane.value - previousValue) / (currentValue - previousValue);
        clipped.push({
          x: previous.x + (current.x - previous.x) * t,
          z: previous.z + (current.z - previous.z) * t,
        });
      }
      if (currentInside) clipped.push({ ...current });
    }
    output = clipped;
  }
  return output;
}

function clipArea(area: GeoArea, bounds: ReturnType<typeof tileBounds>): GeoArea | null {
  const outer = clipRing(area.footprint.outer, bounds);
  if (outer.length < 3) return null;
  const holes = area.footprint.holes
    .map((hole) => clipRing(hole, bounds))
    .filter((ring) => ring.length >= 3);
  return { id: area.id, tags: area.tags, footprint: { outer, holes } };
}

function rectangleArea(
  id: string,
  tags: Record<string, string>,
  rect: { minX: number; maxX: number; minZ: number; maxZ: number },
): GeoArea {
  return {
    id,
    tags,
    footprint: {
      outer: [
        { x: rect.minX, z: rect.minZ },
        { x: rect.maxX, z: rect.minZ },
        { x: rect.maxX, z: rect.maxZ },
        { x: rect.minX, z: rect.maxZ },
      ],
      holes: [],
    },
  };
}

/** The river: a bank polyline closed far to the south, with an islet hole. */
function tagusRiver(): GeoArea {
  const outer: Vec2[] = [];
  for (let x = -140; x <= 1140; x += 20) outer.push({ x, z: fixtureBankZ(x) });
  outer.push({ x: 1140, z: 1500 }, { x: -140, z: 1500 });
  return {
    id: "fixture:tagus",
    tags: { natural: "water", water: "river", maritime: "yes" },
    footprint: {
      outer,
      holes: [
        [
          { x: ISLAND.minX, z: ISLAND.minZ },
          { x: ISLAND.maxX, z: ISLAND.minZ },
          { x: ISLAND.maxX, z: ISLAND.maxZ },
          { x: ISLAND.minX, z: ISLAND.maxZ },
        ],
      ],
    },
  };
}

function fixtureWater(): GeoArea[] {
  return [
    tagusRiver(),
    rectangleArea("fixture:doca", { natural: "water", water: "harbour" }, BASIN),
    rectangleArea("fixture:pond", { natural: "water" }, POND),
  ];
}

function makeChunk(column: number, row: number, features: readonly GeoArea[]): WorldChunk {
  const bounds = tileBounds(column, row);
  const water: GeoArea[] = [];
  for (const feature of features) {
    const clipped = clipArea(feature, bounds);
    if (clipped) water.push(clipped);
  }
  return {
    id: chunkIdAt({ x: bounds.minX + 1, z: bounds.minZ + 1 }),
    bounds,
    lod: 0,
    terrain: { mesh: null, heightmap: heightmapFor(column, row) },
    roads: [],
    buildings: [],
    props: [],
    landuse: [],
    water,
    navData: { nodes: [], links: [] },
  };
}

function buildChunks(name: EnvironmentFixtureName): WorldChunk[] {
  const chunks: WorldChunk[] = [];
  for (let row = 0; row < FIXTURE_ROWS; row++) {
    for (let column = 0; column < FIXTURE_COLUMNS; column++) {
      const water = name === "seam-channel" ? [tagusRiver()] : fixtureWater();
      chunks.push(makeChunk(column, row, water));
    }
  }
  return chunks;
}

function descriptionFor(name: EnvironmentFixtureName): string {
  if (name === "seam-channel") {
    return "Open river over 8 tiles: no land, no shorelines, for pure seam welding and wave shading.";
  }
  return "Four-by-two 250 m tiles: meandering bank, islet hole, harbour basin and inland pond.";
}

export function loadEnvironmentFixture(
  name: EnvironmentFixtureName = "tagus-bank",
): EnvironmentFixture {
  return {
    name,
    label: name === "seam-channel" ? "Open channel fixture" : "Tagus bank fixture",
    description: descriptionFor(name),
    chunks: buildChunks(name),
    waterLevel: FIXTURE_WATER_LEVEL,
    camera: {
      position: { x: 330, y: 12, z: 372 },
      target: { x: 540, y: 6, z: 150 },
    },
    shoreHint: { x: 500, z: fixtureBankZ(500) },
    heightAt: fixtureHeightAt,
  };
}

/** Weather channels used by the fixture clock; mirrors the environment presets. */
export function fixtureWeather(kind: WeatherKind): WeatherState {
  switch (kind) {
    case "cloudy":
      return { kind, cloudCover: 0.72, precipitation: 0, fog: 0.14 };
    case "rain":
      return { kind, cloudCover: 0.93, precipitation: 0.78, fog: 0.3 };
    case "fog":
      return { kind, cloudCover: 0.6, precipitation: 0.04, fog: 0.88 };
    case "clear":
    default:
      return { kind: "clear", cloudCover: 0.06, precipitation: 0, fog: 0.02 };
  }
}

export interface FixtureClockOptions {
  readonly day?: number;
  readonly elapsedSeconds?: number;
  readonly weatherKind?: WeatherKind;
  readonly cloudCover?: number;
  readonly precipitation?: number;
  readonly fog?: number;
}

/** Build the `ClockState` an injected `GameClock` would publish. */
export function fixtureClock(hour: number, options: FixtureClockOptions = {}): ClockState {
  const base = fixtureWeather(options.weatherKind ?? "clear");
  return {
    day: options.day ?? 0,
    timeOfDay: ((hour % 24) + 24) % 24,
    weather: {
      kind: base.kind,
      cloudCover: options.cloudCover ?? base.cloudCover,
      precipitation: options.precipitation ?? base.precipitation,
      fog: options.fog ?? base.fog,
    },
    elapsedSeconds: options.elapsedSeconds ?? hour * 3600,
  };
}
