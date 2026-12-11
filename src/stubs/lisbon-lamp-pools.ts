import {
  AdditiveBlending,
  DataTexture,
  InstancedMesh,
  LinearFilter,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RGBAFormat,
  Vector3,
} from "three";
import type { TerrainSampler } from "../contracts";

/**
 * Warm light pools on the ground under street lamps (R7 C5).
 *
 * Lamps glow but the renderer has no per-lamp lights, so at night the streets
 * stayed as dark as the sky. Each tile draws its pools as one instanced,
 * additive quad per lamp, tilted to the slope under it. The material is shared,
 * and the pools are hidden by day so they cost nothing then.
 */

export interface LampPoolPoint {
  readonly x: number;
  readonly z: number;
}

const SIZE = 64;

function falloffTexture() {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = ((x + 0.5) / SIZE) * 2 - 1;
      const v = ((y + 0.5) / SIZE) * 2 - 1;
      const d = Math.min(1, Math.hypot(u, v));
      // Bright core under the head, long soft tail.
      const a = Math.pow(1 - d, 2.2) * 0.85 + Math.pow(1 - d, 6) * 0.15;
      const i = (y * SIZE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

let shared:
  | { geometry: PlaneGeometry; material: MeshBasicMaterial; texture: DataTexture; users: number }
  | undefined;

function acquire() {
  if (!shared) {
    const texture = falloffTexture();
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new MeshBasicMaterial({
      color: "#ffc47e",
      map: texture,
      transparent: true,
      opacity: 0,
      blending: AdditiveBlending,
      depthWrite: false,
      visible: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -6,
    });
    shared = { geometry, material, texture, users: 0 };
  }
  shared.users++;
  return shared;
}

function release() {
  if (!shared || --shared.users > 0) return;
  shared.geometry.dispose();
  shared.material.dispose();
  shared.texture.dispose();
  shared = undefined;
}

/** Ground normal from four height samples, or straight up where unknown. */
function slopeNormal(sampler: TerrainSampler, x: number, z: number, out: Vector3) {
  const e = 1.5;
  const hx0 = sampler.getHeightAt(x - e, z);
  const hx1 = sampler.getHeightAt(x + e, z);
  const hz0 = sampler.getHeightAt(x, z - e);
  const hz1 = sampler.getHeightAt(x, z + e);
  if ([hx0, hx1, hz0, hz1].some((h) => h === undefined)) return out.set(0, 1, 0);
  return out.set(-(hx1! - hx0!) / (2 * e), 1, -(hz1! - hz0!) / (2 * e)).normalize();
}

/** Pools on a tile, or undefined when none of the points has ground. */
export function buildLampPools(
  points: readonly LampPoolPoint[],
  sampler: TerrainSampler,
  radius = 7.5,
) {
  const placed = points.flatMap((p) => {
    const y = sampler.getHeightAt(p.x, p.z);
    return y === undefined ? [] : [{ ...p, y }];
  });
  if (!placed.length) return undefined;
  const { geometry, material } = acquire();
  const mesh = new InstancedMesh(geometry, material, placed.length);
  mesh.name = "lisbon:lamp-pools";
  mesh.renderOrder = 2;
  mesh.frustumCulled = true;
  const pose = new Object3D();
  const normal = new Vector3();
  const up = new Vector3(0, 1, 0);
  const tilt = new Quaternion();
  placed.forEach(({ x, y, z }, index) => {
    slopeNormal(sampler, x, z, normal);
    tilt.setFromUnitVectors(up, normal);
    pose.position.set(x, y + 0.06, z);
    pose.quaternion.copy(tilt);
    pose.scale.set(radius * 2, 1, radius * 2);
    pose.updateMatrix();
    mesh.setMatrixAt(index, pose.matrix);
  });
  mesh.computeBoundingSphere();
  let disposed = false;
  return {
    mesh,
    count: placed.length,
    dispose() {
      if (disposed) return;
      disposed = true;
      mesh.dispose();
      release();
    },
  };
}

/** Night level from 0 (day) to 1, shared by every tile's pools. */
export function setLampPoolGlow(level: number) {
  if (!shared) return;
  const opacity = Math.max(0, Math.min(1, level)) * 0.55;
  shared.material.opacity = opacity;
  // Hidden by day: no draw calls for the pools at all.
  shared.material.visible = opacity > 0.01;
}
