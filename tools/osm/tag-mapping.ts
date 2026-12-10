import type { RoadClass, TravelDirection } from "../../src/contracts/roads";

/** OSM tag interpretation for the normalized LISBOA world. */

const ROAD_CLASS_BY_HIGHWAY: Readonly<Record<string, RoadClass>> = {
  motorway: "motorway",
  motorway_link: "motorway",
  trunk: "trunk",
  trunk_link: "trunk",
  primary: "primary",
  primary_link: "primary",
  secondary: "secondary",
  secondary_link: "secondary",
  tertiary: "tertiary",
  tertiary_link: "tertiary",
  residential: "residential",
  unclassified: "unclassified",
  service: "service",
  living_street: "living_street",
  pedestrian: "pedestrian",
  path: "path",
  footway: "path",
  cycleway: "path",
  track: "path",
  steps: "path",
  bridleway: "path",
  corridor: "path",
};

const DEFAULT_LANES: Readonly<Record<RoadClass, number>> = {
  motorway: 3,
  trunk: 3,
  primary: 2,
  secondary: 2,
  tertiary: 2,
  residential: 2,
  unclassified: 2,
  service: 1,
  living_street: 2,
  pedestrian: 0,
  path: 0,
};

const DEFAULT_SPEED: Readonly<Record<RoadClass, number>> = {
  motorway: 120,
  trunk: 90,
  primary: 70,
  secondary: 60,
  tertiary: 50,
  residential: 30,
  unclassified: 40,
  service: 20,
  living_street: 20,
  pedestrian: 10,
  path: 5,
};

const RAIL_VALUES = new Set([
  "rail",
  "tram",
  "light_rail",
  "subway",
  "narrow_gauge",
  "funicular",
  "monorail",
]);

const TERRAIN_NATURAL = new Set([
  "wood",
  "scrub",
  "grass",
  "heath",
  "bare_rock",
  "beach",
  "sand",
  "wetland",
  "grassland",
  "shingle",
  "mud",
]);

const POLYGON_LEISURE = new Set([
  "park",
  "garden",
  "pitch",
  "playground",
  "golf_course",
  "nature_reserve",
  "stadium",
  "sports_centre",
  "track",
]);

const WATER_LANDUSE = new Set(["reservoir", "basin"]);

export function roadClass(tags: Readonly<Record<string, string>>): RoadClass | null {
  const highway = tags.highway;
  if (highway === undefined) return null;
  return ROAD_CLASS_BY_HIGHWAY[highway] ?? null;
}

export function parseLanes(
  tags: Readonly<Record<string, string>>,
  roadClassValue: RoadClass,
): number {
  const raw = tags.lanes;
  if (raw !== undefined) {
    const match = /(\d+)/u.exec(raw);
    if (match?.[1] !== undefined) {
      const value = Number.parseInt(match[1], 10);
      if (Number.isFinite(value) && value >= 0 && value <= 12) return value;
    }
  }
  return DEFAULT_LANES[roadClassValue];
}

export function parseOneway(
  tags: Readonly<Record<string, string>>,
  roadClassValue: RoadClass,
): TravelDirection {
  const raw = tags.oneway?.toLowerCase();
  if (raw === "yes" || raw === "true" || raw === "1") return "forward";
  if (raw === "-1" || raw === "reverse") return "reverse";
  if (raw === "no" || raw === "false" || raw === "0") return "both";
  if (tags.junction === "roundabout" || tags.junction === "circular") return "forward";
  if (roadClassValue === "motorway" || roadClassValue === "trunk") return "forward";
  return "both";
}

export function parseSpeedKph(
  tags: Readonly<Record<string, string>>,
  roadClassValue: RoadClass,
): number {
  const raw = tags.maxspeed?.trim();
  if (raw !== undefined && raw !== "") {
    const lower = raw.toLowerCase();
    if (lower === "none") return 130;
    if (lower === "walk") return 5;
    const match = /(\d+(?:\.\d+)?)/u.exec(lower);
    if (match?.[1] !== undefined) {
      const value = Number.parseFloat(match[1]);
      if (Number.isFinite(value) && value > 0) {
        return lower.includes("mph") ? Math.round(value * 1.609344) : Math.round(value);
      }
    }
  }
  return DEFAULT_SPEED[roadClassValue];
}

export function parseLayer(tags: Readonly<Record<string, string>>): number {
  const raw = Number.parseInt(tags.layer ?? "", 10);
  return Number.isFinite(raw) ? raw : 0;
}

export function isBridge(tags: Readonly<Record<string, string>>): boolean {
  return tags.bridge !== undefined && tags.bridge !== "no";
}

export function isTunnel(tags: Readonly<Record<string, string>>): boolean {
  return tags.tunnel !== undefined && tags.tunnel !== "no";
}

export function isBuilding(tags: Readonly<Record<string, string>> | undefined): boolean {
  return tags?.building !== undefined && tags.building !== "no";
}

export function isWater(tags: Readonly<Record<string, string>>): boolean {
  if (tags.natural === "water") return true;
  if (tags.waterway === "riverbank" || tags.waterway === "dock") return true;
  if (tags.landuse !== undefined && WATER_LANDUSE.has(tags.landuse)) return true;
  return false;
}

export function isLanduse(tags: Readonly<Record<string, string>>): boolean {
  if (isWater(tags)) return false;
  if (tags.landuse !== undefined && tags.landuse.trim() !== "") return true;
  if (tags.natural !== undefined && TERRAIN_NATURAL.has(tags.natural)) return true;
  if (tags.leisure !== undefined && POLYGON_LEISURE.has(tags.leisure)) return true;
  return false;
}

export function isRail(tags: Readonly<Record<string, string>>): boolean {
  return tags.railway !== undefined && RAIL_VALUES.has(tags.railway);
}

const POI_NODE_KEYS = [
  "amenity",
  "tourism",
  "historic",
  "leisure",
  "shop",
  "office",
  "craft",
] as const;

export function isPoiNode(tags: Readonly<Record<string, string>>): boolean {
  for (const key of POI_NODE_KEYS) {
    if (tags[key] !== undefined && tags[key].trim() !== "") return true;
  }
  if (
    (tags.railway === "station" || tags.railway === "halt" || tags.railway === "tram_stop") &&
    tags.railway !== undefined
  ) {
    return true;
  }
  return tags.public_transport === "station";
}

const POI_WAY_KEYS = ["amenity", "tourism", "historic", "shop"] as const;

export function isPoiWay(tags: Readonly<Record<string, string>>): boolean {
  for (const key of POI_WAY_KEYS) {
    if (tags[key] !== undefined && tags[key].trim() !== "") return true;
  }
  return tags.railway === "station";
}

export function isBuildingRelation(tags: Readonly<Record<string, string>> | undefined): boolean {
  if (tags === undefined) return false;
  if (tags.type !== "multipolygon" && tags.type !== "building") return false;
  return isBuilding(tags);
}
