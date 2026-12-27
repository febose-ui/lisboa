import type { PoliceOrder, TrafficVehicleSnapshot } from "../ai/traffic";
import type { Vec2, Vec3 } from "../contracts";
import type { HeatTuning } from "./heat";
import type { WantedState } from "./wanted";

export const CRIMES = {
  ram: 0.07,
  speeding: 0.09,
  vandalism: 0.1,
  gunfire: 0.12,
  assault: 0.18,
  policeRam: 0.2,
  theft: 0.26,
  collision: 0.34,
  policeTheft: 0.4,
};
export type Crime = keyof typeof CRIMES;
export type SightProbe = (origin: Vec3, direction: Vec3, distance: number) => number | undefined;

/** A gunshot is heard round corners: metres to a passer-by and to a patrol. */
export const GUNFIRE_HEARD_M = { civilian: 60, police: 130 };

const distanceTo = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);

export function canWitness(origin: Vec3, subject: Vec3, radius: number, probe: SightProbe) {
  const x = subject.x - origin.x;
  const y = subject.y - origin.y;
  const z = subject.z - origin.z;
  const distance = Math.hypot(x, y, z);
  if (distance > radius || Math.abs(y) > 5) return false;
  if (distance < 0.5) return true;
  return (
    probe(
      { ...origin, y: origin.y + 1.15 },
      { x: x / distance, y: y / distance, z: z / distance },
      distance - 0.3,
    ) === undefined
  );
}

/** Police further above or below than this are on another street, such as under a viaduct. */
export const REACH_HEIGHT_M = 3;

/** The patrol car closest to `point` on the same level, and how fast it moves. */
export function nearestPatrol(
  vehicles: readonly (Pick<TrafficVehicleSnapshot, "type" | "position" | "speedMps"> &
    Partial<Pick<TrafficVehicleSnapshot, "waitReason">>)[],
  point: Vec3,
) {
  let distanceM = Infinity;
  let speedMps = 0;
  for (const { type, position, speedMps: speed, waitReason } of vehicles) {
    if (
      type !== "police" ||
      waitReason === "disabled" ||
      Math.abs(position.y - point.y) > REACH_HEIGHT_M
    )
      continue;
    const distance = distanceTo(position, point);
    if (distance >= distanceM) continue;
    distanceM = distance;
    speedMps = Math.abs(speed);
  }
  return { distanceM, speedMps };
}

interface PoliceTraffic {
  readonly snapshots: readonly TrafficVehicleSnapshot[];
  dispatchPolice(focus: Vec2, blockadeAt?: Vec2): string | undefined;
  setPoliceOrder(id: string, order: PoliceOrder | undefined): void;
  releasePolice(id: string): void;
}

interface Options {
  readonly wanted: { readonly wanted: WantedState; reportCrime(amount: number): WantedState };
  readonly traffic: PoliceTraffic;
  readonly probe: SightProbe;
  readonly civilians: () => Iterable<Vec3>;
  /** District heat: scales reported crimes and the search by where they happen. */
  readonly heat?: {
    crime(point: Vec2, baseHeat: number): number;
    tuning(point: Vec2): HeatTuning;
  };
}

interface Subject {
  readonly position: Vec3;
  readonly heading: number;
  readonly speedMps: number;
  readonly driving: boolean;
  /**
   * Out of every patrol's sight regardless of line of sight: riding inside a
   * tram among the passengers, or inside a garage with the door down.
   */
  readonly hidden?: boolean;
}

/**
 * How far a patrol can pick the suspect out. On foot, walking calmly blends
 * into the crowd; running or driving stands out.
 */
export function sightRadius(level: number, subject: Pick<Subject, "driving" | "speedMps">) {
  const base = 72 + 9 * level;
  if (subject.driving) return base;
  return base * (Math.abs(subject.speedMps) < 2.2 ? 0.4 : 0.8);
}

export function createPoliceResponse({ wanted, traffic, probe, civilians, heat }: Options) {
  let lastKnown: Vec3 | undefined;
  let observed = false;
  let observationTimer = 0;
  let responseTimer = 0;
  let speedingTimer = 0;
  let waitForDispatch = 0;
  let responseLevel = 0;
  let search = 1;
  const dispatched = new Set<string>();
  const assignments = new Map<string, PoliceOrder>();

  function issue(id: string, order: PoliceOrder) {
    traffic.setPoliceOrder(id, order);
    assignments.set(id, order);
  }

  function dismiss(id: string) {
    if (dispatched.delete(id)) traffic.releasePolice(id);
    else traffic.setPoliceOrder(id, undefined);
    assignments.delete(id);
  }

  function report(kind: Crime, at: Vec3, vehicles = traffic.snapshots) {
    const heard = kind === "gunfire";
    const policeWitness = vehicles.some(
      ({ type, position }) =>
        type === "police" &&
        (heard
          ? distanceTo(position, at) < GUNFIRE_HEARD_M.police
          : canWitness(position, at, 55, probe)),
    );
    if (!policeWitness) {
      if (kind === "speeding") return false;
      let witnessed = false;
      for (const civilian of civilians()) {
        if (
          heard
            ? distanceTo(civilian, at) < GUNFIRE_HEARD_M.civilian
            : canWitness(civilian, at, 28, probe)
        ) {
          witnessed = true;
          break;
        }
      }
      if (!witnessed) return false;
    }
    const previousLevel = wanted.wanted.level;
    wanted.reportCrime(heat ? heat.crime(at, CRIMES[kind]) : CRIMES[kind]);
    lastKnown = at;
    responseTimer = 8;
    if (previousLevel === 0) waitForDispatch = 0;
    return true;
  }

  return {
    report,
    canSee(position: Vec3) {
      return traffic.snapshots.some(
        (unit) => unit.type === "police" && canWitness(unit.position, position, 85, probe),
      );
    },
    update(delta: number, subject: Subject, speedLimit: () => number | undefined) {
      observationTimer -= delta;
      responseTimer = Math.max(0, responseTimer - delta);
      waitForDispatch = Math.max(0, waitForDispatch - delta);
      speedingTimer = Math.max(0, speedingTimer - delta);
      if (observationTimer > 0 && responseLevel === wanted.wanted.level) return observed;
      observationTimer = 0.2;
      if (wanted.wanted.level === 0 && !subject.driving && assignments.size === 0) {
        responseLevel = 0;
        lastKnown = undefined;
        observed = false;
        return false;
      }

      const vehicles = traffic.snapshots;
      const limitMps = subject.driving && subject.speedMps > 7 ? speedLimit() : undefined;
      if (
        subject.driving &&
        limitMps !== undefined &&
        subject.speedMps > limitMps + 3 &&
        speedingTimer === 0 &&
        report("speeding", subject.position, vehicles)
      )
        speedingTimer = 4;
      const level = wanted.wanted.level;
      responseLevel = level;
      if (!level) {
        for (const id of assignments.keys()) dismiss(id);
        lastKnown = undefined;
        observed = false;
        return false;
      }
      if (!lastKnown) {
        lastKnown = subject.position;
        responseTimer = 8;
        waitForDispatch = 0;
      }

      const police = vehicles.filter(
        ({ type, waitReason }) => type === "police" && waitReason !== "disabled",
      );
      const alive = new Set(police.map(({ id }) => id));
      for (const id of assignments.keys()) {
        if (!alive.has(id)) dismiss(id);
      }
      const radius = sightRadius(level, subject);
      const seen = new Set(
        subject.hidden
          ? []
          : police
              .filter(({ position }) => canWitness(position, subject.position, radius, probe))
              .map(({ id }) => id),
      );
      observed = seen.size > 0;
      if (observed) lastKnown = subject.position;
      search = heat ? heat.tuning(lastKnown).search : 1;

      const cover = police
        .filter(({ id }) => assignments.get(id)?.mode === "blockade")
        .map(({ id }) => id);
      for (const id of cover) {
        if (level < 4) dismiss(id);
      }
      const mobile = police
        .filter(({ id }) => assignments.get(id)?.mode !== "blockade")
        .sort((a, b) => distanceTo(a.position, lastKnown!) - distanceTo(b.position, lastKnown!))
        .slice(0, level);
      const active = new Set(mobile.map(({ id }) => id));
      for (const [id, order] of assignments) {
        if (order.mode !== "blockade" && !active.has(id)) dismiss(id);
      }

      const forwardX = -Math.sin(subject.heading);
      const forwardZ = -Math.cos(subject.heading);
      const lead = Math.min(42, subject.speedMps * 2.5);
      const target = lastKnown;
      const ahead = { x: target.x + forwardX * lead, z: target.z + forwardZ * lead };
      for (const [index, unit] of mobile.entries()) {
        const intercept = observed && subject.driving && level >= 2 && index % 2 !== 0;
        issue(unit.id, {
          mode: observed ? (intercept ? "intercept" : "pursuit") : "search",
          position: intercept ? ahead : target,
          contact: seen.has(unit.id) && subject.driving,
          suspectSpeedMps: observed ? subject.speedMps : 0,
        });
      }

      if (waitForDispatch === 0 && (observed || responseTimer > 0)) {
        const blockadeNeeded = level >= 4 && subject.driving && cover.length < 2;
        if (blockadeNeeded || mobile.length < level) {
          let at = blockadeNeeded
            ? { x: target.x + forwardX * 93, z: target.z + forwardZ * 93 }
            : undefined;
          let unit = traffic.dispatchPolice(target, at);
          if (!unit && at && mobile.length < level) {
            at = undefined;
            unit = traffic.dispatchPolice(target);
          }
          if (unit) {
            dispatched.add(unit);
            issue(unit, { mode: at ? "blockade" : "search", position: at ?? target });
          }
          waitForDispatch = unit ? 2 : 0.7;
        }
      }
      return observed;
    },
    get state() {
      const level = wanted.wanted.level;
      return {
        level,
        observed: level > 0 && observed,
        search:
          level && lastKnown
            ? { center: lastKnown, radius: (52 + level * 17) * search }
            : undefined,
        units: level ? [...assignments].map(([id, order]) => ({ id, mode: order.mode })) : [],
      };
    },
  };
}
