import * as THREE from "three";
import { artGeometry } from "../art/mesh";
import hatchback from "../art/traffic-hatchback.json";
import saloon from "../art/traffic-saloon.json";
import type { VehicleSpec } from "./specs";

/**
 * Original sculpted vehicle bodies. Cars use Blender-authored shells from
 * tools/blender/traffic.py. Vans and buses are side profiles extruded across
 * the width, with bevelled edges and wheel arches cut into the sill. All
 * shapes are authored for LISBOA; none trace a real manufacturer's design.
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

type Point = readonly [z: number, y: number];

interface Arch {
  readonly z: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Extrude a closed side profile. `top` runs from the front sill over the roof
 * to the rear sill in chassis (z, y); the sill line between them is cut by
 * `arches`. Returns geometry centred on x = 0.
 */
export function extrudeSideProfile(
  top: readonly Point[],
  sillY: number,
  arches: readonly Arch[],
  width: number,
  bevel = 0.06,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const first = top[0]!;
  // Shape x is -z, so the front of the car sits at +x in profile space.
  shape.moveTo(-first[0], first[1]);
  for (const [z, y] of top.slice(1)) shape.lineTo(-z, y);
  const rearZ = top[top.length - 1]![0];
  shape.lineTo(-rearZ, sillY);
  const ordered = [...arches].sort((a, b) => b.z - a.z);
  for (const arch of ordered) {
    const cx = -arch.z;
    shape.lineTo(cx - arch.radius, sillY);
    shape.lineTo(cx - arch.radius, arch.y);
    shape.absarc(cx, arch.y, arch.radius, Math.PI, 0, true);
    shape.lineTo(cx + arch.radius, sillY);
  }
  shape.lineTo(-first[0], sillY);
  shape.closePath();
  const depth = Math.max(0.01, width - bevel * 2);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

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

function profileMesh(
  group: THREE.Group,
  material: THREE.Material,
  top: readonly Point[],
  sillY: number,
  arches: readonly Arch[],
  width: number,
  bevel?: number,
) {
  const mesh = new THREE.Mesh(extrudeSideProfile(top, sillY, arches, width, bevel), material);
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

/** Ground clearance frame shared by all body styles. */
function frame(spec: VehicleSpec) {
  const wheel = spec.wheels[0]!;
  const wheelY = wheel.y - spec.suspension.restLength;
  const groundY = wheelY - wheel.radius;
  const front = Math.min(...spec.wheels.map((w) => w.z));
  const rear = Math.max(...spec.wheels.map((w) => w.z));
  const arches = [front, rear].map((z) => ({ z, y: wheelY, radius: wheel.radius + 0.05 }));
  return { wheelY, groundY, arches, radius: wheel.radius };
}

export function buildSculptedBody(
  spec: VehicleSpec,
  style: BodyStyle,
  paint: SculptedPaint,
): SculptedBody {
  if (style === "van") return buildVan(spec, paint);
  if (style === "bus") return buildBus(spec, paint);
  return buildCar(spec, paint, style !== "hatchback");
}

/** Dashboard, seats, a left-hand driver and passenger visible through the glazing. */
function buildCarCabin(spec: VehicleSpec, paint: SculptedPaint, sedan: boolean): THREE.Group {
  const cabin = new THREE.Group();
  cabin.name = "vehicle:cabin";
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY } = frame(spec);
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
  // Original simplified occupants: torso, head, upper arms and legs. They are
  // deliberately silhouette-like behind tinted glass, but have skin and warm
  // clothing rather than being black voids.
  const people = [
    { x: -hx * 0.42, driver: true, shirt: paint.occupant },
    { x: hx * 0.42, driver: false, shirt: paint.accent },
  ];
  for (const person of people) {
    box(cabin, person.shirt, [0.3, 0.42, 0.2], [person.x, belt + 0.03, hz * 0.2], -0.08);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 7), paint.skin);
    head.position.set(person.x, belt + 0.36, hz * 0.17);
    cabin.add(head);
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.108, 10, 5, 0, Math.PI * 2, 0, 1.65),
      paint.trim,
    );
    hair.position.set(person.x, belt + 0.385, hz * 0.17);
    cabin.add(hair);
    for (const side of [-1, 1]) {
      box(
        cabin,
        person.shirt,
        [0.07, 0.08, 0.34],
        [person.x + side * 0.17, belt + 0.05, hz * 0.0],
        person.driver ? 0.34 : 0.12,
      );
      box(
        cabin,
        paint.occupant,
        [0.11, 0.12, 0.42],
        [person.x + side * 0.08, belt - 0.34, -hz * 0.03],
      );
    }
  }
  // Sedans have a higher rear shelf; hatchbacks keep the second row visible.
  if (sedan) box(cabin, paint.trim, [width * 0.72, 0.08, 0.28], [0, belt + 0.02, hz * 0.46]);
  else box(cabin, paint.occupant, [width * 0.66, 0.34, 0.13], [0, belt - 0.02, hz * 0.58], -0.08);
  mergeByMaterial(cabin);
  return cabin;
}

/** Length and half width the traffic shells were authored at. */
const SHELL = { halfWidth: 0.84, halfLength: 1.86 };

/** A Blender-authored saloon or hatchback fitted to this chassis. */
function buildCar(spec: VehicleSpec, paint: SculptedPaint, sedan: boolean): SculptedBody {
  const group = new THREE.Group();
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY } = frame(spec);
  const art = sedan ? saloon : hatchback;
  const paints: Readonly<Record<string, THREE.Material>> = {
    body: paint.body,
    roof: paint.roof,
    trim: paint.trim,
    glass: paint.glass,
    chrome: paint.chrome,
    accent: paint.accent,
    headlight: paint.headlight,
    taillight: paint.taillight,
  };
  for (const key of Object.keys(art.parts)) {
    const material = paints[key];
    if (!material) throw new Error(`No paint for car part ${key}`);
    const mesh = new THREE.Mesh(artGeometry(art, key), material);
    mesh.scale.set(hx / SHELL.halfWidth, 1, hz / SHELL.halfLength);
    mesh.position.y = groundY;
    group.add(mesh);
  }
  const crown = artGeometry(art, "roof");
  crown.computeBoundingBox();
  // Roof fittings sit a little below the crown, on the falling roof skin.
  const roofY = groundY + crown.boundingBox!.max.y - 0.025;
  crown.dispose();
  const cabin = buildCarCabin(spec, paint, sedan);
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

function buildVan(spec: VehicleSpec, paint: SculptedPaint): SculptedBody {
  const group = new THREE.Group();
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY, arches } = frame(spec);
  const sill = groundY + 0.22;
  const roof = groundY + 2.05;
  const belt = groundY + 1.05;
  const width = hx * 2;
  const shell: Point[] = [
    [-hz, sill + 0.05],
    [-hz - 0.02, groundY + 0.7],
    [-hz + 0.25, belt],
    [-hz + 0.75, roof - 0.08],
    [-hz + 0.95, roof],
    [hz - 0.05, roof],
    [hz, roof - 0.08],
    [hz, sill + 0.05],
  ];
  profileMesh(group, paint.body, shell, sill, arches, width, 0.06);
  // The bevel projects past the profile. Fit glass and trim to the
  // outside skin so neither windscreen nor rear lamps are buried in paint.
  const rake = Math.atan2(0.47, 0.86);
  box(group, paint.trim, [width * 0.92, 1.02, 0.022], [0, groundY + 1.5, -hz + 0.4], rake);
  box(group, paint.glass, [width * 0.89, 0.98, 0.024], [0, groundY + 1.5, -hz + 0.385], rake);
  box(group, paint.trim, [width * 0.39, 0.18, 0.04], [0, groundY + 0.71, -hz - 0.075]);
  box(group, paint.trim, [0.024, 1.52, 0.025], [0, groundY + 1.2, hz + 0.063]);
  box(group, paint.trim, [0.29, 0.063, 0.042], [0.18, groundY + 0.92, hz + 0.072]);
  box(group, paint.accent, [width * 0.97, 0.12, 0.026], [0, belt - 0.32, hz + 0.063]);
  for (const side of [-1, 1]) {
    box(group, paint.trim, [0.02, 0.57, 0.83], [side * hx, belt + 0.38, -hz + 1.35]);
    box(group, paint.trim, [0.24, 0.03, 0.052], [side * hx, belt - 0.08, -hz + 1.6], 0).rotation.y =
      Math.PI / 2;
    box(group, paint.trim, [0.75, 0.54, 0.026], [side * hx * 0.43, groundY + 1.46, hz + 0.065]);
    box(group, paint.glass, [0.71, 0.49, 0.032], [side * hx * 0.43, groundY + 1.46, hz + 0.073]);
    box(group, paint.glass, [0.03, 0.5, 0.75], [side * (hx + 0.005), belt + 0.38, -hz + 1.35]);
    box(
      group,
      paint.trim,
      [0.012, roof - sill - 0.25, 0.012],
      [side * (hx + 0.006), (roof + sill) / 2, -hz + 1.9],
    );
    box(group, paint.trim, [0.04, 0.1, hz * 1.4], [side * (hx - 0.005), sill + 0.08, 0.1]);
    box(group, paint.body, [0.16, 0.12, 0.12], [side * (hx + 0.06), belt + 0.12, -hz + 0.6]);
  }
  box(group, paint.accent, [width * 1.0, 0.12, hz * 1.6], [0, belt - 0.32, 0.25]);
  box(group, paint.trim, [width, 0.22, 0.14], [0, groundY + 0.36, -hz]);
  box(group, paint.trim, [width, 0.22, 0.14], [0, groundY + 0.36, hz]);
  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    headlights.push(
      box(
        group,
        paint.headlight,
        [0.3, 0.14, 0.06],
        [side * hx * 0.68, groundY + 0.7, -hz - 0.079],
      ),
    );
    taillights.push(
      box(
        group,
        paint.taillight,
        [0.12, 0.4, 0.04],
        [side * hx * 0.86, groundY + 0.99, hz + 0.078],
      ),
    );
  }
  mergeByMaterial(group);
  return { group, headlights, taillights, roofY: roof };
}

function buildBus(spec: VehicleSpec, paint: SculptedPaint): SculptedBody {
  const group = new THREE.Group();
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY, arches } = frame(spec);
  const sill = groundY + 0.3;
  const roof = groundY + 3.05;
  const width = hx * 2;
  const shell: Point[] = [
    [-hz, sill],
    [-hz - 0.02, roof - 0.25],
    [-hz + 0.15, roof],
    [hz - 0.12, roof],
    [hz, roof - 0.2],
    [hz, sill],
  ];
  profileMesh(group, paint.body, shell, sill, arches, width, 0.07);
  for (const side of [-1, 1]) {
    box(group, paint.glass, [0.03, 1.05, hz * 1.7], [side * (hx + 0.005), groundY + 2.05, 0.1]);
    for (let z = -hz + 1.2; z < hz - 0.4; z += 1.45) {
      box(group, paint.body, [0.04, 1.05, 0.08], [side * (hx + 0.01), groundY + 2.05, z]);
    }
    box(group, paint.accent, [0.03, 0.16, hz * 1.96], [side * (hx + 0.006), groundY + 1.32, 0]);
  }
  box(group, paint.trim, [width * 0.94, 1.58, 0.028], [0, groundY + 1.95, -hz - 0.096]);
  box(group, paint.glass, [width * 0.9, 1.5, 0.037], [0, groundY + 1.95, -hz - 0.111]);
  box(group, paint.trim, [0.04, 1.54, 0.02], [0, groundY + 1.95, -hz - 0.127]);
  box(group, paint.trim, [width * 0.88, 1.08, 0.03], [0, groundY + 2.03, hz + 0.072]);
  box(group, paint.glass, [width * 0.85, 1.03, 0.026], [0, groundY + 2.03, hz + 0.087]);
  for (let i = 0; i < 5; i++)
    box(group, paint.trim, [1.44, 0.037, 0.02], [0, groundY + 0.79 + i * 0.087, hz + 0.077]);
  box(group, paint.accent, [width * 0.95, 0.16, 0.026], [0, groundY + 1.32, hz + 0.076]);
  box(group, paint.trim, [width * 0.45, 0.16, 0.025], [0, groundY + 0.78, -hz - 0.092]);
  box(group, paint.roof, [width * 0.9, 0.3, 0.05], [0, roof - 0.25, -hz - 0.105]);
  box(group, paint.trim, [width, 0.3, 0.16], [0, groundY + 0.45, -hz]);
  box(group, paint.trim, [width, 0.3, 0.16], [0, groundY + 0.45, hz]);
  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    headlights.push(
      box(
        group,
        paint.headlight,
        [0.32, 0.16, 0.05],
        [side * hx * 0.72, groundY + 0.75, -hz - 0.1],
      ),
    );
    taillights.push(
      box(group, paint.taillight, [0.16, 0.5, 0.04], [side * hx * 0.84, groundY + 1.0, hz + 0.085]),
    );
  }
  mergeByMaterial(group);
  return { group, headlights, taillights, roofY: roof };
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
