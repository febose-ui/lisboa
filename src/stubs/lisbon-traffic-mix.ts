import type { VehicleType } from "../contracts";

/**
 * Lisbon's street mix by district and hour (R7 C9).
 *
 * Tuk-tuks work the sightseeing districts by day, delivery scooters swarm at
 * lunch and dinner, taxis take over the night and buses stay off Alfama's
 * lanes. Weights, not shares: each call rolls once against their total.
 */

const TOURIST = new Set(["alfama", "castelo", "graca", "mouraria", "baixa", "chiado", "belem"]);
const NARROW = new Set(["alfama", "castelo", "mouraria", "bica", "bairro-alto"]);
const PARKLAND = new Set(["monsanto", "almada"]);

const ORDER: readonly VehicleType[] = [
  "hatchback",
  "taxi",
  "van",
  "motorbike",
  "tuktuk",
  "bus",
  "police",
];

/**
 * Streets the city's buses really run along in the playable centre: the
 * riverside avenues, the Baixa grid's bus streets, Rossio, the Avenida, the
 * Almirante Reis axis and the Belém riverfront (R7 C9).
 */
export const BUS_STREETS: ReadonlySet<string> = new Set([
  "Avenida Vinte e Quatro de Julho",
  "Avenida 24 de Julho",
  "Avenida Infante Dom Henrique",
  "Avenida Infante D. Henrique",
  "Avenida da Ribeira das Naus",
  "Rua do Arsenal",
  "Rua da Alfândega",
  "Praça do Comércio",
  "Praça do Município",
  "Cais do Sodré",
  "Praça do Duque da Terceira",
  "Praça Dom João da Câmara",
  "Rua Cais de Santarém",
  "Rua Áurea",
  "Rua da Prata",
  "Rua dos Fanqueiros",
  "Praça da Figueira",
  "Praça Dom Pedro IV",
  "Praça dos Restauradores",
  "Avenida da Liberdade",
  "Rua da Palma",
  "Avenida Almirante Reis",
  "Praça Martim Moniz",
  "Rua de São Paulo",
  "Rua da Misericórdia",
  "Rua do Loreto",
  "Calçada do Combro",
  "Avenida da Índia",
  "Avenida de Brasília",
  "Rua da Junqueira",
  "Calçada da Estrela",
  "Avenida Dom Carlos I",
]);

/** Whether a street is on a bus route. */
export function onBusRoute(name: string | undefined) {
  return name !== undefined && BUS_STREETS.has(name);
}

/** How strongly a vehicle of `type` prefers to turn into a street called `name`. */
export function lisbonRouteWeight(type: VehicleType, name: string | undefined) {
  if (type !== "bus") return 1;
  return onBusRoute(name) ? 6 : 0;
}

export function lisbonTrafficWeights(
  district: string,
  hour: number,
  busRoute = false,
): Readonly<Record<VehicleType, number>> {
  const h = ((hour % 24) + 24) % 24;
  const night = h < 6 || h >= 23;
  const meals = (h >= 11.5 && h < 14.5) || (h >= 19 && h < 22.5);
  const sightseeing = h >= 9 && h < 20;
  const weights: Record<VehicleType, number> = {
    hatchback: 30,
    taxi: night ? 22 : 12,
    van: night ? 3 : 10,
    motorbike: 7 + (meals ? 11 : 0),
    tuktuk: TOURIST.has(district) ? (sightseeing ? 11 : night ? 0 : 2) : 0,
    // Buses only start on their routes, where they are a real share of traffic.
    bus: busRoute ? (night ? 3 : 12) : 0,
    police: 4,
  };
  if (NARROW.has(district)) {
    weights.bus = 0;
    weights.van = Math.min(weights.van, 4);
  }
  if (PARKLAND.has(district)) {
    weights.tuktuk = 0;
    weights.motorbike = Math.min(weights.motorbike, 4);
  }
  return weights;
}

/** The type a uniform `roll` in [0, 1) lands on. */
export function lisbonTrafficType(
  district: string,
  hour: number,
  roll: number,
  busRoute = false,
): VehicleType {
  const weights = lisbonTrafficWeights(district, hour, busRoute);
  const total = ORDER.reduce((sum, type) => sum + weights[type], 0);
  let left = Math.min(0.999999, Math.max(0, roll)) * total;
  for (const type of ORDER) {
    left -= weights[type];
    if (left < 0) return type;
  }
  return "hatchback";
}

const JACKETS = [0x2b2d31, 0x3e5872, 0x55603f, 0x7d2f33, 0x8a8f94, 0x2f5a57, 0xcdbb9a];
const HELMETS = [0xe7e3da, 0x1f2a3a, 0xc9a227, 0x4a4f55, 0xb46a55];

function hash(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Rider look and delivery box for a two- or three-wheeler, stable per vehicle id. */
export function riderFor(id: string, type: VehicleType, hour: number) {
  if (type !== "motorbike" && type !== "tuktuk") return {};
  const h = hash(id);
  const h24 = ((hour % 24) + 24) % 24;
  const meals = (h24 >= 11.5 && h24 < 14.5) || (h24 >= 19 && h24 < 22.5);
  return {
    rider: { jacket: JACKETS[h % JACKETS.length]!, helmet: HELMETS[(h >>> 8) % HELMETS.length]! },
    cargo: type === "motorbike" && (h >>> 16) % 10 < (meals ? 8 : 4),
  };
}
