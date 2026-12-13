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

function slopedPanel(
  group: THREE.Group,
  material: THREE.Material,
  width: number,
  height: number,
  position: [number, number, number],
  rotationX: number,
) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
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

function taperPlanWidth(
  geometry: THREE.BufferGeometry,
  halfLength: number,
  frontAmount: number,
  rearAmount: number,
): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  if (!(position instanceof THREE.BufferAttribute)) return geometry;
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    const front = THREE.MathUtils.smoothstep(-z, halfLength * 0.52, halfLength * 0.98);
    const rear = THREE.MathUtils.smoothstep(z, halfLength * 0.58, halfLength * 0.98);
    position.setX(i, position.getX(i) * (1 - frontAmount * front - rearAmount * rear));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Give the extruded lower shell a rounded shoulder. The profile extrusion is
 * otherwise a flat metal slab: real body sides tuck in at the sill and belt,
 * with the widest point around the wheel-centre/lower-door area. Scaling the
 * cap vertices vertically turns the large side cap into a subtly curved press
 * without changing collision extents or adding a dense lattice.
 */
function sculptLowerBodySides(
  geometry: THREE.BufferGeometry,
  sillY: number,
  beltY: number,
): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  if (!(position instanceof THREE.BufferAttribute)) return geometry;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const rise = THREE.MathUtils.clamp((y - sillY) / Math.max(0.01, beltY - sillY), 0, 1);
    const shoulder = Math.sin(rise * Math.PI);
    const scale = 0.945 + shoulder * 0.055;
    position.setX(i, position.getX(i) * scale);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function addWheelArchLips(
  group: THREE.Group,
  material: THREE.Material,
  arches: readonly Arch[],
  sillY: number,
  halfWidth: number,
  halfLength: number,
  frontAmount: number,
  rearAmount: number,
) {
  for (const arch of arches) {
    const radius = arch.radius + 0.018;
    const front = THREE.MathUtils.smoothstep(-arch.z, halfLength * 0.52, halfLength * 0.98);
    const rear = THREE.MathUtils.smoothstep(arch.z, halfLength * 0.58, halfLength * 0.98);
    const shellWidth = halfWidth * (1 - frontAmount * front - rearAmount * rear);
    for (const side of [-1, 1]) {
      const x = side * (shellWidth + 0.006);
      const points = [new THREE.Vector3(x, sillY + 0.012, arch.z + radius)];
      points.push(new THREE.Vector3(x, arch.y, arch.z + radius));
      for (let step = 1; step < 10; step++) {
        const angle = (step / 10) * Math.PI;
        points.push(
          new THREE.Vector3(
            x,
            arch.y + Math.sin(angle) * radius,
            arch.z + Math.cos(angle) * radius,
          ),
        );
      }
      points.push(new THREE.Vector3(x, arch.y, arch.z - radius));
      points.push(new THREE.Vector3(x, sillY + 0.012, arch.z - radius));
      const curve = new THREE.CatmullRomCurve3(points, false, "catmullrom", 0.02);
      const lip = new THREE.Mesh(new THREE.TubeGeometry(curve, 10, 0.013, 3, false), material);
      group.add(lip);
    }
  }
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
  return buildCar(spec, paint, style !== "hatchback", style === "classic");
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

function buildCar(
  spec: VehicleSpec,
  paint: SculptedPaint,
  sedan: boolean,
  classic: boolean,
): SculptedBody {
  const group = new THREE.Group();
  const { x: hx, z: hz } = spec.halfExtents;
  const { groundY, arches } = frame(spec);
  const sill = groundY + 0.17;
  const belt = groundY + 0.9;
  const roof = groundY + (sedan && !classic ? 1.44 : 1.47);
  const width = hx * 2;

  // Lower body: nose, bonnet, waist and tail.
  const lower: Point[] = [
    [-hz, sill + 0.06],
    [-hz - 0.02, groundY + 0.5],
    [classic ? -hz : -hz + 0.08, groundY + (classic ? 0.795 : 0.68)],
    [-hz + 0.42, groundY + (classic ? 0.84 : 0.78)],
    [-hz * 0.42, belt - 0.03],
    [hz * 0.2, belt],
    sedan ? [hz * 0.62, belt + 0.02] : [hz * 0.8, belt + 0.03],
    classic ? [hz, belt + 0.015] : sedan ? [hz * 0.96, belt - 0.02] : [hz * 0.99, belt - 0.08],
    [hz + 0.02, groundY + 0.5],
    [hz, sill + 0.06],
  ];
  // Short, square boot and slim pillars. Keep the existing windscreen plane
  // so the compact's rain blades and the saloon glass line up.
  const shell = profileMesh(group, paint.body, lower, sill, arches, width, classic ? 0.032 : 0.07);
  const frontTaper = classic ? 0.1 : 0.16;
  const rearTaper = classic ? 0.07 : 0.11;
  taperPlanWidth(shell.geometry, hz, frontTaper, rearTaper);
  sculptLowerBodySides(shell.geometry, sill, belt);
  addWheelArchLips(group, paint.trim, arches, sill, hx, hz, frontTaper, rearTaper);

  // Greenhouse: glass band from the windscreen to the rear screen.
  const screenFoot = -hz * 0.42;
  const roofRear = classic ? hz * 0.4 : sedan ? hz * 0.36 : hz * 0.7;
  const screenRear = classic ? hz * 0.563 : sedan ? hz * 0.62 : hz * 0.82;
  const greenhouse: Point[] = sedan
    ? [
        [screenFoot, belt - 0.02],
        [-hz * 0.05, roof - 0.03],
        [roofRear, roof - 0.04],
        [screenRear, belt + 0.02],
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

  box(
    group,
    paint.roof,
    [width * 0.84, 0.05, roofRear - roofFront],
    [0, roof, (roofFront + roofRear) / 2],
    0,
    6,
  );

  const rearGlassTopZ = roofRear + 0.035;
  const rearGlassBottomZ = screenRear - 0.06;
  const rearGlassTopY = roof - 0.06;
  const rearGlassBottomY = belt + (sedan ? 0.1 : 0.18);
  const rearGlassRise = rearGlassTopY - rearGlassBottomY;
  const rearGlassRun = rearGlassBottomZ - rearGlassTopZ;
  const rearGlassPitch = -Math.atan2(rearGlassRun, rearGlassRise);
  const rearGlassY = (rearGlassTopY + rearGlassBottomY) / 2 + 0.008;
  const rearGlassZ = (rearGlassTopZ + rearGlassBottomZ) / 2 + 0.012;
  const rearGlassNormalY = -Math.sin(rearGlassPitch);
  const rearGlassNormalZ = Math.cos(rearGlassPitch);
  slopedPanel(
    group,
    paint.trim,
    width * 0.74,
    Math.hypot(rearGlassRise, rearGlassRun),
    [0, rearGlassY - rearGlassNormalY * 0.006, rearGlassZ - rearGlassNormalZ * 0.006],
    rearGlassPitch,
  );
  slopedPanel(
    group,
    paint.glass,
    width * 0.68,
    Math.hypot(rearGlassRise, rearGlassRun) * 0.92,
    [0, rearGlassY, rearGlassZ],
    rearGlassPitch,
  );
  box(
    group,
    paint.trim,
    [0.32, 0.018, 0.014],
    [hx * 0.12, rearGlassBottomY + 0.025, rearGlassBottomZ + 0.04],
    rearGlassPitch,
  );

  // Heated-screen filaments and a rear wiper break up the large hatch glass.
  for (const offset of [-0.12, 0, 0.12])
    box(
      group,
      paint.trim,
      [width * 0.52, 0.006, 0.006],
      [0, rearGlassY + offset, rearGlassZ - offset * 0.32],
      rearGlassPitch,
    );
  box(
    group,
    paint.trim,
    [0.018, 0.018, 0.28],
    [-hx * 0.18, rearGlassBottomY + 0.055, rearGlassBottomZ + 0.07],
    rearGlassPitch - 0.45,
  );

  for (const side of [-1, 1]) {
    const x = side * width * 0.43;
    box(group, paint.trim, [0.042, roof - belt, 0.128], [x, (roof + belt) / 2, hz * 0.18]);
    const aLength = Math.hypot(roofFront - screenFoot, roof - belt);
    const aPitch = Math.atan2(roofFront - screenFoot, roof - belt);
    box(
      group,
      paint.body,
      [0.044, aLength, 0.052],
      [x, (roof + belt) / 2, (roofFront + screenFoot) / 2],
      aPitch,
    );
    const cPitch = -Math.atan2(screenRear - roofRear, roof - belt);
    const cLength = Math.hypot(screenRear - roofRear, roof - belt);
    box(
      group,
      paint.body,
      [0.052, cLength, sedan ? 0.082 : 0.072],
      [x, (roof + belt) / 2, (roofRear + screenRear) / 2],
      cPitch,
    );
    box(
      group,
      paint.body,
      [0.018, 0.045, hz * 1.25],
      [side * (hx + 0.006), belt - 0.13, hz * 0.04],
    );
    box(
      group,
      paint.trim,
      [0.008, 0.016, hz * 1.16],
      [side * (hx + 0.014), belt - 0.168, hz * 0.04],
    );
    // Seat the mirror on a short black stalk above the shoulder.
    box(
      group,
      paint.trim,
      [0.16, 0.036, 0.055],
      [side * hx * 0.95, belt + 0.075, screenFoot + 0.22],
    );
    box(
      group,
      paint.body,
      [0.16, 0.09, 0.12],
      [side * (hx + 0.05), belt + 0.105, screenFoot + 0.22],
    );
    // Door shut line and handle.
    box(
      group,
      paint.trim,
      [0.018, belt - sill - 0.12, 0.018],
      [side * (hx + 0.008), (belt + sill) / 2 + 0.02, hz * 0.16],
    );
    box(group, paint.chrome, [0.02, 0.025, 0.12], [side * (hx + 0.01), belt - 0.12, -hz * 0.02]);
    box(group, paint.chrome, [0.02, 0.025, 0.12], [side * (hx + 0.01), belt - 0.12, hz * 0.42]);
    if (classic) {
      box(group, paint.chrome, [0.014, 0.032, hz * 1.78], [side * (hx + 0.005), belt - 0.06, 0]);
      box(group, paint.trim, [0.045, 0.47, 0.035], [x, belt + 0.245, hz * 0.34]);
    }
    // Side skirt.
    box(group, paint.trim, [0.04, 0.08, hz * 1.1], [side * (hx - 0.005), sill + 0.06, 0]);
  }

  // Bumpers, grille, plates and lamps. The bevelled profile bulges ~0.09 m past
  // the nominal nose and tail, so fittings sit on that skin rather than inside it.
  const nose = -hz - (classic ? 0.052 : 0.09);
  const tail = hz + (classic ? 0.052 : 0.09);
  // Keep the plate area straight and return the corners into the tapered wings.
  for (const end of [-1, 1]) {
    const span = hx * (1 - (end < 0 ? frontTaper : rearTaper) - 0.026);
    const face = end < 0 ? nose : tail;
    const bumper = box(
      group,
      paint.trim,
      [span * 2, 0.135, 0.16],
      [0, groundY + 0.31, face - end * 0.048],
      0,
      8,
    );
    const pos = bumper.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const t = Math.max(0, Math.abs(pos.getX(i)) / span - 0.5) * 2;
      pos.setZ(i, pos.getZ(i) - end * 0.072 * t * t);
      pos.setY(i, pos.getY(i) + 0.025 * t);
    }
    bumper.geometry.computeVertexNormals();
  }
  box(group, paint.trim, [width * 0.335, 0.132, 0.036], [0, groundY + 0.56, nose + 0.004]);
  for (const y of [0.53, 0.565, 0.6])
    box(group, paint.chrome, [width * 0.31, 0.009, 0.012], [0, groundY + y, nose - 0.017]);
  box(group, paint.accent, [0.42, 0.1, 0.02], [0, groundY + 0.31, nose - 0.039]);
  box(group, paint.accent, [0.42, 0.1, 0.02], [0, groundY + 0.5, tail + 0.01]);
  // Rear spoiler lip over the screen, and a tailgate handle.
  if (!sedan) {
    box(group, paint.roof, [width * 0.8, 0.05, 0.2], [0, roof - 0.01, roofRear + 0.06], -0.18);
  }
  box(group, paint.chrome, [0.3, 0.03, 0.02], [0, belt - 0.24, tail + 0.0]);
  // High brake lamp at the roof edge, tailgate seams and exhaust: small
  // rear-end cues that keep the chase-view car from reading as one flat box.
  const brakeZ = classic ? hz * 0.45 : sedan ? hz * 0.56 : roofRear + 0.03;
  box(group, paint.taillight, [width * 0.34, 0.035, 0.025], [0, roof - 0.1, brakeZ]);
  for (const side of [-1, 1])
    box(
      group,
      paint.trim,
      [0.012, belt - groundY - 0.28, 0.018],
      [side * hx * 0.48, (belt + groundY) / 2, tail + 0.014],
    );
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12), paint.chrome);
  exhaust.position.set(-hx * 0.58, groundY + 0.19, tail + 0.06);
  exhaust.rotation.x = Math.PI / 2;
  group.add(exhaust);
  const headlights: THREE.Mesh[] = [];
  const taillights: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const headX = side * hx * 0.594;
    // Dark bezels make the lenses read as inset fittings rather than glowing
    // rectangles stuck onto the body. Forward is −Z, so smaller z is outward.
    box(group, paint.trim, [0.405, 0.156, 0.074], [headX, groundY + 0.62, nose + 0.028]);
    if (classic) {
      headlights.push(
        box(group, paint.headlight, [0.383, 0.127, 0.022], [headX, groundY + 0.62, nose - 0.012]),
      );
    } else
      headlights.push(
        box(
          group,
          paint.headlight,
          [0.2, 0.1, 0.022],
          [headX + side * 0.065, groundY + 0.62, nose - 0.012],
        ),
        box(
          group,
          paint.headlight,
          [0.1, 0.1, 0.022],
          [headX - side * 0.105, groundY + 0.62, nose - 0.012],
        ),
      );
    // Round projector barrels and bright rings inside the rectangular lens.
    // Even at chase distance these break the painted-sticker read of the nose.
    for (const barrel of [-0.07, 0.075]) {
      const lampX = headX + side * barrel;
      // Revolve only the visible, convex face of the inset chrome bezel.
      const ring = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0.0535, 0),
            new THREE.Vector2(0.047, 0.0065),
            new THREE.Vector2(0.0405, 0),
          ],
          18,
        ),
        paint.chrome,
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(lampX, groundY + 0.62, nose - 0.027);
      group.add(ring);
      const projector = new THREE.Mesh(new THREE.CircleGeometry(0.038, 14), paint.headlight);
      projector.rotation.x = Math.PI;
      projector.position.set(lampX, groundY + 0.62, nose - 0.044);
      group.add(projector);
    }
    // Indicator below each headlamp.
    box(
      group,
      paint.accent,
      [0.13, 0.036, 0.03],
      [side * hx * 0.72, groundY + 0.482, nose - 0.006],
    );
    const tailX = side * hx * 0.674;
    const tailY = sedan ? belt - 0.12 : belt - 0.2;
    box(group, paint.trim, [0.35, 0.18, 0.03], [tailX, tailY, tail - 0.002]);
    taillights.push(
      box(group, paint.taillight, [0.21, 0.105, 0.02], [tailX + side * 0.025, tailY, tail + 0.018]),
    );
    // Original cluster layout: amber at the outer edge, a pale reversing strip
    // towards the centre and a dark trim gap around the red lens.
    box(group, paint.accent, [0.045, 0.105, 0.019], [tailX + side * 0.14, tailY, tail + 0.018]);
    box(group, paint.chrome, [0.055, 0.105, 0.019], [tailX - side * 0.105, tailY, tail + 0.018]);
    // Reflector strip in the bumper.
    box(
      group,
      paint.taillight,
      [0.16, 0.04, 0.02],
      [side * hx * 0.55, groundY + 0.33, tail + 0.033],
    );
  }
  const cabin = buildCarCabin(spec, paint, sedan);
  group.add(cabin);
  mergeByMaterial(group, new Set([cabin]));
  // Work in chassis coordinates after batching, so glass, trim and all three
  // pillars share the same inward rake. Leave the wiper plane and cabin intact.
  for (const mesh of group.children) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    const geometry: THREE.BufferGeometry = mesh.geometry;
    const pos = geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      const rise = THREE.MathUtils.clamp((y - belt) / (roof - belt), 0, 1);
      const edge = Math.abs(x) / hx;
      pos.setX(i, x * (1 - (classic ? 0.06 : 0.14) * rise));
      if (mesh.material === paint.roof && y > roof - 0.04)
        pos.setY(i, y + 0.034 * (1 - (edge / 0.84) ** 2));
      if (z < -hz && y > groundY + 0.51 && mesh.material !== paint.body) {
        // Sweep the outer edge of each lens and its surround up the wing.
        const sweep = Math.max(0, edge - 0.35);
        pos.setY(i, y + sweep * 0.105);
        pos.setZ(i, z + sweep * (classic ? 0.04 : 0.115));
      }
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }
  return { group, cabin, headlights, taillights, roofY: roof };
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
