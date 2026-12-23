import type { Vec3 } from "../contracts";
import type { TransitRoute, TransitStop } from "./route";

export type TransitFollowerStatus = "moving" | "boarding" | "recovering";
export type TransitDirection = 1 | -1;

export interface TransitFollowerState {
  readonly routeId: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly speedMps: number;
  /** Distance along the alignment, wrapped for loops and clamped for shuttles. */
  readonly distanceM: number;
  readonly direction: TransitDirection;
  readonly status: TransitFollowerStatus;
  readonly currentStopId: string | null;
  readonly nextStopId: string | null;
  readonly doorOpen: boolean;
  readonly passengers: readonly string[];
  readonly capacity: number;
  readonly boardingRemainingSeconds: number;
  readonly lapsCompleted: number;
  readonly tripsCompleted: number;
}

export interface TransitFollowerSnapshot {
  readonly routeId: string;
  /** Wrapped/clamped distance for display and shuttle logic. */
  readonly distanceM: number;
  /** Unwrapped loop odometer; equals `distanceM` for shuttles. */
  readonly absoluteDistanceM: number;
  readonly direction: TransitDirection;
  readonly status: TransitFollowerStatus;
  readonly speedMps: number;
  readonly passengers: readonly string[];
  readonly cursor: number;
  readonly lapBase: number;
  readonly boardingRemainingSeconds: number;
  readonly lapsCompleted: number;
  readonly tripsCompleted: number;
  readonly lastStopId: string | null;
  readonly doorOpen: boolean;
  readonly requestedStopIds: readonly string[];
}

export interface TransitFollowerOptions {
  readonly route: TransitRoute;
  readonly startDistanceM?: number;
  /** Shuttle only; loops always travel forward. */
  readonly startDirection?: TransitDirection;
  readonly capacity?: number;
  readonly dwellSeconds?: number;
}

export interface TransitFollower {
  readonly route: TransitRoute;
  readonly capacity: number;
  readonly state: TransitFollowerState;
  step(deltaSeconds: number): void;
  board(actorId: string): boolean;
  alight(actorId: string): boolean;
  alightAll(): readonly string[];
  /** Close the doors and leave the stop early. */
  depart(): void;
  requestStop(stopId: string): boolean;
  /** Snap back to the alignment, optionally from an externally supplied position. */
  recover(position?: Vec3): TransitFollowerState;
  snapshot(): TransitFollowerSnapshot;
  restore(snapshot: TransitFollowerSnapshot): boolean;
}

function finite(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Recoverable route follower with a boarding state. It owns only path progress,
 * doors and passengers; a caller decides which contract pedestrians board or
 * alight. Recovery snaps to the nearest centreline point, so a bad teleport, a
 * NaN delta or a save/load mismatch cannot strand the vehicle off-route.
 */
export function createTransitFollower(options: TransitFollowerOptions): TransitFollower {
  const route = options.route;
  const stops = route.stops;
  if (stops.length === 0) throw new Error("Follower needs at least one stop");
  const capacity = Math.max(1, Math.floor(finite(options.capacity ?? route.capacity, 1)));
  const routeDwell = finite(route.dwellSeconds, 1);
  const dwellSeconds = Math.max(0.1, finite(options.dwellSeconds ?? routeDwell, routeDwell));
  const loop = route.loopMode === "loop";

  let direction: TransitDirection = loop ? 1 : (options.startDirection ?? 1);
  let absoluteDistance = loop
    ? Math.min(Math.max(options.startDistanceM ?? 0, 0), route.lengthM)
    : Math.min(Math.max(options.startDistanceM ?? 0, 0), route.lengthM);
  let speedMps = 0;
  let status: TransitFollowerStatus = "moving";
  let cursor = 0;
  let lapBase = 0;
  let target = 0;
  let boardingRemainingSeconds = 0;
  let doorOpen = false;
  let lastStopId: string | null = null;
  let lapsCompleted = 0;
  let tripsCompleted = 0;
  const passengers = new Set<string>();
  const requestedStopIds = new Set<string>();

  function positionAt(distance: number): Vec3 {
    const sample = route.path.at(distance);
    return { x: sample.x, y: sample.y, z: sample.z };
  }

  function normalized(distance: number): number {
    if (loop) {
      const wrapped = distance % route.lengthM;
      return wrapped < 0 ? wrapped + route.lengthM : wrapped;
    }
    return Math.min(Math.max(distance, 0), route.lengthM);
  }

  function headingAt(distance: number): number {
    const sample = route.path.at(distance);
    return Math.atan2(-sample.tangentX * direction, -sample.tangentZ * direction);
  }

  function targetFor(cursorIndex: number): number {
    const stop = stops[cursorIndex];
    if (!stop) return 0;
    return loop ? stop.distanceM + lapBase : stop.distanceM;
  }

  /** Places the cursor on the first stop ahead in travel order. */
  function resetCursor(fromDistance: number): void {
    const from = normalized(fromDistance);
    if (loop) {
      const index = stops.findIndex((stop) => stop.distanceM > from + 1e-4);
      if (index === -1) {
        cursor = 0;
        lapBase = route.lengthM;
      } else {
        cursor = index;
        lapBase = 0;
      }
    } else if (direction === 1) {
      const atStop = stops.findIndex((stop) => Math.abs(stop.distanceM - from) <= 0.5);
      if (atStop !== -1) {
        cursor = atStop;
      } else {
        const index = stops.findIndex((stop) => stop.distanceM > from + 1e-4);
        if (index === -1) {
          direction = -1;
          cursor = stops.length - 1;
        } else {
          cursor = index;
        }
      }
    } else {
      let atStop = -1;
      let index = -1;
      for (let candidate = 0; candidate < stops.length; candidate += 1) {
        const stop = stops[candidate];
        if (!stop) continue;
        if (Math.abs(stop.distanceM - from) <= 0.5) atStop = candidate;
        if (stop.distanceM < from - 1e-4) index = candidate;
      }
      if (atStop !== -1) {
        cursor = atStop;
      } else if (index === -1) {
        direction = 1;
        cursor = 0;
      } else {
        cursor = index;
      }
    }
    target = targetFor(cursor);
  }

  function currentDistance(): number {
    return normalized(absoluteDistance);
  }

  function advanceCursor(): void {
    if (loop) {
      cursor += 1;
      if (cursor >= stops.length) {
        cursor = 0;
        lapBase += route.lengthM;
        lapsCompleted += 1;
      }
      target = targetFor(cursor);
      return;
    }
    if (direction === 1) {
      if (cursor >= stops.length - 1) {
        direction = -1;
        cursor = Math.max(0, stops.length - 2);
        tripsCompleted += 1;
      } else {
        cursor += 1;
      }
    } else if (cursor <= 0) {
      direction = 1;
      cursor = Math.min(stops.length - 1, 1);
      tripsCompleted += 1;
    } else {
      cursor -= 1;
    }
    target = targetFor(cursor);
  }

  function shouldStopAt(stop: TransitStop): boolean {
    return route.stopMode === "all" || requestedStopIds.has(stop.id);
  }

  function arrive(stop: TransitStop): void {
    absoluteDistance = loop ? stop.distanceM + lapBase : stop.distanceM;
    speedMps = 0;
    status = "boarding";
    doorOpen = true;
    lastStopId = stop.id;
    const dwell = stop.dwellSeconds ?? dwellSeconds;
    boardingRemainingSeconds = Number.isFinite(dwell) ? Math.max(0, dwell) : dwellSeconds;
    requestedStopIds.delete(stop.id);
  }

  function depart(): void {
    if (status !== "boarding") return;
    doorOpen = false;
    status = "moving";
    boardingRemainingSeconds = 0;
    advanceCursor();
  }

  function recover(position?: Vec3): TransitFollowerState {
    if (position) {
      const nearest = route.path.nearest(position);
      absoluteDistance = nearest.distance;
      speedMps = 0;
      status = "moving";
      doorOpen = false;
      boardingRemainingSeconds = 0;
      resetCursor(nearest.distance);
    } else {
      if (!Number.isFinite(absoluteDistance)) absoluteDistance = 0;
      if (!Number.isFinite(speedMps) || speedMps < 0) speedMps = 0;
      if (loop) {
        absoluteDistance = normalized(absoluteDistance);
        lapBase = 0;
      } else {
        absoluteDistance = normalized(absoluteDistance);
      }
      speedMps = 0;
      status = "moving";
      doorOpen = false;
      boardingRemainingSeconds = 0;
      resetCursor(absoluteDistance);
    }
    return state();
  }

  function state(): TransitFollowerState {
    const distance = currentDistance();
    return {
      routeId: route.id,
      position: positionAt(distance),
      heading: headingAt(distance),
      speedMps,
      distanceM: distance,
      direction,
      status,
      currentStopId: status === "boarding" ? lastStopId : null,
      nextStopId: stops[cursor]?.id ?? null,
      doorOpen,
      passengers: [...passengers],
      capacity,
      boardingRemainingSeconds,
      lapsCompleted,
      tripsCompleted,
    };
  }

  resetCursor(absoluteDistance);

  return {
    route,
    capacity,
    get state() {
      return state();
    },
    step(deltaSeconds) {
      const dt = Math.max(0, finite(deltaSeconds, 0));
      if (dt === 0) return;
      if (!Number.isFinite(absoluteDistance)) {
        recover();
        return;
      }
      if (status === "boarding") {
        boardingRemainingSeconds = Math.max(0, boardingRemainingSeconds - dt);
        if (boardingRemainingSeconds <= 0) depart();
        return;
      }
      const stop = stops[cursor];
      if (!stop) {
        status = "recovering";
        recover();
        return;
      }
      const distance = currentDistance();
      const remaining = loop ? target - absoluteDistance : (target - distance) * direction;
      if (!Number.isFinite(remaining) || remaining < -1) {
        status = "recovering";
        recover();
        return;
      }
      if (remaining <= 0.02) {
        absoluteDistance = target;
        if (shouldStopAt(stop)) {
          speedMps = 0;
          arrive(stop);
        } else {
          advanceCursor();
        }
        return;
      }
      const stopping = shouldStopAt(stop);
      const desired = stopping
        ? Math.min(route.cruiseSpeedMps, Math.sqrt(2 * route.decelerationMps2 * remaining))
        : route.cruiseSpeedMps;
      if (desired < speedMps) {
        speedMps = Math.max(desired, speedMps - route.decelerationMps2 * dt);
      } else {
        speedMps = Math.min(desired, speedMps + route.accelerationMps2 * dt);
      }
      speedMps = Math.max(0, speedMps);
      const travel = speedMps * dt;
      if (travel >= remaining) {
        absoluteDistance = target;
        if (stopping) {
          speedMps = 0;
          arrive(stop);
        } else {
          const before = direction;
          advanceCursor();
          if (direction !== before) speedMps = 0;
        }
        return;
      }
      absoluteDistance += travel * direction;
      if (status === "recovering") status = "moving";
    },
    board(actorId) {
      if (!doorOpen || status !== "boarding") return false;
      const stop = stops.find((candidate) => candidate.id === lastStopId);
      if (!stop || !stop.boardable) return false;
      if (passengers.has(actorId)) return false;
      if (passengers.size >= capacity) return false;
      passengers.add(actorId);
      return true;
    },
    alight(actorId) {
      if (!doorOpen || status !== "boarding") return false;
      return passengers.delete(actorId);
    },
    alightAll() {
      const alighted = [...passengers];
      passengers.clear();
      return alighted;
    },
    depart,
    requestStop(stopId) {
      if (!stops.some((stop) => stop.id === stopId)) return false;
      requestedStopIds.add(stopId);
      return true;
    },
    recover,
    snapshot() {
      return {
        routeId: route.id,
        distanceM: currentDistance(),
        absoluteDistanceM: absoluteDistance,
        direction,
        status,
        speedMps,
        passengers: [...passengers],
        cursor,
        lapBase,
        boardingRemainingSeconds,
        lapsCompleted,
        tripsCompleted,
        lastStopId,
        doorOpen,
        requestedStopIds: [...requestedStopIds],
      };
    },
    restore(snapshot) {
      if (!snapshot || snapshot.routeId !== route.id) return false;
      const directionValid = snapshot.direction === 1 || snapshot.direction === -1;
      const statusValid =
        snapshot.status === "moving" ||
        snapshot.status === "boarding" ||
        snapshot.status === "recovering";
      const passengersValid =
        Array.isArray(snapshot.passengers) &&
        snapshot.passengers.every((id) => typeof id === "string");
      const requestedValid =
        snapshot.requestedStopIds === undefined ||
        (Array.isArray(snapshot.requestedStopIds) &&
          snapshot.requestedStopIds.every((id) => typeof id === "string"));
      if (
        !directionValid ||
        !statusValid ||
        !passengersValid ||
        !requestedValid ||
        !Number.isFinite(snapshot.distanceM) ||
        !Number.isFinite(snapshot.absoluteDistanceM) ||
        !Number.isFinite(snapshot.speedMps) ||
        !Number.isFinite(snapshot.cursor) ||
        !Number.isFinite(snapshot.lapBase) ||
        !Number.isFinite(snapshot.boardingRemainingSeconds) ||
        !Number.isFinite(snapshot.lapsCompleted) ||
        snapshot.lapsCompleted < 0 ||
        !Number.isFinite(snapshot.tripsCompleted) ||
        snapshot.tripsCompleted < 0 ||
        snapshot.distanceM < 0 ||
        snapshot.distanceM > route.lengthM ||
        snapshot.absoluteDistanceM < 0 ||
        (!loop && snapshot.absoluteDistanceM > route.lengthM) ||
        snapshot.cursor < 0 ||
        snapshot.cursor >= stops.length
      ) {
        return false;
      }
      direction = loop ? 1 : snapshot.direction;
      absoluteDistance = snapshot.absoluteDistanceM;
      speedMps = Math.max(0, snapshot.speedMps);
      status = snapshot.status;
      cursor = Math.floor(snapshot.cursor);
      lapBase = Math.max(0, snapshot.lapBase);
      boardingRemainingSeconds = Math.max(0, snapshot.boardingRemainingSeconds);
      lapsCompleted = Math.max(0, Math.floor(snapshot.lapsCompleted));
      tripsCompleted = Math.max(0, Math.floor(snapshot.tripsCompleted));
      lastStopId = snapshot.lastStopId;
      doorOpen = snapshot.doorOpen && status === "boarding";
      passengers.clear();
      for (const id of snapshot.passengers) {
        if (passengers.size >= capacity) break;
        passengers.add(id);
      }
      requestedStopIds.clear();
      for (const id of snapshot.requestedStopIds ?? []) {
        if (stops.some((stop) => stop.id === id)) requestedStopIds.add(id);
      }
      target = targetFor(cursor);
      return true;
    },
  };
}
