import type { Vec2 } from "../contracts";
import { geoToLocal } from "../world/geo";

/**
 * What happens when a pursuit ends in custody or the player runs out of health.
 * Places are public PSP police stations and SNS hospitals mapped in
 * OpenStreetMap (ODbL); the game only uses their names and positions.
 */

export type Outcome = "detained" | "hospital";

export interface Facility {
  readonly id: string;
  readonly name: string;
  readonly position: Vec2;
}

function place(id: string, name: string, latitude: number, longitude: number): Facility {
  return { id, name, position: geoToLocal(latitude, longitude) };
}

/** PSP esquadras: node and way ids are the OSM sources. */
export const POLICE_STATIONS: readonly Facility[] = [
  place("node/2931527801", "2.ª Esquadra – Baixa Pombalina", 38.709383, -9.1361772),
  place("way/242662992", "3.ª Esquadra – Bairro Alto", 38.7133851, -9.1449195),
  place("node/4895135926", "4.ª Esquadra – Folgosa", 38.7178462, -9.1359953),
  place("node/1427356747", "30.ª Esquadra – Lapa", 38.7112325, -9.1564343),
  place("node/580906946", "24.ª Esquadra – Campo de Ourique", 38.715194, -9.1678669),
  place("node/5086308226", "22.ª Esquadra – Rato", 38.7204656, -9.1557918),
  place("way/62268284", "21.ª Esquadra – Campolide", 38.7327859, -9.1591018),
  place("node/1704810993", "28.ª Esquadra – Alcântara", 38.7044598, -9.1778424),
  place("node/1513483154", "26.ª Esquadra – Belém", 38.6973756, -9.2017364),
];

/** Public hospitals with an emergency department or main entrance on the street. */
export const HOSPITALS: readonly Facility[] = [
  place("way/97822055", "Hospital de São José", 38.7198864, -9.1388146),
  place("way/98115214", "Hospital Dona Estefânia", 38.7276313, -9.1393813),
  place("way/940457865", "Hospital de Egas Moniz", 38.6985362, -9.1884045),
  place("way/115235575", "Hospital de São Francisco Xavier", 38.7066015, -9.2185595),
];

export function nearestFacility(kind: Outcome, position: Vec2): Facility {
  const list = kind === "detained" ? POLICE_STATIONS : HOSPITALS;
  let best = list[0]!;
  let distance = Infinity;
  for (const facility of list) {
    const next = Math.hypot(facility.position.x - position.x, facility.position.z - position.z);
    if (next >= distance) continue;
    best = facility;
    distance = next;
  }
  return best;
}

/** Fine or bill, never more than the player has. */
export function outcomeCharge(kind: Outcome, moneyEur: number): number {
  const money = Math.max(0, Number.isFinite(moneyEur) ? moneyEur : 0);
  const charge = kind === "detained" ? Math.max(50, money * 0.1) : Math.max(100, money * 0.15);
  return Math.min(money, Math.round(charge));
}

export interface ArrestFrame {
  /** Current wanted level, 0 to 5. */
  readonly level: number;
  /** Ground distance to the closest police car, metres. */
  readonly nearestPoliceM: number;
  /** Speed of that car, m/s. */
  readonly policeSpeedMps: number;
  /** Ground distance to the closest able officer on foot, metres. */
  readonly nearestOfficerM?: number;
  /** Speed of that officer, m/s. */
  readonly officerSpeedMps?: number;
  readonly playerSpeedMps: number;
  readonly driving: boolean;
}

export interface ArrestState {
  /** 0 while free, 1 when the officers have the player. */
  readonly progress: number;
  readonly arrested: boolean;
}

/** Seconds a unit must hold a stopped player before they are detained. */
export const ARREST_SECONDS = 2.6;

/**
 * Police take the player into custody when a unit is alongside and both have
 * stopped. Driving off, outrunning the unit or breaking contact drains it.
 */
export function createArrestMeter() {
  let progress = 0;
  return {
    update(delta: number, frame: ArrestFrame): ArrestState {
      const carReach = frame.driving ? 5.5 : 4.5;
      const officerReach = frame.driving ? 3.4 : 2.2;
      const carHeld = frame.nearestPoliceM <= carReach && frame.policeSpeedMps < 5;
      const officerHeld =
        (frame.nearestOfficerM ?? Infinity) <= officerReach &&
        (frame.officerSpeedMps ?? Infinity) < 5;
      const held =
        frame.level > 0 &&
        (carHeld || officerHeld) &&
        frame.playerSpeedMps < (frame.driving ? 2.5 : 2.4);
      progress = held
        ? Math.min(1, progress + delta / ARREST_SECONDS)
        : Math.max(0, progress - delta / 1.4);
      const arrested = progress >= 1;
      if (arrested) progress = 0;
      return { progress: arrested ? 1 : progress, arrested };
    },
    reset() {
      progress = 0;
    },
    get progress() {
      return progress;
    },
  };
}

export interface RecoveryFrame {
  readonly health: number;
  /** Seconds since the player last took damage. */
  readonly sinceDamageS: number;
}

/** Health points restored this frame: nothing for 9 s after a hit, then 4 per second. */
export function healthRegeneration(delta: number, frame: RecoveryFrame): number {
  if (frame.health <= 0 || frame.health >= 100 || frame.sinceDamageS < 9) return 0;
  return Math.min(100 - frame.health, 4 * delta);
}

/** Injury to the driver from a vehicle impact of `severity` 0–1. */
export function crashInjury(severity: number): number {
  if (!Number.isFinite(severity) || severity < 0.12) return 0;
  return Math.round(Math.min(1, severity) * 70);
}
