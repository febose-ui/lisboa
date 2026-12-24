import type { PedestrianActivity, Vec2, Vec3 } from "../contracts";
import { REACH_HEIGHT_M } from "./police";

/**
 * Officers who leave a stopped patrol car and run the suspect down on foot.
 * Movement is a straight run when the line is clear. Otherwise officers follow
 * a street route from the optional `route` callback (pulling the string to the
 * furthest visible waypoint) and fall back to wall-following. The caller
 * supplies footprint, ground and routing so this stays engine free.
 */

export interface OfficerState {
  readonly id: string;
  position: Vec3;
  heading: number;
  velocity: Vec3;
  activity: PedestrianActivity;
}

export interface Officer {
  readonly unitId: string;
  readonly state: OfficerState;
}

export interface PatrolUnit {
  readonly id: string;
  readonly position: Vec3;
  readonly speedMps: number;
}

export interface SquadFrame {
  readonly level: number;
  readonly suspect: Vec3;
  readonly units: readonly PatrolUnit[];
  /** Centre distance at which officers hold, larger while the suspect is inside a car. */
  readonly standoffM?: number;
}

export interface SquadOptions {
  /** True when a point is inside a building footprint. */
  readonly blocked?: (point: Vec2) => boolean;
  readonly ground?: (point: Vec2) => number | undefined;
  readonly maxOfficers?: number;
  /** Walkable route between two points, usually along mapped streets. */
  readonly route?: (from: Vec2, to: Vec2) => readonly Vec2[] | undefined;
}

export interface OfficerHit {
  readonly officerId: string;
  readonly position: Vec3;
}

export const OFFICER_RUN_MPS = 4.6;
/** Officers leave a car that has stopped within this distance of the suspect. */
export const DEPLOY_RANGE_M = 48;
/** Steeper streets than this over the deployment range do not exist in Lisbon. */
const DEPLOY_HEIGHT_M = 9;
const GIVE_UP_M = 85;
const STEER_INTERVAL_S = 0.25;
const STEER_TURNS = [1.15, 1.45, 1.75, 2.05, 2.35];
const WALL_PROBE_M = 3.4;
const STUMBLE_SECONDS = 2.4;
/** Replan a street route at most this often, or sooner when the suspect moves away from its goal. */
const REPLAN_S = 1.6;
const REPLAN_DRIFT_M = 7;
const WAYPOINT_REACHED_M = 1.3;
const LOOKAHEAD_WAYPOINTS = 8;

type TrackedOfficer = Officer & {
  steer: number;
  heading: number;
  stumble: number;
  /** Wall-following side while the direct line is inside a building. */
  avoid: number;
  /** Remaining street waypoints while the direct line is blocked. */
  waypoints: Vec2[];
  routeGoal: Vec2 | undefined;
  routeAge: number;
};

function horizontalSpeed(velocity: Vec3): number {
  return Math.hypot(velocity.x, velocity.z);
}

export function createOfficerSquad(options: SquadOptions = {}) {
  const maxOfficers = options.maxOfficers ?? 4;
  const officers = new Map<string, TrackedOfficer>();
  const deployed = new Set<string>();
  let serial = 0;

  function clear() {
    officers.clear();
    deployed.clear();
  }

  function clearanceAlong(from: Vec3, heading: number, limit = WALL_PROBE_M): number {
    if (!options.blocked) return limit;
    for (let distance = 0.45; distance < limit; distance += 0.45) {
      const probe = {
        x: from.x - Math.sin(heading) * distance,
        z: from.z - Math.cos(heading) * distance,
      };
      if (options.blocked(probe)) return distance;
    }
    return limit;
  }

  function directLineClear(from: Vec3, to: Vec3): boolean {
    if (!options.blocked) return true;
    const distance = Math.hypot(to.x - from.x, to.z - from.z);
    const steps = Math.max(1, Math.ceil(distance / 1.1));
    for (let index = 1; index < steps; index += 1) {
      const t = index / steps;
      if (
        options.blocked({
          x: from.x + (to.x - from.x) * t,
          z: from.z + (to.z - from.z) * t,
        })
      )
        return false;
    }
    return true;
  }

  function chooseHeading(
    from: Vec3,
    to: Vec3,
    preferredSide = 0,
  ): { heading: number; avoid: number } | undefined {
    const direct = Math.atan2(-(to.x - from.x), -(to.z - from.z));
    if (directLineClear(from, to) && clearanceAlong(from, direct) >= WALL_PROBE_M)
      return { heading: direct, avoid: 0 };
    const sides = preferredSide !== 0 ? [preferredSide] : [1, -1];
    let best: { heading: number; avoid: number; score: number } | undefined;
    for (const side of sides) {
      for (const turn of STEER_TURNS) {
        const heading = direct + side * turn;
        const clearance = clearanceAlong(from, heading);
        if (clearance < 0.55) continue;
        const score = clearance + Math.cos(turn) * 1.2 - turn * 0.04;
        if (!best || score > best.score) best = { heading, avoid: side, score };
      }
    }
    return best;
  }

  function routedTarget(officer: TrackedOfficer, suspect: Vec3): Vec3 | undefined {
    if (!options.route) return undefined;
    const from = officer.state.position;
    const goal = officer.routeGoal;
    if (
      officer.waypoints.length === 0 ||
      officer.routeAge >= REPLAN_S ||
      !goal ||
      Math.hypot(goal.x - suspect.x, goal.z - suspect.z) > REPLAN_DRIFT_M
    ) {
      const route = options.route({ x: from.x, z: from.z }, { x: suspect.x, z: suspect.z });
      officer.routeAge = 0;
      officer.routeGoal = { x: suspect.x, z: suspect.z };
      officer.waypoints = route ? route.slice(1).map(({ x, z }) => ({ x, z })) : [];
    }
    while (
      officer.waypoints.length > 1 &&
      Math.hypot(officer.waypoints[0]!.x - from.x, officer.waypoints[0]!.z - from.z) <
        WAYPOINT_REACHED_M
    )
      officer.waypoints.shift();
    if (officer.waypoints.length === 0) return undefined;
    // Pull the string: aim at the furthest nearby waypoint with a clear line.
    let target = 0;
    const limit = Math.min(officer.waypoints.length, LOOKAHEAD_WAYPOINTS);
    for (let index = limit - 1; index > 0; index -= 1) {
      const point = officer.waypoints[index]!;
      if (directLineClear(from, { x: point.x, y: from.y, z: point.z })) {
        target = index;
        break;
      }
    }
    if (target > 0) officer.waypoints.splice(0, target);
    const point = officer.waypoints[0]!;
    return { x: point.x, y: from.y, z: point.z };
  }

  function removeOfficer(id: string) {
    const unitId = officers.get(id)?.unitId;
    officers.delete(id);
    if (!unitId) return;
    for (const officer of officers.values()) if (officer.unitId === unitId) return;
    deployed.delete(unitId);
  }

  function knockDown(officer: TrackedOfficer, impulse: Vec3): OfficerHit {
    const magnitude = horizontalSpeed(impulse);
    const speed = Math.min(4.6, Math.max(2.2, magnitude * 0.45));
    const scale = magnitude > 0.01 ? speed / magnitude : 0;
    officer.stumble = STUMBLE_SECONDS;
    officer.state.activity = "stumble";
    officer.state.velocity = {
      x: impulse.x * scale,
      y: 0,
      z: impulse.z * scale,
    };
    return { officerId: officer.state.id, position: { ...officer.state.position } };
  }

  return {
    get officers(): Iterable<Officer> {
      return officers.values();
    },
    get count() {
      return officers.size;
    },
    clear,
    /** Punch one officer in the facing cone, knocking them down for a short time. */
    strike(position: Vec3, heading: number): OfficerHit | undefined {
      let victim: TrackedOfficer | undefined;
      let nearest = 1.65;
      const forwardX = -Math.sin(heading);
      const forwardZ = -Math.cos(heading);
      for (const officer of officers.values()) {
        const state = officer.state;
        if (state.activity === "stumble") continue;
        const x = state.position.x - position.x;
        const z = state.position.z - position.z;
        const distance = Math.hypot(x, z);
        if (
          distance > nearest ||
          Math.abs(state.position.y - position.y) > 1.2 ||
          forwardX * x + forwardZ * z < distance * 0.55
        )
          continue;
        nearest = distance;
        victim = officer;
      }
      return victim && knockDown(victim, { x: forwardX * 3, y: 0, z: forwardZ * 3 });
    },
    /** Knock down the closest officer within `radius`, usually after a vehicle impact. */
    hit(position: Vec3, impulse: Vec3, radius = 1.8): OfficerHit | undefined {
      let victim: TrackedOfficer | undefined;
      let nearest = radius;
      for (const officer of officers.values()) {
        const state = officer.state;
        if (state.activity === "stumble") continue;
        const distance = Math.hypot(state.position.x - position.x, state.position.z - position.z);
        if (distance > nearest || Math.abs(state.position.y - position.y) > 1.5) continue;
        nearest = distance;
        victim = officer;
      }
      return victim && knockDown(victim, impulse);
    },
    /** Advances the squad and returns the closest able officer's distance to the suspect. */
    update(delta: number, frame: SquadFrame): number {
      const { suspect } = frame;
      if (frame.level <= 0) {
        clear();
        return Infinity;
      }
      const live = new Set(frame.units.map(({ id }) => id));
      for (const id of deployed) if (!live.has(id)) deployed.delete(id);
      for (const unit of frame.units) {
        if (deployed.has(unit.id) || officers.size >= maxOfficers) continue;
        const distance = Math.hypot(unit.position.x - suspect.x, unit.position.z - suspect.z);
        if (Math.abs(unit.speedMps) > 1 || distance > DEPLOY_RANGE_M) continue;
        // Nobody gets out under a viaduct to chase someone standing on it.
        if (Math.abs(unit.position.y - suspect.y) > DEPLOY_HEIGHT_M) continue;
        let created = false;
        for (const side of [-1, 1]) {
          if (officers.size >= maxOfficers) break;
          const heading = Math.atan2(
            -(suspect.x - unit.position.x),
            -(suspect.z - unit.position.z),
          );
          const across = { x: Math.cos(heading) * side * 1.4, z: -Math.sin(heading) * side * 1.4 };
          const at = { x: unit.position.x + across.x, z: unit.position.z + across.z };
          if (options.blocked?.(at)) continue;
          const y = options.ground?.(at) ?? unit.position.y;
          const id = `officer-${unit.id}-${serial++}`;
          officers.set(id, {
            unitId: unit.id,
            steer: 0,
            heading,
            stumble: 0,
            avoid: 0,
            waypoints: [],
            routeGoal: undefined,
            routeAge: REPLAN_S,
            state: {
              id,
              position: { x: at.x, y, z: at.z },
              heading,
              velocity: { x: 0, y: 0, z: 0 },
              activity: "run",
            },
          });
          created = true;
        }
        if (created) deployed.add(unit.id);
      }

      const standoff = Math.max(0.6, frame.standoffM ?? 1);
      let closest = Infinity;
      for (const [id, officer] of officers) {
        const { state } = officer;
        const dx = suspect.x - state.position.x;
        const dz = suspect.z - state.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance > GIVE_UP_M) {
          removeOfficer(id);
          continue;
        }

        if (officer.stumble > 0) {
          officer.stumble = Math.max(0, officer.stumble - delta);
          const slide = horizontalSpeed(state.velocity);
          if (slide > 0.05 && delta > 0) {
            const step = slide * delta;
            const x = state.position.x + (state.velocity.x / slide) * step;
            const z = state.position.z + (state.velocity.z / slide) * step;
            if (!options.blocked?.({ x, z })) {
              const y = options.ground?.({ x, z }) ?? state.position.y;
              state.position = { x, y, z };
            }
            const decay = Math.exp(-4.8 * delta);
            state.velocity = { x: state.velocity.x * decay, y: 0, z: state.velocity.z * decay };
          } else state.velocity = { x: 0, y: 0, z: 0 };
          state.activity = officer.stumble > 0 ? "stumble" : "idle";
          continue;
        }

        if (Math.abs(suspect.y - state.position.y) <= REACH_HEIGHT_M)
          closest = Math.min(closest, distance);
        officer.steer -= delta;
        officer.routeAge += delta;
        if (officer.steer <= 0) {
          officer.steer = STEER_INTERVAL_S;
          const direct = directLineClear(state.position, suspect);
          const target = (!direct && routedTarget(officer, suspect)) || suspect;
          if (direct) {
            officer.waypoints = [];
            officer.routeGoal = undefined;
          }
          const next = chooseHeading(state.position, target, officer.avoid);
          if (next !== undefined) {
            officer.heading = next.heading;
            officer.avoid = next.avoid;
          }
        }
        const speed =
          distance < standoff + 0.1 ? 0 : distance < standoff + 2 ? 2.2 : OFFICER_RUN_MPS;
        let step = Math.min(speed * delta, Math.max(0, distance - standoff));
        if (step > 0)
          step = Math.min(
            step,
            Math.max(0, clearanceAlong(state.position, officer.heading, step + 0.4) - 0.28),
          );
        let moveX = -Math.sin(officer.heading) * step;
        let moveZ = -Math.cos(officer.heading) * step;
        if (
          step > 0 &&
          options.blocked?.({ x: state.position.x + moveX, z: state.position.z + moveZ })
        ) {
          const xOnly = { x: state.position.x + moveX, z: state.position.z };
          const zOnly = { x: state.position.x, z: state.position.z + moveZ };
          const clearX = !options.blocked(xOnly);
          const clearZ = !options.blocked(zOnly);
          if (clearX && (!clearZ || Math.abs(moveX) >= Math.abs(moveZ))) moveZ = 0;
          else if (clearZ) moveX = 0;
          else {
            moveX = 0;
            moveZ = 0;
          }
        }
        const x = state.position.x + moveX;
        const z = state.position.z + moveZ;
        const moved = step > 0 && (moveX !== 0 || moveZ !== 0) && !options.blocked?.({ x, z });
        if (moved) {
          const y = options.ground?.({ x, z }) ?? state.position.y;
          state.velocity = {
            x: (x - state.position.x) / delta,
            y: 0,
            z: (z - state.position.z) / delta,
          };
          state.position = { x, y, z };
        } else state.velocity = { x: 0, y: 0, z: 0 };
        state.heading = distance < standoff + 2 ? Math.atan2(-dx, -dz) : officer.heading;
        state.activity = moved ? (speed > 3 ? "run" : "walk") : "idle";
      }
      return closest;
    },
  };
}
