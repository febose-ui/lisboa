import * as THREE from "three";
import { artGeometry, type ArtFile } from "../art/mesh";
import bus from "../art/bus.json";
import van from "../art/van.json";
import hatchback from "../art/traffic-hatchback.json";
import saloon from "../art/traffic-saloon.json";
import type { VehicleSpec } from "./specs";

/**
 * Original sculpted vehicle bodies, authored in Blender: cars come from
 * tools/blender/traffic.py, the van and bus from commercial.py. None trace a
 * real manufacturer's design.
 *
 * Coordinates follow the chassis: +X right, +Y up, forward is -Z. The ground
 * sits at `wheel.y - restLength - radius` below the chassis centre.
 */

export interface SculptedPaint {
  readonly body: THREE.Material;
  readonly roof: THREE.Material;
  readonly trim: THREE.Material;
  readonly glass: THREE.Material;
  readonly accent: THREE.Material;
  readonly headlight: THREE.Material;
  readonly taillight: THREE.Material;
  readonly chrome: THREE.Material;
  /** Dark clothing and warm skin used for visible occupants. */
  readonly occupant: THREE.Material;
  readonly skin: THREE.Material;
}

export type BodyStyle = "classic" | "hatchback" | "sedan" | "van" | "bus";

function box(
  group: THREE.Group,
  material: THREE.Material,
  size: [number, number, number],
  position: [number, number, number],
  rotationX = 0,
  across = 1,
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size, across), material);
  mesh.position.set(...position);
  mesh.rotation.x = rotationX;
  group.add(mesh);
  return mesh;
}

export interface SculptedBody {
  readonly group: THREE.Group;
  /** Separately merged passenger cabin, so occupancy can be toggled. */
  readonly cabin?: THREE.Group;
  /** Emissive lamp meshes, front then rear. */
  readonly headlights: readonly THREE.Mesh[];
  readonly taillights: readonly THREE.Mesh[];
  /** Height of the roof above the chassis centre. */
  readonly roofY: number;
}

/** Road surface under a settled chassis, relative to its centre. */
function groundLevel(spec: VehicleSpec) {
  const wheel = spec.wheels[0]!;
  return wheel.y - spec.suspension.restLength - wheel.radius;
}

export function buildSculptedBody(
  spec: VehicleSpec,
  style: BodyStyle,
  paint: SculptedPaint,
): SculptedBody {
  if (style === "van")
    return buildCommercial(spec, paint, van, 2.05, { x: -0.48, seatY: 0.84, z: -0.78 });
  if (style === "bus")
    return buildCommercial(spec, paint, bus, 3.05, { x: -0.72, seatY: 1.1, z: -4.95 });
  return buildCar(spec, paint, style !== "hatchback");
}

/**
 * Original simplified occupant: torso, head, upper arms and legs. They are
 * deliberately silhouette-like behind tinted glass, but have skin and warm
 * clothing rather than being black voids.
 */
function addOccupant(
  cabin: THREE.Group,
  paint: SculptedPaint,
  person: {
    readonly x: number;
    readonly seatY: number;
    readonly z: number;
    readonly driving: boolean;
    readonly shirt: THREE.Material;
  },
) {
  const { x, seatY, z, shirt } = person;
  box(cabin, shirt, [0.3, 0.42, 0.2], [x, seatY + 0.31, z + 0.037], -0.08);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 7), paint.skin);
  head.position.set(x, seatY + 0.64, z - 0.019);
  cabin.add(head);
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.108, 10, 5, 0, Math.PI * 2, 0, 1.65),
    paint.trim,
  );
  hair.position.set(x, seatY + 0.665, z - 0.019);
  cabin.add(hair);
  for (const side of [-1, 1]) {
    box(
      cabin,
      shirt,
      [0.07, 0.08, 0.34],
      [x + side * 0.17, seatY + 0.33, z - 0.335],
      person.driving ? 0.34 : 0.12,
    );
    box(cabin, paint.occupant, [0.11, 0.12, 0.42], [x + side * 0.08, seatY - 0.06, z - 0.39]);
  }
}

/** Dashboard, seats, a left-hand driver and passenger visible through the glazing. */
function buildCarCabin(spec: VehicleSpec, paint: SculptedPaint, sedan: boolean): THREE.Group {
  const cabin = new THREE.Group();
  cabin.name = "vehicle:cabin";
  const { x: hx, z: hz } = spec.halfExtents;
  const groundY = groundLevel(spec);
  const belt = groundY + 0.9;
  const width = hx * 2;
  // Dashboard, centre console, pedal bulkhead and two seats. Portugal drives on
  // the right, so the driver sits on the left (local −X).
  box(cabin, paint.trim, [width * 0.74, 0.14, 0.24], [0, belt - 0.015, -hz * 0.275]);
  box(cabin, paint.trim, [0.18, 0.16, hz * 0.52], [0, belt - 0.18, hz * 0.03]);
  box(cabin, paint.trim, [width * 0.68, 0.26, 0.12], [0, belt - 0.11, -hz * 0.28]);
  for (const side of [-1, 1]) {
    const x = side * hx * 0.42;
    box(cabin, paint.occupant, [0.42, 0.14, 0.46], [x, belt - 0.28, hz * 0.18]);
    box(cabin, paint.occupant, [0.42, 0.52, 0.13], [x, belt + 0.02, hz * 0.38], -0.12);
  }
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 6, 16), paint.trim);
  wheel.position.set(-hx * 0.42, belt + 0.12, -hz * 0.28);
  wheel.rotation.x = 1.05;
  cabin.add(wheel);
  for (const driving of [true, false])
    addOccupant(cabin, paint, {
      x: (driving ? -1 : 1) * hx * 0.42,
      seatY: belt - 0.28,
      z: hz * 0.18,
      driving,
      shirt: driving ? paint.occupant : paint.accent,
    });
  // Sedans have a higher rear shelf; hatchbacks keep the second row visible.
  if (sedan) box(cabin, paint.trim, [width * 0.72, 0.08, 0.28], [0, belt + 0.02, hz * 0.46]);
  else box(cabin, paint.occupant, [width * 0.66, 0.34, 0.13], [0, belt - 0.02, hz * 0.58], -0.08);
  mergeByMaterial(cabin);
  return cabin;
}

/**
 * Hang Blender art on the live paints and stand it on this chassis. Parts may
 * be named "group:paint"; `group` picks one set, and unnamed files have none.
 */
export function fitArt(
  target: THREE.Group,
  spec: VehicleSpec,
  paints: Readonly<Record<string, THREE.Material>>,
  art: ArtFile,
  options: {
    /** Size the art was authored at, when it is shared between chassis. */
    readonly authored?: { readonly halfWidth: number; readonly halfLength: number };
    readonly group?: string;
  } = {},
) {
  const { x: hx, z: hz } = spec.halfExtents;
  const { authored, group } = options;
  for (const key of Object.keys(art.parts)) {
    const [name, paint] = key.includes(":") ? key.split(":") : [undefined, key];
    if (name !== group) continue;
    const material = paints[paint!];
    if (!material) throw new Error(`No paint for vehicle part ${key}`);
    const mesh = new THREE.Mesh(artGeometry(art, key), material);
    if (authored) mesh.scale.set(hx / authored.halfWidth, 1, hz / authored.halfLength);
    mesh.position.y = groundLevel(spec);
    target.add(mesh);
  }
}

/** Batch everything except the cabin and pick out the lamp meshes. */
function finish(
  group: THREE.Group,
  cabin: THREE.Group,
  paint: SculptedPaint,
  roofY: number,
): SculptedBody {
  group.add(cabin);
  mergeByMaterial(group, new Set([cabin]));
  const lamps = (material: THREE.Material) =>
    group.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.material === material,
    );
  return {
    group,
    cabin,
    headlights: lamps(paint.headlight),
    taillights: lamps(paint.taillight),
    roofY,
  };
}

/** A Blender-authored saloon or hatchback fitted to this chassis. */
function buildCar(spec: VehicleSpec, paint: SculptedPaint, sedan: boolean): SculptedBody {
  const group = new THREE.Group();
  const art = sedan ? saloon : hatchback;
  fitArt(group, spec, { ...paint }, art, { authored: { halfWidth: 0.84, halfLength: 1.86 } });
  const crown = artGeometry(art, "roof");
  crown.computeBoundingBox();
  // Roof fittings sit a little below the crown, on the falling roof skin.
  const roofY = groundLevel(spec) + crown.boundingBox!.max.y - 0.025;
  crown.dispose();
  return finish(group, buildCarCabin(spec, paint, sedan), paint, roofY);
}

/** Delivery van or city bus from tools/blender/commercial.py. */
function buildCommercial(
  spec: VehicleSpec,
  paint: SculptedPaint,
  art: ArtFile,
  roof: number,
  driver: { readonly x: number; readonly seatY: number; readonly z: number },
): SculptedBody {
  const group = new THREE.Group();
  fitArt(group, spec, { ...paint }, art);
  const ground = groundLevel(spec);
  const cabin = new THREE.Group();
  cabin.name = "vehicle:cabin";
  addOccupant(cabin, paint, {
    x: driver.x,
    seatY: ground + driver.seatY,
    z: driver.z,
    driving: true,
    shirt: paint.accent,
  });
  mergeByMaterial(cabin);
  return finish(group, cabin, paint, ground + roof);
}

/**
 * Bake a group's direct and nested meshes into one mesh per material. Keeps a
 * sculpted body to a handful of draws instead of one per part.
 */
export function mergeByMaterial(group: THREE.Group, skip?: ReadonlySet<THREE.Object3D>): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    for (let parent: THREE.Object3D | null = object; parent; parent = parent.parent)
      if (skip?.has(parent)) return;
    meshes.push(object);
  });
  for (const mesh of meshes) {
    const baked = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(baked.attributes)) {
      if (name === "uv" && (mesh.material as THREE.Material).userData.tailLens) continue;
      if (name !== "position" && name !== "normal") baked.deleteAttribute(name);
    }
    baked.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, mesh.matrixWorld));
    const list = buckets.get(mesh.material as THREE.Material) ?? [];
    list.push(baked);
    buckets.set(mesh.material as THREE.Material, list);
    mesh.geometry.dispose();
    mesh.removeFromParent();
  }
  for (const child of [...group.children]) {
    if (child.children.length === 0 && !(child instanceof THREE.Mesh)) child.removeFromParent();
  }
  for (const [material, geometries] of buckets) {
    const merged = concatenate(geometries);
    for (const geometry of geometries) geometry.dispose();
    merged.computeBoundingSphere();
    group.add(new THREE.Mesh(merged, material));
  }
}

/** Join non-indexed position/normal geometries into one buffer. */
function concatenate(geometries: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const geometry of geometries) count += geometry.getAttribute("position").count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const textured = geometries.every((geometry) => geometry.getAttribute("uv"));
  const uvs = textured ? new Float32Array(count * 2) : undefined;
  let offset = 0;
  for (const geometry of geometries) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < position.count; i++) {
      positions.set([position.getX(i), position.getY(i), position.getZ(i)], (offset + i) * 3);
      if (normal) normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], (offset + i) * 3);
      if (uvs && uv) uvs.set([uv.getX(i), uv.getY(i)], (offset + i) * 2);
    }
    offset += position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  if (uvs) merged.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return merged;
}
