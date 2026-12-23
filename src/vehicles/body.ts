import * as THREE from "three";
import type { VehicleSpec } from "./specs";

/**
 * Original sculpted vehicle bodies. Each body is a side profile extruded
 * across the car's width with bevelled edges and wheel arches cut into the
 * sill, plus a glass greenhouse, pillars, bumpers and lamps. All shapes are
 * authored for LISBOA; none trace a real manufacturer's design.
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
}

export type BodyStyle = "hatchback" | "sedan" | "van" | "bus";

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
) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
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
  const seen = new Set<number>();
  const arches: Arch[] = [];
  for (const wheel of spec.wheels) {
    if (seen.has(wheel.z)) continue;
    seen.add(wheel.z);
    arches.push({
      z: wheel.z,
      y: wheel.y - spec.suspension.restLength,
      radius: wheel.radius + 0.05,
    });
  }
  return { wheelY, groundY, arches, radius: wheel.radius };
}

export function buildSculptedBody(
  spec: VehicleSpec,
  style: BodyStyle,
  paint: SculptedPaint,
): SculptedBody {
  if (style === "van") return buildVan(spec, paint);
  if (style === "bus") return buildBus(spec, paint);
  return buildCar(spec, paint, style === "sedan");
}

function buildCar(spec: VehicleSpec, paint: SculptedPaint, sedan: boolean): SculptedBody {
  const group = new THREE.Group();
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY, arches } = frame(spec);
  const sill = groundY + 0.17;
  const belt = groundY + 0.9;
  const roof = groundY + (sedan ? 1.44 : 1.47);
  const width = hx * 2;

  // Lower body: nose, bonnet, waist and tail.
  const lower: Point[] = [
    [-hz, sill + 0.06],
    [-hz - 0.02, groundY + 0.5],
    [-hz + 0.08, groundY + 0.68],
    [-hz + 0.42, groundY + 0.78],
    [-hz * 0.42, belt - 0.03],
    [hz * 0.2, belt],
    sedan ? [hz * 0.62, belt + 0.02] : [hz * 0.8, belt + 0.03],
    sedan ? [hz * 0.96, belt - 0.02] : [hz * 0.99, belt - 0.08],
    [hz + 0.02, groundY + 0.5],
    [hz, sill + 0.06],
  ];
  profileMesh(group, paint.body, lower, sill, arches, width, 0.07);

  // Greenhouse: glass band from the windscreen to the rear screen.
  const screenFoot = -hz * 0.42;
  const greenhouse: Point[] = sedan
    ? [
        [screenFoot, belt - 0.02],
        [-hz * 0.05, roof - 0.03],
        [hz * 0.36, roof - 0.04],
        [hz * 0.62, belt + 0.02],
      ]
    : [
        [screenFoot, belt - 0.02],
        [-hz * 0.05, roof - 0.03],
        [hz * 0.7, roof - 0.05],
        [hz * 0.9, belt + 0.02],
      ];
  profileMesh(group, paint.glass, greenhouse, belt - 0.04, [], width * 0.86, 0.04);

  // Roof skin and pillars in body colour.
  const roofFront = -hz * 0.03;
  const roofRear = sedan ? hz * 0.36 : hz * 0.7;
  box(
    group,
    paint.roof,
    [width * 0.84, 0.05, roofRear - roofFront],
    [0, roof, (roofFront + roofRear) / 2],
  );
  for (const side of [-1, 1]) {
    const x = side * width * 0.43;
    box(group, paint.body, [0.05, roof - belt, 0.09], [x, (roof + belt) / 2, hz * 0.18]);
    const aLength = Math.hypot(roofFront - screenFoot, roof - belt);
    const aPitch = Math.atan2(roofFront - screenFoot, roof - belt);
    box(
      group,
      paint.body,
      [0.05, aLength, 0.08],
      [x, (roof + belt) / 2, (roofFront + screenFoot) / 2],
      aPitch,
    );
    const cPitch = -Math.atan2((sedan ? hz * 0.62 : hz * 0.9) - roofRear, roof - belt);
    const cLength = Math.hypot((sedan ? hz * 0.62 : hz * 0.9) - roofRear, roof - belt);
    box(
      group,
      paint.body,
      [0.05, cLength, 0.14],
      [x, (roof + belt) / 2, (roofRear + (sedan ? hz * 0.62 : hz * 0.9)) / 2],
      cPitch,
    );
    // Mirrors.
    box(
      group,
      paint.body,
      [0.16, 0.09, 0.12],
      [side * (hx + 0.05), belt + 0.05, screenFoot + 0.18],
    );
    // Door shut line and handle.
    box(
      group,
      paint.trim,
      [0.012, belt - sill - 0.12, 0.012],
      [side * (hx + 0.005), (belt + sill) / 2 + 0.02, hz * 0.16],
    );
    box(group, paint.chrome, [0.02, 0.025, 0.12], [side * (hx + 0.01), belt - 0.12, -hz * 0.02]);
    box(group, paint.chrome, [0.02, 0.025, 0.12], [side * (hx + 0.01), belt - 0.12, hz * 0.42]);
    // Side skirt.
    box(group, paint.trim, [0.04, 0.08, hz * 1.1], [side * (hx - 0.005), sill + 0.06, 0]);
  }

  // Project trim beyond the bevelled shell. In profile the bevel expands
  // both ends, so fittings on the nominal chassis surface disappear inside.
  const rear = hz + 0.095;
  const front = -hz - 0.095;
  box(group, paint.trim, [width * 0.94, 0.205, 0.048], [0, groundY + 0.681, rear]);
  box(group, paint.chrome, [width * 0.89, 0.021, 0.036], [0, groundY + 0.802, rear + 0.012]);
  box(group, paint.chrome, [0.105, 0.075, 0.026], [0, groundY + 0.693, rear + 0.035]);
  box(group, paint.trim, [0.51, 0.155, 0.05], [0, groundY + 0.454, rear]);
  box(group, paint.accent, [0.475, 0.11, 0.032], [0, groundY + 0.454, rear + 0.032]);
  box(group, paint.trim, [width * 0.72, 0.09, 0.07], [0, groundY + 0.245, rear + 0.026]);
  box(group, paint.chrome, [width * 0.75, 0.022, 0.035], [0, groundY + 0.354, rear + 0.056]);
  if (!sedan) {
    box(group, paint.roof, [width * 0.86, 0.062, 0.24], [0, roof - 0.004, roofRear + 0.045]);
    box(group, paint.taillight, [width * 0.39, 0.036, 0.038], [0, roof - 0.047, roofRear + 0.14]);
    box(group, paint.trim, [0.56, 0.018, 0.04], [0.14, belt + 0.115, hz * 0.9]).rotation.z = 0.052;
    box(group, paint.trim, [0.24, 0.027, 0.043], [0.043, belt + 0.092, hz * 0.91]).rotation.z =
      0.24;
    box(group, paint.trim, [width * 0.8, 0.041, 0.046], [0, belt + 0.05, hz * 0.917]);
  }
  for (const side of [-1, 1]) {
    box(
      group,
      paint.chrome,
      [0.03, 0.026, hz * 1.25],
      [side * (hx * 0.86 + 0.023), belt + 0.025, hz * 0.22],
    );
    box(group, paint.trim, [0.033, 0.05, hz * 1.58], [side * hx, belt - 0.19, 0]);
    box(group, paint.trim, [0.023, 0.58, 0.04], [side * hx * 0.865, belt + 0.27, hz * 0.18]);
    box(group, paint.trim, [0.026, 0.55, 0.013], [side * hx, groundY + 0.51, -hz * 0.35]);
    box(
      group,
      paint.taillight,
      [0.045, 0.13, 0.31],
      [side * (hx - 0.005), groundY + 0.68, hz - 0.15],
    );
    box(
      group,
      paint.accent,
      [0.131, 0.038, 0.02],
      [side * hx * 0.635, groundY + 0.66, rear + 0.077],
    );
    box(
      group,
      paint.headlight,
      [0.21, 0.04, 0.05],
      [side * hx * 0.6, groundY + 0.29, front - 0.04],
    );
  }
  for (const s of [-1, 1]) {
    box(group, paint.trim, [0.39, 0.014, 0.009], [s * hx * 0.69, groundY + 0.706, rear + 0.071]);
    box(
      group,
      paint.taillight,
      [0.174, 0.032, 0.02],
      [s * hx * 0.74, groundY + 0.295, rear + 0.055],
    );
    box(group, paint.chrome, [0.155, 0.017, 0.024], [s * hx * 0.75, groundY + 0.217, rear + 0.04]);
  }
  // Bumpers, grille, plates and lamps.
  box(group, paint.trim, [width * 1.0, 0.2, 0.16], [0, groundY + 0.3, front + 0.045]);
  box(group, paint.trim, [width * 1.0, 0.2, 0.16], [0, groundY + 0.3, rear - 0.034]);
  box(group, paint.trim, [width * 0.42, 0.12, 0.04], [0, groundY + 0.56, front]);
  box(group, paint.accent, [0.42, 0.1, 0.02], [0, groundY + 0.3, front - 0.05]);

  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    headlights.push(
      box(group, paint.headlight, [0.36, 0.11, 0.06], [side * hx * 0.66, groundY + 0.62, front]),
    );
    taillights.push(
      box(
        group,
        paint.taillight,
        [0.36, 0.146, 0.05],
        [side * hx * 0.7, groundY + 0.68, rear + 0.045],
      ),
    );
  }
  mergeByMaterial(group);
  // Tumblehome: narrow the glasshouse and crown the roof. Warp all of
  // the fittings together so the pillars follow the window edges.
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue;
    const g = child.geometry as THREE.BufferGeometry;
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const above = THREE.MathUtils.clamp((y - belt) / (roof - belt), 0, 1);
      const end = THREE.MathUtils.smoothstep(Math.abs(z), hz * 0.76, hz);
      pos.setXYZ(i, x * (1 - 0.116 * above - 0.036 * end), y - 0.046 * above * (x / hx) ** 2, z);
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
  }
  return { group, headlights, taillights, roofY: roof };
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
  const screen: Point[] = [
    [-hz + 0.27, belt + 0.02],
    [-hz + 0.74, roof - 0.12],
    [-hz + 0.9, roof - 0.12],
    [-hz + 0.9, belt + 0.02],
  ];
  profileMesh(group, paint.glass, screen, belt, [], width * 0.9, 0.03);
  for (const side of [-1, 1]) {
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
        [side * hx * 0.68, groundY + 0.75, -hz - 0.01],
      ),
    );
    taillights.push(
      box(group, paint.taillight, [0.12, 0.4, 0.04], [side * hx * 0.86, groundY + 0.95, hz + 0.01]),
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
  box(group, paint.glass, [width * 0.9, 1.5, 0.04], [0, groundY + 1.95, -hz - 0.02]);
  box(group, paint.roof, [width * 0.9, 0.3, 0.05], [0, roof - 0.25, -hz - 0.03]);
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
        [side * hx * 0.72, groundY + 0.75, -hz - 0.03],
      ),
    );
    taillights.push(
      box(group, paint.taillight, [0.16, 0.5, 0.04], [side * hx * 0.84, groundY + 1.0, hz + 0.02]),
    );
  }
  mergeByMaterial(group);
  return { group, headlights, taillights, roofY: roof };
}

/**
 * Bake a group's direct and nested meshes into one mesh per material. Keeps a
 * sculpted body to a handful of draws instead of one per part.
 */
export function mergeByMaterial(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(group.matrixWorld).invert();
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const meshes: THREE.Mesh[] = [];
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || Array.isArray(object.material)) return;
    meshes.push(object);
  });
  for (const mesh of meshes) {
    const baked = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(baked.attributes)) {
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
  let offset = 0;
  for (const geometry of geometries) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    for (let i = 0; i < position.count; i++) {
      positions.set([position.getX(i), position.getY(i), position.getZ(i)], (offset + i) * 3);
      if (normal) normals.set([normal.getX(i), normal.getY(i), normal.getZ(i)], (offset + i) * 3);
    }
    offset += position.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return merged;
}
