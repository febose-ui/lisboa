import type { BoundsXZ, TerrainSampler, Vec3 } from "../contracts";
import { createAnalyticTerrain } from "./physics";

/** Baixa plaza datum in metres (orthometric, matching the world contract). */
export const PLAZA_HEIGHT = 8;

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic stand-in for the Baixa → Alfama climb.
 *
 * Praça do Comércio is flat at 8 m. East of the plaza the ground rises 17 m over
 * 48 m (a peak gradient of about 28°, close to the steep Alfama lanes) with a
 * shallow fall towards the Tagus and low-amplitude undulation. The function is
 * smooth and analytic, so heights, normals and slope tests are reproducible.
 */
export function baixaAlfamaHeight(x: number, z: number): number {
  const ramp = smoothstep(16, 64, x);
  const hill = 17 * ramp;
  const crossFall = -0.012 * z * ramp;
  const ripple = 0.45 * Math.sin(x * 0.07 + z * 0.13) * ramp;
  // The Tagus bank falls away south of the city grid.
  const shore = smoothstep(24, 46, z);
  return PLAZA_HEIGHT + hill + crossFall + ripple - shore * 30;
}

export interface PlayerRoutePoint {
  readonly name: string;
  readonly position: Vec3;
}

export interface PlayerFixture {
  readonly name: string;
  readonly terrain: TerrainSampler;
  readonly spawn: { readonly position: Vec3; readonly heading: number };
  readonly route: readonly PlayerRoutePoint[];
  readonly bounds: BoundsXZ;
}

/** Deterministic fixture used by the W08 tests and the demo scene. */
export function createBaixaAlfamaFixture(): PlayerFixture {
  const terrain = createAnalyticTerrain(baixaAlfamaHeight);
  const at = (x: number, z: number): Vec3 => ({ x, z, y: baixaAlfamaHeight(x, z) });
  return {
    name: "Baixa–Alfama",
    terrain,
    spawn: { position: { x: -14, y: PLAZA_HEIGHT, z: 8 }, heading: -Math.PI / 2 },
    route: [
      { name: "Praça do Comércio", position: at(-6, 10) },
      { name: "Rua Augusta", position: at(8, 8) },
      { name: "Alfama lanes", position: at(34, 6) },
      { name: "Miradouro", position: at(66, 21) },
    ],
    bounds: { minX: -40, minZ: -60, maxX: 96, maxZ: 72 },
  };
}
