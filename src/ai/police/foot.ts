import type { Vec3 } from "../../contracts";
import type { PursuitState, PursuitTarget } from "../traffic/pursuit";

/**
 * Officers who get out of stopped patrol cars and finish the chase on foot.
 * The rules are a stylized game simulation only: no real tactics, ranks or
 * policing data are modelled.
 */
export interface FootOfficerState {
  readonly id: string;
  readonly unitId: string;
  readonly position: Vec3;
  readonly heading: number;
  readonly activity: "chasing" | "arresting" | "standing";
  /** 0 to 1 progress while standing over a slow target. */
  readonly pin: number;
}

export interface FootPoliceState {
  readonly officers: readonly FootOfficerState[];
  /** A foot officer can see the target. */
  readonly sighted: boolean;
  /** 0 to 1; at 1 a foot officer has the target. */
  readonly arrest: number;
}

export interface FootPoliceOptions {
  /** False when a wall stands between two points. Without it nothing blocks the view. */
  readonly clearLine?: (from: Vec3, to: Vec3) => boolean;
  /** Height of the ground under a foot officer. */
  readonly groundAt?: (x: number, z: number) => number | undefined;
  readonly officersPerUnit?: number;
  readonly maxOfficers?: number;
  readonly runSpeedMps?: number;
  /** How long a patrol car must stand still before its officers get out. */
  readonly deploySeconds?: number;
  /** A stopped patrol car this close to the target deploys its officers. */
  readonly deployDistanceM?: number;
  readonly deploySpeedMps?: number;
  readonly sightM?: number;
  readonly arrestRadiusM?: number;
  readonly arrestSeconds?: number;
  /** A target moving faster than this cannot be pinned on foot. */
  readonly arrestMaxPaceMps?: number;
}

export interface FootPoliceSystem {
  readonly state: FootPoliceState;
  update(
    deltaSeconds: number,
    patrol: PursuitState,
    wantedUnits: number,
    target: PursuitTarget | undefined,
  ): FootPoliceState;
  dispose(): void;
}

interface Officer {
  readonly id: string;
  readonly unitId: string;
  position: Vec3;
  heading: number;
  activity: FootOfficerState["activity"];
  pin: number;
  /** Which way the officer last stepped around an obstacle: 1 left, -1 right. */
  side: number;
}

const DEFAULTS = {
  officersPerUnit: 2,
  maxOfficers: 6,
  runSpeedMps: 4.2,
  deploySeconds: 0.35,
  deployDistanceM: 28,
  deploySpeedMps: 1.5,
  sightM: 60,
  arrestRadiusM: 2.4,
  arrestSeconds: 1.5,
  arrestMaxPaceMps: 2.2,
  pinDecaySeconds: 1.5,
  probeM: 1.8,
  maxHeightM: 8,
  arrestHeightM: 3,
} as const;

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);

function finite(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) ? value : fallback;
}

export function createFootPolice(options: FootPoliceOptions = {}): FootPoliceSystem {
  const officersPerUnit = Math.max(
    1,
    Math.floor(finite(options.officersPerUnit, DEFAULTS.officersPerUnit)),
  );
  const maxOfficers = Math.max(1, Math.floor(finite(options.maxOfficers, DEFAULTS.maxOfficers)));
  const runSpeed = Math.max(0.1, finite(options.runSpeedMps, DEFAULTS.runSpeedMps));
  const deploySeconds = Math.max(0, finite(options.deploySeconds, DEFAULTS.deploySeconds));
  const deployDistance = Math.max(0, finite(options.deployDistanceM, DEFAULTS.deployDistanceM));
  const deploySpeed = Math.max(0, finite(options.deploySpeedMps, DEFAULTS.deploySpeedMps));
  const sightM = Math.max(0, finite(options.sightM, DEFAULTS.sightM));
  const arrestRadius = Math.max(0.5, finite(options.arrestRadiusM, DEFAULTS.arrestRadiusM));
  const arrestSeconds = Math.max(0.1, finite(options.arrestSeconds, DEFAULTS.arrestSeconds));
  const arrestMaxPace = Math.max(0, finite(options.arrestMaxPaceMps, DEFAULTS.arrestMaxPaceMps));

  const officers: Officer[] = [];
  const stopped = new Map<string, number>();
  const deployed = new Set<string>();
  let counter = 0;
  let sighted = false;
  let arrest = 0;

  const eye = (position: Vec3, lift: number): Vec3 => ({
    x: position.x,
    y: position.y + lift,
    z: position.z,
  });

  function snapshot(): FootPoliceState {
    return {
      officers: officers.map((officer) => ({
        id: officer.id,
        unitId: officer.unitId,
        position: { ...officer.position },
        heading: officer.heading,
        activity: officer.activity,
        pin: officer.pin,
      })),
      sighted,
      arrest,
    };
  }

  function standDown(): FootPoliceState {
    officers.length = 0;
    stopped.clear();
    deployed.clear();
    sighted = false;
    arrest = 0;
    return snapshot();
  }

  function deploy(unit: PursuitState["units"][number], target: PursuitTarget) {
    const headingToTarget = Math.atan2(
      -(target.position.x - unit.position.x),
      -(target.position.z - unit.position.z),
    );
    const room = Math.min(officersPerUnit, maxOfficers - officers.length);
    for (let index = 0; index < room; index += 1) {
      const side = index % 2 === 0 ? 1 : -1;
      const lateral = 1.35;
      const x = unit.position.x + Math.cos(unit.heading) * side * lateral;
      const z = unit.position.z - Math.sin(unit.heading) * side * lateral;
      const y = options.groundAt?.(x, z) ?? unit.position.y;
      officers.push({
        id: `${unit.id}-officer-${++counter}`,
        unitId: unit.id,
        position: { x, y, z },
        heading: headingToTarget,
        activity: "chasing",
        pin: 0,
        side,
      });
    }
  }

  function moveOfficer(officer: Officer, target: PursuitTarget, dist: number, dt: number) {
    const desired = Math.atan2(
      -(target.position.x - officer.position.x),
      -(target.position.z - officer.position.z),
    );
    let moveHeading: number | undefined = desired;
    if (options.clearLine) {
      const from = eye(officer.position, 1);
      const probe = Math.min(DEFAULTS.probeM, Math.max(0.8, dist));
      const turns = [
        0,
        officer.side * 0.45,
        -officer.side * 0.45,
        officer.side * 0.9,
        -officer.side * 0.9,
        officer.side * 1.35,
        -officer.side * 1.35,
        officer.side * 1.8,
        -officer.side * 1.8,
      ];
      let chosen: number | undefined;
      for (const turn of turns) {
        const heading = desired + turn;
        const ahead = {
          x: officer.position.x - Math.sin(heading) * probe,
          y: from.y,
          z: officer.position.z - Math.cos(heading) * probe,
        };
        if (options.clearLine(from, ahead)) {
          chosen = heading;
          if (turn !== 0) officer.side = Math.sign(turn) || officer.side;
          break;
        }
      }
      moveHeading = chosen;
    }
    if (moveHeading === undefined) return;
    const stepLength = Math.min(runSpeed * dt, Math.max(0, dist - arrestRadius * 0.9));
    if (stepLength <= 0) return;
    const x = officer.position.x - Math.sin(moveHeading) * stepLength;
    const z = officer.position.z - Math.cos(moveHeading) * stepLength;
    const y = options.groundAt?.(x, z) ?? officer.position.y;
    officer.position = { x, y, z };
    officer.heading = moveHeading;
  }

  return {
    get state() {
      return snapshot();
    },
    update(deltaSeconds, patrol, wantedUnits, target) {
      if (!(deltaSeconds > 0)) return snapshot();
      const dt = Math.min(deltaSeconds, 0.25);
      if (!target || !(wantedUnits > 0)) return standDown();

      const activeUnits = new Set<string>();
      if (officers.length < maxOfficers) {
        for (const unit of patrol.units) {
          activeUnits.add(unit.id);
          if (deployed.has(unit.id)) continue;
          const still = Number.isFinite(unit.speedMps) && Math.abs(unit.speedMps) <= deploySpeed;
          const waited = still ? (stopped.get(unit.id) ?? 0) + dt : 0;
          stopped.set(unit.id, waited);
          if (waited < deploySeconds) continue;
          if (distance(unit.position, target.position) > deployDistance) continue;
          if (officers.length >= maxOfficers) break;
          deploy(unit, target);
          deployed.add(unit.id);
        }
      } else {
        for (const unit of patrol.units) activeUnits.add(unit.id);
      }
      for (const id of [...stopped.keys()]) if (!activeUnits.has(id)) stopped.delete(id);
      for (const id of [...deployed])
        if (!activeUnits.has(id) && !officers.some((officer) => officer.unitId === id))
          deployed.delete(id);

      const pace = Math.hypot(target.velocity.x, target.velocity.z);
      let seen = false;
      let bestPin = 0;
      for (const officer of officers) {
        const dist = distance(officer.position, target.position);
        const heightGap = Math.abs(target.position.y - officer.position.y);
        const clear = options.clearLine
          ? options.clearLine(eye(officer.position, 1), eye(target.position, 1))
          : true;
        if (dist <= sightM && heightGap <= DEFAULTS.maxHeightM && clear) seen = true;
        const headingToTarget = Math.atan2(
          -(target.position.x - officer.position.x),
          -(target.position.z - officer.position.z),
        );
        const canPin =
          dist <= arrestRadius &&
          heightGap <= DEFAULTS.arrestHeightM &&
          clear &&
          pace < arrestMaxPace;
        if (canPin) {
          officer.activity = "arresting";
          officer.heading = headingToTarget;
          officer.pin = Math.min(1, officer.pin + dt / arrestSeconds);
        } else if (dist <= arrestRadius) {
          officer.activity = pace >= arrestMaxPace ? "chasing" : "standing";
          officer.heading = headingToTarget;
          officer.pin = Math.max(0, officer.pin - dt / DEFAULTS.pinDecaySeconds);
        } else {
          officer.activity = "chasing";
          officer.heading = headingToTarget;
          moveOfficer(officer, target, dist, dt);
          officer.pin = Math.max(0, officer.pin - dt / DEFAULTS.pinDecaySeconds);
        }
        if (officer.pin > bestPin) bestPin = officer.pin;
      }
      sighted = seen;
      arrest = Math.min(1, bestPin);
      return snapshot();
    },
    dispose() {
      officers.length = 0;
      stopped.clear();
      deployed.clear();
      sighted = false;
      arrest = 0;
    },
  };
}
