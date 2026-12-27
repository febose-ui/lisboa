import type { VehicleState } from "../../contracts";
import { stopSpeedMps, wrapAngle } from "./model";
import type { TrafficObstacle } from "./types";

/** Where a traffic car's centre will be `ahead` metres further along its lane. */
export interface HazardSweep {
  at(ahead: number): { readonly x: number; readonly z: number; readonly heading: number };
  /** Half the car's body width. */
  readonly halfWidth: number;
}

const SWEEP_STEP_M = 1.5;
const SWEEP_SIDE_CLEAR_M = 0.35;
const SWEEP_END_CLEAR_M = 0.6;
/** Someone on foot this close beside the car's path may be about to step out. */
const KERB_CAUTION_M = 0.75;
/** Fastest a car passes them, in metres per second. */
const KERB_PACE_MPS = 3.5;
/** The route has turned off the car's present heading, in radians. */
const TURNED_OFF = 0.6;

/**
 * How far the car can follow its lane before its body meets the obstacle's
 * footprint, or undefined when the lane stays clear within `search`. The straight
 * ray test below misses a car parked across a curving lane: the lane bends into
 * it and the ray, pointing along the current heading, passes by (R7 C6 review).
 */
export function sweepContact(
  sweep: HazardSweep,
  length: number,
  obstacle: TrafficObstacle,
  search: number,
  speed: number,
) {
  const reach = length / 2 + Math.max(obstacle.halfLength, obstacle.halfWidth) + sweep.halfWidth;
  for (let ahead = 0; ahead <= search; ahead += SWEEP_STEP_M) {
    const pose = sweep.at(ahead);
    // Moving obstacles are met where they will be when the car gets there.
    const t = Math.min(2, ahead / Math.max(4, speed));
    const dx = obstacle.position.x + obstacle.velocity.x * t - pose.x;
    const dz = obstacle.position.z + obstacle.velocity.z * t - pose.z;
    if (dx * dx + dz * dz > (reach + 1) * (reach + 1)) continue;
    const forwardX = -Math.sin(pose.heading);
    const forwardZ = -Math.cos(pose.heading);
    const along = dx * forwardX + dz * forwardZ;
    const across = dx * -forwardZ + dz * forwardX;
    let halfAlong = obstacle.halfLength;
    let halfAcross = obstacle.halfWidth;
    if (obstacle.heading !== undefined) {
      const c = Math.abs(Math.cos(obstacle.heading - pose.heading));
      const s = Math.abs(Math.sin(obstacle.heading - pose.heading));
      halfAlong = c * obstacle.halfLength + s * obstacle.halfWidth;
      halfAcross = s * obstacle.halfLength + c * obstacle.halfWidth;
    }
    // Something already touching the rear is not in the way: the car drives off.
    if (ahead === 0 && along < 0) continue;
    if (
      Math.abs(along) < length / 2 + halfAlong + SWEEP_END_CLEAR_M &&
      Math.abs(across) < sweep.halfWidth + halfAcross + SWEEP_SIDE_CLEAR_M
    )
      return ahead;
  }
  return undefined;
}

/** How far ahead to look for trouble, in metres: at least the way it takes to stop. */
export function hazardReach(speedMps: number, least: number) {
  const pace = Math.max(0, speedMps);
  return Math.max(least, pace * 1.55 + 8, (pace * pace) / 8.2 + 10);
}

export function assessTrafficHazards(
  car: VehicleState,
  length: number,
  obstacles: readonly TrafficObstacle[],
  sweep?: HazardSweep,
) {
  const forwardX = -Math.sin(car.heading);
  const forwardZ = -Math.cos(car.heading);
  const rightX = -forwardZ;
  const rightZ = forwardX;
  const search = hazardReach(car.speedMps, 14);
  let brakeFor: TrafficObstacle | undefined;
  let pace = Infinity;
  let side = 0;
  let closeBehind = false;
  /** Slowing for people beside the lane, who are not in the way yet. */
  let caution = Infinity;
  /** Someone on foot is in the way, whether or not something else is nearer. */
  let person = false;
  for (const obstacle of obstacles) {
    if (Math.abs(obstacle.position.y - car.position.y) > 2.8) continue;
    const dx = obstacle.position.x - car.position.x;
    const dz = obstacle.position.z - car.position.z;
    const ahead = dx * forwardX + dz * forwardZ;
    const across = dx * rightX + dz * rightZ;
    const projectedSpeed = obstacle.velocity.x * forwardX + obstacle.velocity.z * forwardZ;
    if (
      obstacle.kind === "player" &&
      ahead < -2 &&
      ahead > -12 &&
      Math.abs(across) < 1.65 &&
      projectedSpeed > car.speedMps + 3
    )
      closeBehind = true;
    const crossing = obstacle.velocity.x * rightX + obstacle.velocity.z * rightZ;
    const predicted =
      across + crossing * Math.min(0.7, Math.max(0, ahead) / Math.max(4, car.speedMps));
    let gap: number | undefined;
    if (
      ahead >= -0.5 &&
      ahead <= search &&
      Math.min(Math.abs(across), Math.abs(predicted)) <= obstacle.halfWidth + 0.95 &&
      // Straight on is no longer where the car is going.
      !(sweep && Math.abs(wrapAngle(sweep.at(ahead).heading - car.heading)) > TURNED_OFF)
    )
      gap = Math.max(0, ahead - length / 2 - obstacle.halfLength - 1.6);
    if (sweep && dx * dx + dz * dz < (search + 12) * (search + 12)) {
      const contact = sweepContact(sweep, length, obstacle, search, car.speedMps);
      if (contact !== undefined) {
        const swept = Math.max(0, contact - SWEEP_STEP_M - 1);
        gap = gap === undefined ? swept : Math.min(gap, swept);
      }
    }
    const onFoot = obstacle.halfLength < 0.5;
    if (gap === undefined) {
      if (!sweep || !onFoot || dx * dx + dz * dz > (search + 4) * (search + 4)) continue;
      const wide = { ...sweep, halfWidth: sweep.halfWidth + KERB_CAUTION_M };
      const near = sweepContact(wide, length, obstacle, search, car.speedMps);
      // Beside the car already: driving on is what clears them.
      if (near === undefined || near === 0) continue;
      caution = Math.min(caution, Math.max(KERB_PACE_MPS, stopSpeedMps(near - 1, 2.6)));
      continue;
    }
    person ||= obstacle.kind === "pedestrian";
    const limit = stopSpeedMps(gap, 4.1) + Math.max(0, projectedSpeed) * 0.85;
    if (limit >= pace) continue;
    pace = limit;
    brakeFor = obstacle;
    side = across;
  }
  const swerve =
    brakeFor?.kind === "player" && pace < 4.5 && Math.abs(side) > 0.3 ? -Math.sign(side) * 0.8 : 0;
  return { pace, brakeFor, swerve, closeBehind, caution, person };
}
