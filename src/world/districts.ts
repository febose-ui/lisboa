import type { Vec2 } from "../contracts";

/**
 * Lisbon bairros as weighted points (game X/Z from their WGS84 centres). The
 * nearest weighted centre names the district; each district also sets how
 * often a facade is tiled in azulejos and how much its plaster leans toward
 * lime white, so Alfama reads tiled and whitewashed while the Baixa stays
 * Pombaline ochre. `DISTRICT_GLSL` mirrors the table for the facade shader.
 */
export interface District {
  readonly id: string;
  readonly name: string;
  readonly centre: Vec2;
  /** Influence radius in metres; larger districts win more ground. */
  readonly radius: number;
  /** Share of unpainted facades clad in azulejos (0–1). */
  readonly tiles: number;
  /** 0 keeps the authored plaster palette, 1 whitewashes it. */
  readonly whitewash: number;
}

export const DISTRICTS: readonly District[] = [
  {
    id: "alfama",
    name: "Alfama",
    centre: { x: 565, z: -430 },
    radius: 330,
    tiles: 0.24,
    whitewash: 0.35,
  },
  {
    id: "mouraria",
    name: "Mouraria",
    centre: { x: 87, z: -875 },
    radius: 260,
    tiles: 0.2,
    whitewash: 0.25,
  },
  {
    id: "graca",
    name: "Graça",
    centre: { x: 479, z: -1096 },
    radius: 300,
    tiles: 0.18,
    whitewash: 0.2,
  },
  {
    id: "castelo",
    name: "Castelo",
    centre: { x: 264, z: -694 },
    radius: 140,
    tiles: 0.16,
    whitewash: 0.4,
  },
  {
    id: "baixa",
    name: "Baixa",
    centre: { x: -87, z: -320 },
    radius: 330,
    tiles: 0.04,
    whitewash: 0,
  },
  {
    id: "chiado",
    name: "Chiado",
    centre: { x: -479, z: -321 },
    radius: 190,
    tiles: 0.08,
    whitewash: 0.05,
  },
  {
    id: "bairro-alto",
    name: "Bairro Alto",
    centre: { x: -782, z: -599 },
    radius: 270,
    tiles: 0.16,
    whitewash: 0.15,
  },
  {
    id: "principe-real",
    name: "Príncipe Real",
    centre: { x: -999, z: -1043 },
    radius: 280,
    tiles: 0.14,
    whitewash: 0.1,
  },
  {
    id: "cais-do-sodre",
    name: "Cais do Sodré",
    centre: { x: -740, z: 123 },
    radius: 260,
    tiles: 0.08,
    whitewash: 0.05,
  },
  {
    id: "bica",
    name: "Bica",
    centre: { x: -957, z: -155 },
    radius: 200,
    tiles: 0.18,
    whitewash: 0.2,
  },
  {
    id: "santos",
    name: "Santos",
    centre: { x: -1697, z: 121 },
    radius: 330,
    tiles: 0.12,
    whitewash: 0.1,
  },
  {
    id: "lapa",
    name: "Lapa",
    centre: { x: -2044, z: -46 },
    radius: 400,
    tiles: 0.12,
    whitewash: 0.15,
  },
  {
    id: "estrela",
    name: "Estrela",
    centre: { x: -2043, z: -656 },
    radius: 420,
    tiles: 0.14,
    whitewash: 0.1,
  },
  {
    id: "campo-de-ourique",
    name: "Campo de Ourique",
    centre: { x: -2607, z: -1046 },
    radius: 520,
    tiles: 0.12,
    whitewash: 0.05,
  },
  {
    id: "rato",
    name: "Rato",
    centre: { x: -1607, z: -1377 },
    radius: 380,
    tiles: 0.1,
    whitewash: 0.05,
  },
  {
    id: "avenida",
    name: "Avenida da Liberdade",
    centre: { x: -738, z: -1375 },
    radius: 360,
    tiles: 0.06,
    whitewash: 0.1,
  },
  {
    id: "marques",
    name: "Marquês de Pombal",
    centre: { x: -1172, z: -1931 },
    radius: 420,
    tiles: 0.05,
    whitewash: 0.1,
  },
  {
    id: "intendente",
    name: "Intendente",
    centre: { x: 132, z: -1596 },
    radius: 380,
    tiles: 0.18,
    whitewash: 0.1,
  },
  {
    id: "penha-de-franca",
    name: "Penha de França",
    centre: { x: 480, z: -2150 },
    radius: 520,
    tiles: 0.12,
    whitewash: 0.1,
  },
  {
    id: "santa-apolonia",
    name: "Santa Apolónia",
    centre: { x: 1174, z: -707 },
    radius: 420,
    tiles: 0.1,
    whitewash: 0.15,
  },
  {
    id: "alcantara",
    name: "Alcântara",
    centre: { x: -3523, z: 284 },
    radius: 1000,
    tiles: 0.06,
    whitewash: 0.1,
  },
  {
    id: "ajuda",
    name: "Ajuda",
    centre: { x: -5348, z: 59 },
    radius: 700,
    tiles: 0.08,
    whitewash: 0.3,
  },
  {
    id: "belem",
    name: "Belém",
    centre: { x: -6046, z: 1111 },
    radius: 900,
    tiles: 0.04,
    whitewash: 0.6,
  },
  {
    id: "restelo",
    name: "Restelo",
    centre: { x: -6393, z: 500 },
    radius: 600,
    tiles: 0.04,
    whitewash: 0.55,
  },
  {
    id: "monsanto",
    name: "Monsanto",
    centre: { x: -4648, z: -2048 },
    radius: 1500,
    tiles: 0.04,
    whitewash: 0.2,
  },
  {
    id: "almada",
    name: "Almada",
    centre: { x: -1614, z: 2507 },
    // Kept south of the river: a larger radius claimed the Santos waterfront.
    radius: 900,
    tiles: 0.1,
    whitewash: 0.3,
  },
];

const FALLBACK: District = {
  id: "lisboa",
  name: "Lisboa",
  centre: { x: 0, z: 0 },
  radius: 1,
  tiles: 0.08,
  whitewash: 0.1,
};

/** Weighted distance: inside its radius a district scores below 1. */
const score = (d: District, p: Vec2) => Math.hypot(p.x - d.centre.x, p.z - d.centre.z) / d.radius;

/** The district at `p`, or "Lisboa" when nothing is within 1.6 radii. */
export function districtAt(p: Vec2): District {
  let best: District | undefined;
  let bestScore = 1.6;
  for (const d of DISTRICTS) {
    const s = score(d, p);
    if (s < bestScore) {
      bestScore = s;
      best = d;
    }
  }
  return best ?? FALLBACK;
}

/**
 * GLSL for the facade shader: `lisbonDistrict(xz)` returns (tiles, whitewash)
 * of the district at a world position, matching `districtAt`.
 */
export const DISTRICT_GLSL = /* glsl */ `
  vec2 lisbonDistrict(vec2 p) {
    float bestScore = 1.6;
    vec2 style = vec2(${FALLBACK.tiles.toFixed(3)}, ${FALLBACK.whitewash.toFixed(3)});
    ${DISTRICTS.map(
      (d) =>
        `{ float s = length(p - vec2(${d.centre.x.toFixed(1)}, ${d.centre.z.toFixed(1)})) / ${d.radius.toFixed(1)};
      if (s < bestScore) { bestScore = s; style = vec2(${d.tiles.toFixed(3)}, ${d.whitewash.toFixed(3)}); } }`,
    ).join("\n    ")}
    return style;
  }
`;
