import type { BoundsXZ, Vec2 } from "../../src/contracts/coordinates";
import type {
  GeoArea,
  GeoLine,
  GeoPoint,
  GeoRoad,
  GeoSource,
  HeightGrid,
  NormalizedWorldData,
  PolygonFootprint,
} from "../../src/contracts/geo";
import {
  assembleRings,
  assignHoles,
  cleanRing,
  clipRingToBounds,
  ringArea,
  ringCentroid,
} from "./geometry";
import { elementKey } from "./osm-types";
import type { OverpassElement, OverpassPoint } from "./osm-types";
import { geographicToLocal } from "./projection";
import {
  isBuilding,
  isBuildingRelation,
  isLanduse,
  isPoiNode,
  isPoiWay,
  isRail,
  isWater,
  isBridge,
  isTunnel,
  parseLanes,
  parseLayer,
  parseOneway,
  parseSpeedKph,
  roadClass,
} from "./tag-mapping";

export interface NormalizeOptions {
  readonly bounds: BoundsXZ;
  readonly heightmap: HeightGrid;
  readonly sources: readonly GeoSource[];
  readonly contractVersion: string;
  /** Water bodies are clipped to this rectangle; defaults to the world bounds. */
  readonly clipWaterTo?: BoundsXZ;
  readonly minBuildingAreaM2?: number;
  readonly minAreaM2?: number;
}

export interface NormalizeStats {
  readonly inputElements: number;
  readonly uniqueElements: number;
  readonly roads: number;
  readonly buildings: number;
  readonly landuse: number;
  readonly water: number;
  readonly rail: number;
  readonly pois: number;
  readonly roadVertices: number;
  readonly buildingVertices: number;
  readonly areaVertices: number;
  readonly skippedOpenRings: number;
  readonly skippedTinyAreas: number;
  readonly skippedEmptyGeometry: number;
  readonly waterPolygonsClipped: number;
}

export interface NormalizeResult {
  readonly world: NormalizedWorldData;
  readonly stats: NormalizeStats;
}

const MM = 1000;

function roundMillimetres(value: number): number {
  return Math.round(value * MM) / MM;
}

function projectPoint(point: OverpassPoint): Vec2 {
  const local = geographicToLocal({ latitude: point.lat, longitude: point.lon });
  return { x: roundMillimetres(local.x), z: roundMillimetres(local.z) };
}

function projectPoints(points: readonly OverpassPoint[]): Vec2[] {
  return points.map(projectPoint);
}

function dedupeConsecutive(points: readonly Vec2[]): Vec2[] {
  const result: Vec2[] = [];
  for (const point of points) {
    const previous = result[result.length - 1];
    if (previous === undefined || previous.x !== point.x || previous.z !== point.z)
      result.push(point);
  }
  return result;
}

function footprintArea(footprint: PolygonFootprint): number {
  let area = Math.abs(ringArea(footprint.outer));
  for (const hole of footprint.holes) area -= Math.abs(ringArea(hole));
  return Math.max(0, area);
}

function wayFootprint(element: OverpassElement): PolygonFootprint | null {
  const geometry = element.geometry;
  if (geometry === undefined || geometry.length < 4) return null;
  const ring = cleanRing(projectPoints(geometry));
  if (ring.length < 3) return null;
  return { outer: ring, holes: [] };
}

function relationFootprints(
  element: OverpassElement,
  index: ReadonlyMap<string, OverpassElement>,
): PolygonFootprint[] {
  const members = element.members;
  if (members === undefined || members.length === 0) return [];
  const outerSegments: Vec2[][] = [];
  const innerSegments: Vec2[][] = [];
  const isBuildingOutline = element.tags?.type === "building";
  for (const member of members) {
    if (member.type !== "way") continue;
    const geometry = member.geometry ?? index.get(`way/${member.ref}`)?.geometry;
    if (geometry === undefined || geometry.length < 2) continue;
    const role = member.role ?? "";
    if (isBuildingOutline && role === "part") continue;
    const projected = projectPoints(geometry);
    if (role === "inner") innerSegments.push(projected);
    else outerSegments.push(projected);
  }
  if (outerSegments.length === 0) return [];
  const outers = assembleRings(outerSegments);
  const inners = assembleRings(innerSegments);
  return assignHoles(outers, inners);
}

function elementFootprints(
  element: OverpassElement,
  index: ReadonlyMap<string, OverpassElement>,
): PolygonFootprint[] {
  if (element.type === "way") {
    const footprint = wayFootprint(element);
    return footprint === null ? [] : [footprint];
  }
  if (element.type === "relation") return relationFootprints(element, index);
  return [];
}

function clipFootprint(footprint: PolygonFootprint, bounds: BoundsXZ): PolygonFootprint | null {
  const outer = clipRingToBounds(footprint.outer, bounds);
  if (outer.length < 3 || Math.abs(ringArea(outer)) < 1) return null;
  const holes: Vec2[][] = [];
  for (const hole of footprint.holes) {
    const clipped = clipRingToBounds(hole, bounds);
    if (clipped.length >= 3 && Math.abs(ringArea(clipped)) >= 1) holes.push(clipped);
  }
  return { outer, holes };
}

function featureId(element: OverpassElement, index: number, total: number): string {
  const key = elementKey(element);
  return total > 1 ? `${key}#${index}` : key;
}

function tagsOf(element: OverpassElement): Readonly<Record<string, string>> {
  return element.tags ?? {};
}

function roadNodeIds(element: OverpassElement, pointCount: number): string[] {
  const key = elementKey(element);
  const ids = element.nodes;
  if (ids !== undefined && ids.length === pointCount) return ids.map((id) => `node/${id}`);
  return Array.from({ length: pointCount }, (_, index) => `${key}/${index}`);
}

function buildRoad(element: OverpassElement): GeoRoad | null {
  const tags = tagsOf(element);
  const roadClassValue = roadClass(tags);
  if (roadClassValue === null) return null;
  const geometry = element.geometry;
  if (geometry === undefined || geometry.length < 2) return null;
  const points = dedupeConsecutive(projectPoints(geometry));
  if (points.length < 2) return null;
  return {
    id: elementKey(element),
    tags,
    nodeIds: roadNodeIds(element, points.length),
    points,
    class: roadClassValue,
    lanes: parseLanes(tags, roadClassValue),
    oneway: parseOneway(tags),
    speedKph: parseSpeedKph(tags, roadClassValue),
    layer: parseLayer(tags),
    bridge: isBridge(tags),
    tunnel: isTunnel(tags),
  };
}

function buildRail(element: OverpassElement): GeoLine | null {
  const tags = tagsOf(element);
  if (!isRail(tags)) return null;
  const geometry = element.geometry;
  if (geometry === undefined || geometry.length < 2) return null;
  const points = dedupeConsecutive(projectPoints(geometry));
  if (points.length < 2) return null;
  return { id: elementKey(element), tags, points };
}

function wayCentroid(element: OverpassElement): Vec2 | null {
  const footprint = wayFootprint(element);
  if (footprint !== null) return ringCentroid(footprint.outer);
  const geometry = element.geometry;
  if (geometry === undefined || geometry.length === 0) return null;
  return ringCentroid(projectPoints(geometry));
}

export function normalizeWorld(
  elements: readonly OverpassElement[],
  options: NormalizeOptions,
): NormalizeResult {
  const minBuildingArea = options.minBuildingAreaM2 ?? 2;
  const minArea = options.minAreaM2 ?? 1;
  const clipBounds = options.clipWaterTo ?? options.bounds;

  const unique = new Map<string, OverpassElement>();
  for (const element of elements) {
    unique.set(elementKey(element), element);
  }
  const all = [...unique.values()];
  const index = new Map<string, OverpassElement>(unique);

  const roads: GeoRoad[] = [];
  const buildings: GeoArea[] = [];
  const landuse: GeoArea[] = [];
  const water: GeoArea[] = [];
  const rail: GeoLine[] = [];
  const pois: GeoPoint[] = [];
  let skippedOpenRings = 0;
  let skippedTinyAreas = 0;
  let skippedEmptyGeometry = 0;
  let waterPolygonsClipped = 0;

  const addArea = (
    element: OverpassElement,
    target: GeoArea[],
    minimumArea: number,
    clip: boolean,
  ): void => {
    const footprints = elementFootprints(element, index);
    if (footprints.length === 0) {
      if (element.type === "way") skippedOpenRings += 1;
      else skippedEmptyGeometry += 1;
      return;
    }
    for (let index = 0; index < footprints.length; index += 1) {
      let footprint = footprints[index];
      if (footprint === undefined) continue;
      if (clip) {
        const clipped = clipFootprint(footprint, clipBounds);
        if (clipped === null) {
          skippedTinyAreas += 1;
          continue;
        }
        if (
          clipped.outer.length !== footprint.outer.length ||
          clipped.holes.length !== footprint.holes.length
        ) {
          waterPolygonsClipped += 1;
        }
        footprint = clipped;
      }
      if (footprintArea(footprint) < minimumArea) {
        skippedTinyAreas += 1;
        continue;
      }
      target.push({
        id: featureId(element, index, footprints.length),
        tags: tagsOf(element),
        footprint,
      });
    }
  };

  for (const element of all) {
    const tags = tagsOf(element);
    if (element.type === "way") {
      const highwayArea = tags["highway"] !== undefined && tags["area"] === "yes";
      if (!highwayArea) {
        const road = buildRoad(element);
        if (road !== null) roads.push(road);
      }
      const line = buildRail(element);
      if (line !== null) rail.push(line);
      if (isBuilding(tags)) addArea(element, buildings, minBuildingArea, false);
      if (highwayArea || isLanduse(tags)) addArea(element, landuse, minArea, false);
      if (isWater(tags)) addArea(element, water, minArea, true);
      if (isPoiWay(tags)) {
        const position = wayCentroid(element);
        if (position !== null) pois.push({ id: elementKey(element), tags, position });
      }
    } else if (element.type === "relation") {
      if (isBuildingRelation(tags)) addArea(element, buildings, minBuildingArea, false);
      if (isLanduse(tags)) addArea(element, landuse, minArea, false);
      if (isWater(tags)) addArea(element, water, minArea, true);
    } else if (element.type === "node") {
      if (isPoiNode(tags) && element.lat !== undefined && element.lon !== undefined) {
        pois.push({
          id: elementKey(element),
          tags,
          position: projectPoint({ lat: element.lat, lon: element.lon }),
        });
      }
    }
  }

  const byId = <T extends { readonly id: string }>(items: T[]): T[] =>
    items.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  byId(roads);
  byId(buildings);
  byId(landuse);
  byId(water);
  byId(rail);
  byId(pois);

  let roadVertices = 0;
  for (const road of roads) roadVertices += road.points.length;
  let buildingVertices = 0;
  for (const building of buildings) {
    buildingVertices += building.footprint.outer.length;
    for (const hole of building.footprint.holes) buildingVertices += hole.length;
  }
  let areaVertices = 0;
  for (const area of [...landuse, ...water]) {
    areaVertices += area.footprint.outer.length;
    for (const hole of area.footprint.holes) areaVertices += hole.length;
  }

  const world: NormalizedWorldData = {
    contractVersion: options.contractVersion,
    bounds: options.bounds,
    sources: options.sources,
    roads,
    buildings,
    landuse,
    water,
    rail,
    pois,
    heightmap: options.heightmap,
  };

  return {
    world,
    stats: {
      inputElements: elements.length,
      uniqueElements: all.length,
      roads: roads.length,
      buildings: buildings.length,
      landuse: landuse.length,
      water: water.length,
      rail: rail.length,
      pois: pois.length,
      roadVertices,
      buildingVertices,
      areaVertices,
      skippedOpenRings,
      skippedTinyAreas,
      skippedEmptyGeometry,
      waterPolygonsClipped,
    },
  };
}
