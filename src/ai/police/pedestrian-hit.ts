import type { Vec3 } from "../../contracts";

/**
 * Detects a moving car striking someone on foot. This is a stylized game
 * rule: no real injury model, only the car's footprint against nearby people.
 */
export interface PedestrianHitBox {
  readonly position: Vec3;
  readonly heading: number;
  readonly halfExtents: { readonly x: number; readonly z: number };
}

export interface PedestrianHitOptions {
  /** A person's body radius, added to the car footprint. */
  readonly personRadiusM?: number;
  /** Below this speed, rolling into someone is not a hit. */
  readonly minSpeedMps?: number;
  /** Seconds before a person at the same spot can be reported again. */
  readonly cooldownSeconds?: number;
  /** Someone on another deck or level is not hit by this car. */
  readonly maxHeightM?: number;
  /** Grid cell used to remember recent hits without person ids. */
  readonly cellM?: number;
}

export const PEDESTRIAN_HIT = {
  radiusM: 0.45,
  minSpeedMps: 1.5,
  cooldownSeconds: 2.5,
  maxHeightM: 2.4,
  cellM: 1,
} as const;

export type PedestrianPoint = Vec3 | { readonly position: Vec3 };

export interface PedestrianHitDetector {
  /** People struck by this car on this step, in the order found. */
  scan(
    box: PedestrianHitBox,
    speedMps: number,
    people: Iterable<PedestrianPoint>,
    nowSeconds: number,
  ): Vec3[];
  reset(): void;
}

function finite(value: number, fallback: number) {
  return Number.isFinite(value) ? value : fallback;
}

/** True when a point lies inside the car's oriented footprint plus a margin. */
export function carStrikesPoint(
  box: PedestrianHitBox,
  point: Vec3,
  marginM: number,
  maxHeightM: number,
): boolean {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(point.z) ||
    Math.abs(point.y - box.position.y) > maxHeightM
  )
    return false;
  const dx = point.x - box.position.x;
  const dz = point.z - box.position.z;
  const sin = Math.sin(box.heading);
  const cos = Math.cos(box.heading);
  const side = Math.abs(dx * cos - dz * sin);
  const along = Math.abs(dx * sin + dz * cos);
  return side <= box.halfExtents.x + marginM && along <= box.halfExtents.z + marginM;
}

export function createPedestrianHitDetector(
  options: PedestrianHitOptions = {},
): PedestrianHitDetector {
  const radius = Math.max(0, finite(options.personRadiusM ?? PEDESTRIAN_HIT.radiusM, 0.45));
  const minSpeed = Math.max(0, finite(options.minSpeedMps ?? PEDESTRIAN_HIT.minSpeedMps, 1.5));
  const cooldown = Math.max(
    0,
    finite(options.cooldownSeconds ?? PEDESTRIAN_HIT.cooldownSeconds, 2.5),
  );
  const maxHeight = Math.max(0, finite(options.maxHeightM ?? PEDESTRIAN_HIT.maxHeightM, 2.4));
  const cell = Math.max(0.25, finite(options.cellM ?? PEDESTRIAN_HIT.cellM, 1));
  const recentlyHit = new Map<string, number>();

  const keyFor = (point: Vec3) => `${Math.round(point.x / cell)},${Math.round(point.z / cell)}`;

  return {
    scan(box, speedMps, people, nowSeconds) {
      if (!Number.isFinite(speedMps) || Math.abs(speedMps) < minSpeed) return [];
      const now = Number.isFinite(nowSeconds) ? nowSeconds : 0;
      for (const [key, at] of recentlyHit)
        if (now >= at && now - at >= cooldown) recentlyHit.delete(key);
      if (recentlyHit.size > 256) recentlyHit.clear();
      const hits: Vec3[] = [];
      for (const person of people) {
        const point = "x" in person ? person : person.position;
        if (!carStrikesPoint(box, point, radius, maxHeight)) continue;
        const key = keyFor(point);
        const at = recentlyHit.get(key);
        if (at !== undefined && now >= at && now - at < cooldown) continue;
        if (at !== undefined && now < at) continue;
        recentlyHit.set(key, now);
        hits.push({ x: point.x, y: point.y, z: point.z });
      }
      return hits;
    },
    reset() {
      recentlyHit.clear();
    },
  };
}
