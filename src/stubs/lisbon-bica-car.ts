import {
  Box3,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LOD,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from "three";
import { bakeSurfaces } from "../assets/surfaces";
import type { Vec2 } from "../contracts";

/** Metres between the rail centres on the real line. */
const GAUGE = 0.9;
/** Beyond this the car is one small mesh with dark windows. */
const FAR_METRES = 55;
/** Rail tops stand this far above the paving. */
export const RAIL_TOP = 0.02;
/** The square is level. The car waits this far down the line, where the hill begins. */
export const HILL_START = 8;

type Slot = "painted" | "metal" | "glass" | "lamp";

const METALS = new Set(["chrome", "steel", "brass"]);

function slotOf(name: string): Slot {
  if (name === "glass") return "glass";
  if (name === "headlight") return "lamp";
  return METALS.has(name) ? "metal" : "painted";
}

type SculptedKit = { readonly template: Group; readonly owned: { dispose(): void }[] };
/** Baked parts of a Blender model, shared by every car of that model. */
const kits = new WeakMap<Object3D, Map<string, SculptedKit>>();

/**
 * Bakes one part of a sculpt into its shading slots, once per model: every
 * funicular car built from it shares the geometry and materials.
 */
function kitFor(
  part: Object3D,
  key: string,
  upright: boolean,
  slots: (material: string) => Slot,
): SculptedKit {
  let byKey = kits.get(part);
  if (!byKey) kits.set(part, (byKey = new Map()));
  const cached = byKey.get(key);
  if (cached) return cached;
  const source = upright ? part.clone(true) : part;
  if (upright) {
    source.position.set(0, 0, 0);
    source.rotation.set(0, 0, 0);
  }
  const template = new Group();
  const owned: { dispose(): void }[] = [];
  for (const [slot, { geometry }] of bakeSurfaces(source, (material) => ({
    slot: slots(material),
  }))) {
    const glass = slot === "glass";
    const material = new MeshStandardMaterial({
      vertexColors: true,
      roughness: glass ? 0.08 : slot === "metal" ? 0.35 : 0.5,
      metalness: slot === "metal" ? 0.7 : 0,
      transparent: glass,
      opacity: glass ? 0.45 : 1,
    });
    // The headlamps and the cabin lights burn all day, as on the real cars.
    if (slot === "lamp") material.emissive.set(0xffe2ad).multiplyScalar(1.1);
    const mesh = new Mesh(geometry, material);
    mesh.name = `bica:${slot}`;
    mesh.castShadow = !glass;
    mesh.receiveShadow = true;
    template.add(mesh);
    owned.push(geometry, material);
  }
  const kit = { template, owned };
  byKey.set(key, kit);
  return kit;
}

function releaseKits(parts: readonly (Object3D | undefined)[]) {
  for (const part of parts) {
    if (!part) continue;
    const byKey = kits.get(part);
    if (!byKey) continue;
    for (const { owned } of byKey.values()) for (const item of owned) item.dispose();
    kits.delete(part);
  }
}

export interface BicaCar {
  readonly object: Object3D;
  /** Stands the cabins upright on a frame pitched by `pitch` (nose down is negative). */
  level(pitch: number): void;
  /** Frees the baked geometry, once no car of this model is left. */
  dispose(): void;
}

/** The steps between cabins close up on the flat and open on the steepest street. */
const MAX_LEAN = 0.31;

/**
 * The stepped car from tools/blender/funicular.py. Its -Z end is the downhill
 * one, and must stay so: a funicular never turns round.
 */
export function sculptedBicaCar(root: Object3D, name = "bica"): BicaCar {
  const frame = root.getObjectByName(name);
  if (!frame) throw new Error(`The ${name} model has no frame`);
  const parts: Object3D[] = [frame];
  const near = kitFor(frame, "frame", false, slotOf).template.clone(true);
  const cabins = [0, 1, 2].flatMap((index) => {
    const part = root.getObjectByName(`${name}-cabin-${index}`);
    if (!part) return [];
    parts.push(part);
    // Bake around the cabin's own floor centre, which it turns about.
    const cabin = kitFor(part, `cabin-${index}`, true, (material) =>
      METALS.has(material) ? "painted" : slotOf(material),
    ).template.clone(true);
    cabin.position.copy(part.position);
    cabin.rotation.copy(part.rotation);
    near.add(cabin);
    return [cabin];
  });
  const object = new LOD();
  object.addLevel(near, 0);
  const far = root.getObjectByName(`${name}-far`);
  if (far) {
    parts.push(far);
    object.addLevel(
      kitFor(far, "far", false, () => "painted").template.clone(true),
      FAR_METRES,
      0.06,
    );
  }
  return {
    object,
    level(pitch) {
      for (const cabin of cabins) cabin.rotation.x = Math.max(0, Math.min(MAX_LEAN, -pitch));
    },
    dispose() {
      releaseKits(parts);
    },
  };
}

/** Yaw that keeps the downhill end downhill. `direction` is 1 on the way down. */
export function bicaCarYaw(heading: number, direction: 1 | -1): number {
  return direction === 1 ? heading : heading + Math.PI;
}

export type HeightAt = (x: number, z: number) => number | undefined;

/** Street meshes that reach the line, and a key that changes when any is replaced. */
export function pavingNear(scene: Object3D, line: readonly Vec2[]) {
  const area = new Box3();
  for (const { x, z } of line) area.expandByPoint(new Vector3(x, 0, z));
  area.expandByScalar(4);
  area.min.y = -Infinity;
  area.max.y = Infinity;
  const meshes: Mesh[] = [];
  const box = new Box3();
  scene.traverse((object) => {
    if (!(object instanceof Mesh) || object.name !== "road-surface") return;
    const geometry = object.geometry as BufferGeometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    object.updateWorldMatrix(true, false);
    if (box.copy(geometry.boundingBox!).applyMatrix4(object.matrixWorld).intersectsBox(area))
      meshes.push(object);
  });
  return { meshes, key: meshes.map(({ geometry }) => geometry.uuid).join() };
}

/**
 * Height of the paving beside the line. The street is laid up to 0.3 m over the
 * terrain where the hill is uneven, so a car set on the terrain sinks into it.
 */
export function pavingHeight(
  meshes: readonly Mesh[],
  line: readonly Vec2[],
  terrain: HeightAt,
): HeightAt {
  const cell = 2;
  const key = (x: number, z: number) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  const wanted = new Set<string>();
  for (let index = 1; index < line.length; index++) {
    const a = line[index - 1]!;
    const b = line[index]!;
    const count = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
    for (let part = 0; part <= count; part++) {
      const x = a.x + ((b.x - a.x) * part) / count;
      const z = a.z + ((b.z - a.z) * part) / count;
      for (const dx of [-cell, 0, cell])
        for (const dz of [-cell, 0, cell]) wanted.add(key(x + dx, z + dz));
    }
  }
  const triangles = new Map<string, number[][]>();
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  for (const { geometry, matrixWorld } of meshes) {
    const at = geometry.getAttribute("position");
    const index = geometry.getIndex();
    const total = index?.count ?? at.count;
    for (let first = 0; first < total; first += 3) {
      corners.forEach((corner, k) =>
        corner
          .fromBufferAttribute(at, index ? index.getX(first + k) : first + k)
          .applyMatrix4(matrixWorld),
      );
      const [a, b, c] = corners as [Vector3, Vector3, Vector3];
      const flat = [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z];
      const x1 = Math.max(a.x, b.x, c.x);
      const z1 = Math.max(a.z, b.z, c.z);
      for (let x = Math.floor(Math.min(a.x, b.x, c.x) / cell) * cell; x <= x1; x += cell) {
        for (let z = Math.floor(Math.min(a.z, b.z, c.z) / cell) * cell; z <= z1; z += cell) {
          const name = key(x, z);
          if (!wanted.has(name)) continue;
          const list = triangles.get(name);
          if (list) list.push(flat);
          else triangles.set(name, [flat]);
        }
      }
    }
  }
  return (x, z) => {
    let height = terrain(x, z);
    for (const t of triangles.get(key(x, z)) ?? []) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = t as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const area = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(area) < 1e-9) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / area;
      const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / area;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      height = Math.max(height ?? -Infinity, u * ay + v * by + (1 - u - v) * cy);
    }
    return height;
  };
}

interface Strip {
  readonly centre: number;
  readonly half: number;
  readonly lift: number;
  readonly color: readonly [number, number, number];
}

const STEEL = [0.32, 0.31, 0.3] as const;
const SLOT = [0.02, 0.02, 0.02] as const;
const STRIPS: readonly Strip[] = [-1, 1].flatMap((side): Strip[] => [
  { centre: (side * GAUGE) / 2, half: 0.035, lift: RAIL_TOP, color: STEEL },
  { centre: side * (GAUGE / 2 - 0.06), half: 0.025, lift: RAIL_TOP - 0.006, color: SLOT },
]);
/** The cable runs in a slot between the rails. */
const CABLE: readonly Strip[] = [
  { centre: -0.045, half: 0.025, lift: RAIL_TOP - 0.004, color: STEEL },
  { centre: 0, half: 0.02, lift: RAIL_TOP - 0.006, color: SLOT },
  { centre: 0.045, half: 0.025, lift: RAIL_TOP - 0.004, color: STEEL },
];

/**
 * Street rails and the cable slot along the mapped alignment, as one mesh.
 * Returns undefined while any ground under the line is still missing.
 */
export function bicaTrackGeometry(
  line: readonly Vec2[],
  heightAt: HeightAt,
  step = 0.5,
): BufferGeometry | undefined {
  const samples: { x: number; z: number; rightX: number; rightZ: number }[] = [];
  for (let index = 1; index < line.length; index++) {
    const a = line[index - 1]!;
    const b = line[index]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 1e-3) continue;
    const count = Math.max(1, Math.ceil(length / step));
    const rightX = -(b.z - a.z) / length;
    const rightZ = (b.x - a.x) / length;
    for (let part = samples.length ? 1 : 0; part <= count; part++) {
      const t = part / count;
      samples.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, rightX, rightZ });
    }
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (const { centre, half, lift, color } of [...STRIPS, ...CABLE]) {
    const base = positions.length / 3;
    for (const [row, { x, z, rightX, rightZ }] of samples.entries()) {
      for (const offset of [centre - half, centre + half]) {
        const px = x + rightX * offset;
        const pz = z + rightZ * offset;
        const ground = heightAt(px, pz);
        if (ground === undefined) return undefined;
        positions.push(px, ground + lift, pz);
        normals.push(0, 1, 0);
        colors.push(...color);
      }
      if (row === 0) continue;
      const k = base + row * 2;
      indices.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

export function bicaTrack(geometry: BufferGeometry): Mesh {
  const track = new Mesh(
    geometry,
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.42,
      metalness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  track.name = "bica:track";
  track.receiveShadow = true;
  return track;
}
