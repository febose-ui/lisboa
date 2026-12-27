import type { RoadClass, RoadEdge, VehicleType, WeatherState } from "../../contracts";

export const TRAFFIC_HALF_WIDTH_M: Readonly<Record<VehicleType, number>> = {
  hatchback: 0.84,
  taxi: 0.86,
  van: 1,
  motorbike: 0.32,
  tuktuk: 0.68,
  bus: 1.25,
  police: 0.88,
};

const KPH_TO_MPS = 1 / 3.6;

/**
 * Posted-class ceilings used when an edge carries no usable speed limit. Pedestrian
 * and path surfaces are not drivable and return zero.
 */
export const ROAD_CLASS_SPEED_KPH: Readonly<Record<RoadClass, number>> = {
  motorway: 110,
  trunk: 90,
  primary: 70,
  secondary: 50,
  tertiary: 40,
  residential: 30,
  unclassified: 25,
  service: 15,
  living_street: 15,
  pedestrian: 0,
  path: 0,
};

export function isDrivableRoad(roadClass: RoadClass): boolean {
  return ROAD_CLASS_SPEED_KPH[roadClass] > 0;
}

export interface TrafficVehicleProfile {
  readonly speedFactor: number;
  readonly accelMps2: number;
  readonly brakeMps2: number;
  readonly lengthM: number;
}

/** Original vehicle mix, tuned for Lisbon-scale streets rather than the asset model. */
export const TRAFFIC_VEHICLE_PROFILES: Readonly<Record<VehicleType, TrafficVehicleProfile>> = {
  hatchback: { speedFactor: 1, accelMps2: 5, brakeMps2: 7.2, lengthM: 4.3 },
  taxi: { speedFactor: 0.96, accelMps2: 4.7, brakeMps2: 7, lengthM: 4.6 },
  van: { speedFactor: 0.85, accelMps2: 3.6, brakeMps2: 6.4, lengthM: 5.4 },
  motorbike: { speedFactor: 1.12, accelMps2: 7, brakeMps2: 7.6, lengthM: 2.1 },
  tuktuk: { speedFactor: 0.62, accelMps2: 3.2, brakeMps2: 6, lengthM: 2.8 },
  bus: { speedFactor: 0.7, accelMps2: 2.2, brakeMps2: 5.2, lengthM: 12 },
  police: { speedFactor: 1.08, accelMps2: 6, brakeMps2: 7.6, lengthM: 4.7 },
};

/** Round-robin mix used for automatic spawns. Motorways get more cars, buses stay rare. */
export const TRAFFIC_TYPE_MIX: readonly VehicleType[] = [
  "hatchback",
  "hatchback",
  "taxi",
  "hatchback",
  "van",
  "taxi",
  "hatchback",
  "motorbike",
  "police",
  "bus",
  "hatchback",
  "van",
];

export function vehicleProfile(type: VehicleType): TrafficVehicleProfile {
  return TRAFFIC_VEHICLE_PROFILES[type];
}

/** Rain and fog reduce free-flow speed deterministically from the shared weather state. */
export function weatherSpeedFactor(weather: WeatherState): number {
  const rain = Math.min(1, Math.max(0, weather.precipitation));
  const fog = Math.min(1, Math.max(0, weather.fog));
  return Math.max(0.6, 1 - 0.18 * rain - 0.06 * fog);
}

/**
 * Free-flow target speed for an edge. The serialized limit wins when present, then the
 * class ceiling caps it and the vehicle profile scales it.
 */
export function cruiseSpeedMps(edge: RoadEdge, type: VehicleType, weatherFactor = 1): number {
  const classKph = ROAD_CLASS_SPEED_KPH[edge.class];
  if (classKph <= 0) return 0;
  const limitKph = edge.speedKph > 0 ? edge.speedKph : classKph;
  const profile = TRAFFIC_VEHICLE_PROFILES[type];
  return Math.min(limitKph, classKph) * KPH_TO_MPS * profile.speedFactor * weatherFactor;
}

/**
 * Speed that still allows a comfortable stop for a stationary obstacle `gap` metres
 * ahead. Returned as a hard ceiling for the follower.
 */
export function followingSpeedMps(gapM: number, decelMps2: number): number {
  if (!Number.isFinite(gapM) || gapM <= 0) return 0;
  return Math.sqrt(2 * decelMps2 * gapM);
}

/** Speed ceiling so the car can stop within `distanceM`. */
export function stopSpeedMps(distanceM: number, decelMps2: number): number {
  if (!Number.isFinite(distanceM) || distanceM <= 0) return 0;
  return Math.sqrt(2 * decelMps2 * distanceM);
}

export function wrapAngle(angle: number): number {
  const turn = Math.PI * 2;
  return ((((angle + Math.PI) % turn) + turn) % turn) - Math.PI;
}

const DENSITY_ANCHORS: readonly (readonly [number, number])[] = [
  [0, 0.18],
  [5, 0.12],
  [6.5, 0.35],
  [7.5, 0.9],
  [9.5, 0.72],
  [12, 0.6],
  [14, 0.62],
  [16.5, 0.84],
  [18, 1],
  [19.5, 0.86],
  [21, 0.55],
  [23, 0.3],
  [24, 0.18],
];

/**
 * Lisbon-style demand curve for a local civil hour in [0, 24]. Two commuter peaks,
 * a quiet mid-afternoon dip and a low overnight floor. Linear between anchors so
 * the curve is continuous and testable.
 */
export function densityForTimeOfDay(hour: number): number {
  if (!Number.isFinite(hour)) return 0;
  const h = Math.min(24, Math.max(0, hour));
  for (let index = 0; index < DENSITY_ANCHORS.length - 1; index += 1) {
    const start = DENSITY_ANCHORS[index];
    const end = DENSITY_ANCHORS[index + 1];
    if (!start || !end) continue;
    if (h < start[0] || h > end[0]) continue;
    if (h === end[0]) return end[1];
    const span = end[0] - start[0];
    if (span <= 0) return end[1];
    const t = (h - start[0]) / span;
    return start[1] + (end[1] - start[1]) * t;
  }
  return DENSITY_ANCHORS[DENSITY_ANCHORS.length - 1]?.[1] ?? 0;
}

/** Target number of active vehicles for the current demand. */
export function targetVehicleCount(hour: number, maxVehicles: number, multiplier = 1): number {
  const density = densityForTimeOfDay(hour) * Math.min(2, Math.max(0, multiplier));
  return Math.round(Math.min(1, Math.max(0, density)) * Math.max(0, maxVehicles));
}
