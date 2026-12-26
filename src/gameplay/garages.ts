import type { Vec2 } from "../contracts";

/**
 * Back-street repaint garages (R7 C10): an original take on losing the heat.
 * Drive the car through a garage's door while no patrol can see you, wait
 * while the crew repaints it, and the description the police are working from
 * no longer matches: heat clears, the car changes colour and the work costs
 * money. Fictional businesses with invented names.
 */

export interface Garage {
  readonly id: string;
  readonly name: string;
  /** Centre of the doorway at street level. */
  readonly door: Vec2;
  /** Facing out of the door into the street, radians (0 faces −Z). */
  readonly heading: number;
  /**
   * Where a car waits for the crew: the near lane in front of the door. Defaults
   * to 3 m out from the door.
   */
  readonly bay?: Vec2;
  readonly costEur: number;
}

/**
 * Where the city's repaint garages are, before their doors are fitted to a
 * façade (within 90 m of the anchor). Missions point here.
 */
export const GARAGE_ANCHORS = {
  "oficina-alfama": { x: 700, y: 0, z: -330 },
  "oficina-santos": { x: -1150, y: 0, z: -40 },
  "oficina-mouraria": { x: 60, y: 0, z: -800 },
} as const;

export interface GarageFrame {
  readonly position: Vec2;
  readonly driving: boolean;
  readonly speedMps: number;
  readonly observed: boolean;
  readonly wantedLevel: number;
  readonly moneyEur: number;
  /** The car has dents, flat tyres or bullet holes worth fixing. */
  readonly damaged?: boolean;
}

export type GarageEvent =
  | { readonly kind: "none" }
  | { readonly kind: "hint"; readonly garage: Garage; readonly reason: GarageHint }
  | { readonly kind: "working"; readonly garage: Garage; readonly progress: number }
  | {
      readonly kind: "resprayed";
      readonly garage: Garage;
      readonly colour: number;
      readonly costEur: number;
    }
  | { readonly kind: "repaired"; readonly garage: Garage; readonly costEur: number };

/** Putting a car right without new paint costs this share of a repaint. */
const REPAIR_SHARE = 0.4;
export const repairCost = (garage: Pick<Garage, "costEur">) =>
  Math.round(garage.costEur * REPAIR_SHARE);

export type GarageHint = "watched" | "money" | "clean" | "slow";

/** Paint the crew has on the shelf: original flat colours, none of them police livery. */
export const RESPRAY_COLOURS = [
  0x7a2e2a, 0x2f5d50, 0x384a6b, 0xc9b27c, 0x5b5f63, 0x8c5a2b, 0x2d2f33, 0xd8d3c4,
] as const;

const DOOR_RADIUS_M = 5;
/** Minimum summed RGB difference (0–765) for a repaint to read as a new car. */
const DISTINCT_PAINT = 150;

function paintDistance(a: number, b: number) {
  let sum = 0;
  for (const shift of [16, 8, 0]) sum += Math.abs(((a >> shift) & 255) - ((b >> shift) & 255));
  return sum;
}

/** A shelf colour clearly different from `current`, rotating with `seed`. */
export function pickRespray(seed: number, current?: number): number {
  const n = RESPRAY_COLOURS.length;
  for (let i = 0; i < n; i++) {
    const colour: number = RESPRAY_COLOURS[(seed + i) % n]!;
    if (current === undefined || paintDistance(colour, current) >= DISTINCT_PAINT) return colour;
  }
  return RESPRAY_COLOURS[seed % n]!;
}
const LEAVE_RADIUS_M = 14;
export const RESPRAY_SECONDS = 2.5;

/** `garages` may be a getter, for doors that are fitted as the city streams in. */
/** The waiting spot in front of a garage's door. */
export function garageBay(garage: Garage): Vec2 {
  return (
    garage.bay ?? {
      x: garage.door.x - Math.sin(garage.heading) * 3,
      z: garage.door.z - Math.cos(garage.heading) * 3,
    }
  );
}

export function createGarageService(garages: readonly Garage[] | (() => readonly Garage[])) {
  const list = typeof garages === "function" ? garages : () => garages;
  let working: Garage | undefined;
  let progress = 0;
  let done: Garage | undefined;
  let jobs = 0;

  function nearest(point: Vec2, radius: number) {
    let best: Garage | undefined;
    let bestDistance = radius;
    for (const garage of list()) {
      const bay = garageBay(garage);
      const distance = Math.hypot(bay.x - point.x, bay.z - point.z);
      if (distance < bestDistance) {
        best = garage;
        bestDistance = distance;
      }
    }
    return best;
  }

  return {
    get garages() {
      return list();
    },
    get jobs() {
      return jobs;
    },
    nearest,
    update(deltaSeconds: number, frame: GarageFrame, currentColour?: number): GarageEvent {
      if (done) {
        // One job per visit: drive out before the next.
        const bay = garageBay(done);
        const away = Math.hypot(bay.x - frame.position.x, bay.z - frame.position.z);
        if (away > LEAVE_RADIUS_M) done = undefined;
        return { kind: "none" };
      }
      const garage = frame.driving ? nearest(frame.position, DOOR_RADIUS_M) : undefined;
      if (!garage) {
        working = undefined;
        progress = 0;
        return { kind: "none" };
      }
      const hint = (reason: GarageHint): GarageEvent => {
        working = undefined;
        progress = 0;
        return { kind: "hint", garage, reason };
      };
      const repairOnly = frame.wantedLevel <= 0;
      if (repairOnly && !frame.damaged) return hint("clean");
      if (frame.observed && !repairOnly) return hint("watched");
      const costEur = repairOnly ? repairCost(garage) : garage.costEur;
      if (frame.moneyEur < costEur) return hint("money");
      if (Math.abs(frame.speedMps) > 2.5) return hint("slow");
      if (working !== garage) {
        working = garage;
        progress = 0;
      }
      progress += Math.max(0, deltaSeconds);
      if (progress < RESPRAY_SECONDS)
        return { kind: "working", garage, progress: progress / RESPRAY_SECONDS };
      working = undefined;
      progress = 0;
      done = garage;
      jobs++;
      if (repairOnly) return { kind: "repaired", garage, costEur };
      const colour = pickRespray(jobs * 3 + garage.id.length, currentColour);
      return { kind: "resprayed", garage, colour, costEur: garage.costEur };
    },
  };
}

export type GarageService = ReturnType<typeof createGarageService>;
