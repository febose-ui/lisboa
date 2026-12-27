import * as THREE from "three";
import type { Vec3 } from "../../../contracts";
import { MeshKit } from "./kit";
import type { Sculpts } from "./sculpts";
import {
  INTERIOR_LAYOUTS,
  interiorPocket,
  type InteriorAnchor,
  type LiftAnchor,
} from "./interiors";

/**
 * Original procedural interiors for the enterable Lisbon landmarks.
 *
 * Each scene is a small, self-contained vertex-coloured mesh with a matching
 * collision mesh (walls + floor deck). Interiors are built only while the
 * player is inside and disposed on exit, so they never depend on streaming.
 */

export interface BuiltInterior {
  readonly group: THREE.Group;
  readonly walls: THREE.BufferGeometry;
  readonly deck: THREE.BufferGeometry;
  dispose(): void;
}

function interiorMaterial(transparent = false) {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
    transparent,
    opacity: transparent ? 0.42 : 1,
    depthWrite: !transparent,
  });
}

const WARM: readonly [number, number, number] = [1, 0.72, 0.38];
const COOL: readonly [number, number, number] = [0.62, 0.78, 1];
const GREEN: readonly [number, number, number] = [0.55, 0.85, 0.5];
const FIRE: readonly [number, number, number] = [1, 0.48, 0.18];

interface InteriorLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly color: readonly [number, number, number];
  readonly intensity: number;
  readonly radius: number;
}

interface InteriorLighting {
  /** Direction toward the main daylight source, in local interior coordinates. */
  readonly sun: readonly [number, number, number];
  readonly ambient: number;
  readonly sunStrength: number;
  readonly lights: readonly InteriorLight[];
  /** Height over which the floor-to-ceiling falloff is applied. */
  readonly height: number;
}

/** Additive glow for windows, candles, torches and fireplaces. */
function glowMaterial() {
  return new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

/**
 * Bakes directional daylight, warm point lights and a floor-to-ceiling falloff
 * into vertex colours, so the unlit interior material reads as lit at no
 * per-frame cost on software rendering.
 */
function bakeLighting(geometry: THREE.BufferGeometry, lighting: InteriorLighting) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const color = geometry.getAttribute("color");
  if (!position || !normal || !color) return;
  const sun = new THREE.Vector3(...lighting.sun).normalize();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    const facing = Math.max(0, n.dot(sun));
    const bounce = 0.5 + 0.5 * Math.max(0, n.y);
    let shade = lighting.ambient + lighting.sunStrength * (facing * 0.75 + bounce * 0.25);
    const lift = Math.max(0, Math.min(1, p.y / lighting.height));
    shade *= 0.86 + 0.18 * lift;
    let r = color.getX(i) * shade;
    let g = color.getY(i) * shade;
    let b = color.getZ(i) * shade;
    for (const light of lighting.lights) {
      const d = Math.hypot(p.x - light.x, p.y - light.y, p.z - light.z);
      if (d >= light.radius) continue;
      const falloff = (1 - d / light.radius) ** 2 * light.intensity;
      r += light.color[0] * falloff;
      g += light.color[1] * falloff;
      b += light.color[2] * falloff;
    }
    color.setXYZ(i, Math.min(1.6, r), Math.min(1.6, g), Math.min(1.6, b));
  }
  color.needsUpdate = true;
}

function basicMesh(geometry: THREE.BufferGeometry, material: THREE.Material, name: string) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function translateGeometry(geometry: THREE.BufferGeometry, pocket: Vec3) {
  geometry.translate(pocket.x, pocket.y, pocket.z);
  return geometry;
}

function tileFloor(
  kit: MeshKit,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  tile: number,
  colors: readonly string[],
  y = 0.01,
) {
  const nx = Math.round((maxX - minX) / tile);
  const nz = Math.round((maxZ - minZ) / tile);
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const x0 = minX + ix * tile;
      const x1 = x0 + tile;
      const z0 = minZ + iz * tile;
      const z1 = z0 + tile;
      const color = colors[(ix + iz) % colors.length]!;
      kit.quad(
        { x: x0, y, z: z0 },
        { x: x0, y, z: z1 },
        { x: x1, y, z: z1 },
        { x: x1, y, z: z0 },
        color,
      );
    }
  }
}

function column(kit: MeshKit, x: number, z: number, height: number, color: string, dark: string) {
  kit.box(x, 0.25, z, 0.6, 0.25, 0.6, 0, dark);
  kit.box(x, 0.25 + (height - 0.65) / 2, z, 0.38, (height - 0.65) / 2, 0.38, 0, color);
  kit.box(x, height - 0.2, z, 0.62, 0.2, 0.62, 0, dark);
}

function archAlongZ(
  kit: MeshKit,
  x: number,
  z1: number,
  z2: number,
  springY: number,
  color: string,
  width = 0.36,
) {
  const zc = (z1 + z2) / 2;
  const r = Math.abs(z2 - z1) / 2;
  const segments = 10;
  let prev = { x, y: springY, z: z1 };
  for (let i = 1; i <= segments; i++) {
    const a = Math.PI - (i / segments) * Math.PI;
    const point = { x, y: springY + Math.sin(a) * r, z: zc + Math.cos(a) * r };
    kit.beam(prev, point, width, width, color);
    prev = point;
  }
}

function archAlongX(
  kit: MeshKit,
  z: number,
  x1: number,
  x2: number,
  springY: number,
  color: string,
  width = 0.3,
) {
  const xc = (x1 + x2) / 2;
  const r = Math.abs(x2 - x1) / 2;
  const segments = 10;
  let prev = { x: x1, y: springY, z };
  for (let i = 1; i <= segments; i++) {
    const a = Math.PI - (i / segments) * Math.PI;
    const point = { x: xc + Math.cos(a) * r, y: springY + Math.sin(a) * r, z };
    kit.beam(prev, point, width, width, color);
    prev = point;
  }
}

const GLASS = ["#3f6fb5", "#b54a3f", "#d9b45a", "#4f8f5a", "#7a5aa8"];

/** Stained-glass window on a wall at `x`, facing `facing` (+1 = +X). */
function windowOnX(
  kit: MeshKit,
  x: number,
  y: number,
  z: number,
  widthZ: number,
  height: number,
  facing: number,
) {
  kit.box(x, y, z, 0.05, height / 2 + 0.12, widthZ / 2 + 0.12, 0, "#2c2a26");
  const cols = 3;
  const rows = 4;
  const pw = widthZ / cols;
  const ph = height / rows;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const color = GLASS[(c * 2 + r) % GLASS.length]!;
      kit.box(
        x + facing * 0.04,
        y - height / 2 + ph * (r + 0.5),
        z - widthZ / 2 + pw * (c + 0.5),
        0.025,
        ph / 2 - 0.03,
        pw / 2 - 0.03,
        0,
        color,
      );
    }
  }
  kit.box(x + facing * 0.04, y + height / 2 + 0.18, z, 0.04, 0.12, widthZ / 2 + 0.18, 0, "#2c2a26");
}

function roseWindow(kit: MeshKit, x: number, y: number, z: number, radius: number, facing: number) {
  const zf = z + facing * 0.04;
  const segments = 12;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    kit.tri(
      x,
      y,
      zf,
      x + Math.cos(a0) * radius,
      y + Math.sin(a0) * radius,
      zf,
      x + Math.cos(a1) * radius,
      y + Math.sin(a1) * radius,
      zf,
      GLASS[i % GLASS.length]!,
    );
  }
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    kit.box(
      x + Math.cos(a) * (radius + 0.08),
      y + Math.sin(a) * (radius + 0.08),
      zf,
      0.09,
      0.09,
      0.04,
      0,
      "#2c2a26",
    );
  }
  kit.box(x, y, zf, radius + 0.2, 0.08, 0.04, 0, "#2c2a26");
  kit.box(x, y, zf, 0.08, radius + 0.2, 0.04, 0, "#2c2a26");
}

/** Jerónimos: a Manueline church nave with a cloister gallery and garden. */
export function buildJeronimosInterior(anchor: InteriorAnchor, fittings?: Sculpts): BuiltInterior {
  const pocket = interiorPocket(anchor);
  const { halfX, halfZ } = INTERIOR_LAYOUTS.jeronimos;
  const height = 10;
  const kit = new MeshKit();
  const lightKit = new MeshKit();
  const STONE = "#d8cdb4";
  const STONE_DARK = "#b3a487";
  const STONE_SHADE = "#c7b99d";
  const FLOOR_A = "#d9cdb2";
  const FLOOR_B = "#a85f43";
  const AISLE_A = "#b98a5e";
  const AISLE_B = "#9c6a45";
  const CEILING = "#34384a";
  const WOOD = "#6b4a2f";
  const GOLD = "#d9b45a";
  const DARK = "#2c2a26";

  // Tile floor with a warmer central runner.
  const tile = 2;
  for (let ix = 0; ix < (halfX * 2) / tile; ix++) {
    for (let iz = 0; iz < (halfZ * 2) / tile; iz++) {
      const x0 = -halfX + ix * tile;
      const x1 = x0 + tile;
      const z0 = -halfZ + iz * tile;
      const z1 = z0 + tile;
      const cx = (x0 + x1) / 2;
      const aisle = Math.abs(cx) < 2;
      const color = aisle
        ? (ix + iz) % 2 === 0
          ? AISLE_A
          : AISLE_B
        : (ix + iz) % 2 === 0
          ? FLOOR_A
          : FLOOR_B;
      kit.quad(
        { x: x0, y: 0.01, z: z0 },
        { x: x0, y: 0.01, z: z1 },
        { x: x1, y: 0.01, z: z1 },
        { x: x1, y: 0.01, z: z0 },
        color,
      );
    }
  }

  // Outer walls, base course and cornice.
  kit.box(0, height / 2, -(halfZ + 0.15), halfX + 0.3, height / 2, 0.15, 0, STONE);
  kit.box(0, height / 2, halfZ + 0.15, halfX + 0.3, height / 2, 0.15, 0, STONE);
  kit.box(-(halfX + 0.15), height / 2, 0, 0.15, height / 2, halfZ + 0.3, 0, STONE);
  kit.box(halfX + 0.15, height / 2, 0, 0.15, height / 2, halfZ + 0.3, 0, STONE);
  kit.box(0, 0.45, -halfZ + 0.05, halfX, 0.45, 0.05, 0, STONE_DARK);
  kit.box(0, 0.45, halfZ - 0.05, halfX, 0.45, 0.05, 0, STONE_DARK);
  kit.box(-halfX + 0.05, 0.45, 0, 0.05, 0.45, halfZ, 0, STONE_DARK);
  kit.box(halfX - 0.05, 0.45, 0, 0.05, 0.45, halfZ, 0, STONE_DARK);
  kit.box(0, height - 0.35, -halfZ + 0.08, halfX, 0.25, 0.08, 0, STONE_SHADE);
  kit.box(0, height - 0.35, halfZ - 0.08, halfX, 0.25, 0.08, 0, STONE_SHADE);
  kit.box(-halfX + 0.08, height - 0.35, 0, 0.08, 0.25, halfZ, 0, STONE_SHADE);
  kit.box(halfX - 0.08, height - 0.35, 0, 0.08, 0.25, halfZ, 0, STONE_SHADE);
  for (let z = -6; z <= 6; z += 4) {
    kit.box(-halfX + 0.12, height / 2, z, 0.12, height / 2, 0.35, 0, STONE_SHADE);
    kit.box(halfX - 0.12, height / 2, z, 0.12, height / 2, 0.35, 0, STONE_SHADE);
  }
  for (let x = -10; x <= 10; x += 5) {
    kit.box(x, height / 2, -halfZ + 0.12, 0.35, height / 2, 0.12, 0, STONE_SHADE);
    kit.box(x, height / 2, halfZ - 0.12, 0.35, height / 2, 0.12, 0, STONE_SHADE);
  }

  // Nave arcade: columns and round arches.
  const columnZ = [-6, -2, 2, 6];
  const columnX = [-5, 5];
  const springY = 5.65;
  for (const x of columnX) {
    for (const z of columnZ) column(kit, x, z, springY, STONE, STONE_DARK);
    for (let i = 0; i < columnZ.length - 1; i++)
      archAlongZ(kit, x, columnZ[i]!, columnZ[i + 1]!, springY, STONE_SHADE);
  }

  // Clerestory wall above the arcade with stained glass.
  const clerestoryBottom = springY + 2;
  for (const x of columnX) {
    const facing = x < 0 ? 1 : -1;
    kit.box(
      x,
      (clerestoryBottom + height) / 2,
      0,
      0.15,
      (height - clerestoryBottom) / 2,
      halfZ,
      0,
      STONE_SHADE,
    );
    for (const z of [-4, 0, 4]) windowOnX(kit, x + facing * 0.1, 8.8, z, 1.4, 1.8, facing);
  }

  // Side aisle windows.
  for (const z of [-5, 0, 5]) {
    windowOnX(kit, -halfX + 0.1, 4.5, z, 1.4, 3.2, 1);
    windowOnX(kit, halfX - 0.1, 4.5, z, 1.4, 3.2, -1);
  }

  // Ceilings and ribs.
  kit.quad(
    { x: -5, y: height, z: -halfZ },
    { x: -5, y: height, z: halfZ },
    { x: 5, y: height, z: halfZ },
    { x: 5, y: height, z: -halfZ },
    CEILING,
  );
  for (const z of columnZ)
    kit.beam({ x: -5, y: height - 0.2, z }, { x: 5, y: height - 0.2, z }, 0.3, 0.3, STONE_DARK);
  kit.beam(
    { x: 0, y: height - 0.2, z: -halfZ },
    { x: 0, y: height - 0.2, z: halfZ },
    0.3,
    0.3,
    STONE_DARK,
  );
  for (const side of [-1, 1]) {
    const x0 = side * 5;
    const x1 = side * halfX;
    kit.quad(
      { x: x0, y: 7.5, z: -halfZ },
      { x: x0, y: 7.5, z: halfZ },
      { x: x1, y: 7.5, z: halfZ },
      { x: x1, y: 7.5, z: -halfZ },
      CEILING,
    );
    for (const z of columnZ)
      kit.beam({ x: x0, y: 7.3, z }, { x: x1, y: 7.3, z }, 0.25, 0.25, STONE_DARK);
  }

  // Altar platform, table, reredos and candles.
  kit.box(0, 0.15, -7.75, 4, 0.15, 1.25, 0, STONE_SHADE);
  kit.box(0, 0.85, -7.8, 1.8, 0.55, 0.6, 0, "#e8dcc0");
  kit.box(0, 1.42, -7.8, 1.9, 0.04, 0.7, 0, GOLD);
  const altarpiece = fittings?.get("retabulo");
  if (!altarpiece) {
    kit.box(0, 3.8, -8.75, 3, 3.5, 0.25, 0, "#c9a24a");
    for (const x of [-2.4, -1.2, 1.2, 2.4]) kit.box(x, 3.8, -8.5, 0.18, 3.5, 0.18, 0, GOLD);
    for (const x of [-1.8, 0, 1.8]) {
      kit.box(x, 2.8, -8.5, 0.55, 1.2, 0.12, 0, DARK);
      kit.box(x, 4.8, -8.5, 0.55, 1.0, 0.12, 0, x === 0 ? "#3f6fb5" : "#b54a3f");
    }
    kit.box(0, 6.9, -8.5, 2.8, 0.25, 0.3, 0, GOLD);
  }
  for (const x of [-1.4, -0.7, 0.7, 1.4]) {
    kit.box(x, 1.62, -7.8, 0.06, 0.18, 0.06, 0, "#f4ecd6");
    kit.box(x, 1.84, -7.8, 0.08, 0.08, 0.08, 0, "#ffd27a");
  }
  roseWindow(kit, 0, 8.5, -8.95, 0.9, 1);

  // Cloister garden on the east side.
  const planter = { minX: 9.5, maxX: 14.5, minZ: -5, maxZ: 5 };
  kit.box(
    (planter.minX + planter.maxX) / 2,
    0.275,
    (planter.minZ + planter.maxZ) / 2,
    (planter.maxX - planter.minX) / 2,
    0.275,
    (planter.maxZ - planter.minZ) / 2,
    0,
    STONE_DARK,
  );
  kit.box(12, 0.56, 0, 2.3, 0.02, 4.8, 0, "#5d7a3f");
  kit.box(12, 0.8, 0, 0.7, 0.24, 0.7, 0, STONE);
  kit.box(12, 1.05, 0, 0.55, 0.03, 0.55, 0, "#6fa8c4");
  kit.box(12, 1.4, 0, 0.12, 0.35, 0.12, 0, STONE_DARK);
  kit.box(12, 1.8, 0, 0.22, 0.06, 0.22, 0, "#9fc4e8");
  for (const [tx, tz] of [
    [11, -3.5],
    [13, -3.5],
    [11, 3.5],
    [13, 3.5],
  ] as const) {
    kit.box(tx, 1.2, tz, 0.12, 0.65, 0.12, 0, WOOD);
    kit.box(tx, 2.1, tz, 0.65, 0.55, 0.65, 0, "#4f7a3a");
    kit.box(tx, 2.65, tz, 0.45, 0.35, 0.45, 0, "#5d8a45");
    for (const [ox, oz] of [
      [-0.35, 0.2],
      [0.3, -0.25],
      [0.1, 0.4],
    ] as const)
      kit.box(tx + ox, 2.2, tz + oz, 0.08, 0.08, 0.08, 0, "#e8a13a");
  }

  // Side chapels along the west wall.
  for (const z of [-5, 0, 5]) {
    kit.box(-14.2, 0.45, z, 0.55, 0.45, 0.9, 0, STONE_SHADE);
    kit.box(-14.85, 2.2, z, 0.12, 1.6, 0.75, 0, "#c9a24a");
    kit.box(-14.7, 2.2, z, 0.06, 1.2, 0.5, 0, GLASS[(Math.abs(z) / 5) % GLASS.length]!);
    kit.box(-14.2, 0.98, z - 0.5, 0.05, 0.12, 0.05, 0, "#f4ecd6");
    kit.box(-14.2, 0.98, z + 0.5, 0.05, 0.12, 0.05, 0, "#f4ecd6");
  }

  // South door.
  kit.box(0, 2.2, 8.95, 1.6, 2.2, 0.12, 0, WOOD);
  kit.box(0, 4.55, 8.9, 1.9, 0.2, 0.18, 0, STONE_DARK);
  kit.box(-1.85, 2.2, 8.9, 0.2, 2.2, 0.18, 0, STONE_DARK);
  kit.box(1.85, 2.2, 8.9, 0.2, 2.2, 0.18, 0, STONE_DARK);
  kit.box(0, 2.2, 8.82, 0.06, 2.2, 0.04, 0, "#3a2a1c");

  // Stained-glass light patches on the floor.
  const lightColors = ["#f2d98a", "#9fc4e8", "#e8a0a0", "#a8d8a0"];
  let lightIndex = 0;
  const patch = (x: number, z: number, w: number, d: number) => {
    const color = lightColors[lightIndex++ % lightColors.length]!;
    lightKit.quad(
      { x: x - w / 2, y: 0.03, z: z - d / 2 },
      { x: x - w / 2, y: 0.03, z: z + d / 2 },
      { x: x + w / 2, y: 0.03, z: z + d / 2 },
      { x: x + w / 2, y: 0.03, z: z - d / 2 },
      color,
    );
  };
  for (const z of [-4, 0, 4]) {
    patch(-2.5, z, 1.4, 2.2);
    patch(2.5, z, 1.4, 2.2);
    patch(-10, z, 1.2, 2.0);
    patch(7.5, z, 1.2, 2.0);
  }
  for (const z of [-5, 0, 5]) patch(-11.5, z, 1.2, 2.0);

  // Emissive accents: stained glass, candles and the reredos glow additively.
  for (const z of [-5, 0, 5])
    for (const side of [-1, 1] as const) {
      const x = side * (halfX - 0.16);
      lightKit.quad(
        { x, y: 2.9, z: z - 0.8 },
        { x, y: 2.9, z: z + 0.8 },
        { x, y: 6.1, z: z + 0.8 },
        { x, y: 6.1, z: z - 0.8 },
        GLASS[(Math.abs(z) / 5 + (side > 0 ? 1 : 0)) % GLASS.length]!,
      );
    }
  for (const x of columnX) {
    const facing = x < 0 ? 1 : -1;
    for (const z of [-4, 0, 4]) {
      const gx = x + facing * 0.16;
      lightKit.quad(
        { x: gx, y: 7.9, z: z - 0.7 },
        { x: gx, y: 7.9, z: z + 0.7 },
        { x: gx, y: 9.7, z: z + 0.7 },
        { x: gx, y: 9.7, z: z - 0.7 },
        GLASS[(Math.abs(z) / 4 + (x < 0 ? 0 : 2)) % GLASS.length]!,
      );
    }
  }
  lightKit.quad(
    { x: -0.9, y: 7.6, z: -8.86 },
    { x: -0.9, y: 9.4, z: -8.86 },
    { x: 0.9, y: 9.4, z: -8.86 },
    { x: 0.9, y: 7.6, z: -8.86 },
    "#f2d98a",
  );
  for (const x of [-1.4, -0.7, 0.7, 1.4]) {
    lightKit.box(x, 1.86, -7.8, 0.09, 0.11, 0.09, 0, "#ffe2a0");
    lightKit.box(x, 1.86, -7.8, 0.22, 0.26, 0.22, 0, "#5a3a14");
  }
  for (const x of [-1.8, 0, 1.8])
    lightKit.quad(
      { x: x - 0.5, y: 3.8, z: -8.36 },
      { x: x - 0.5, y: 5.8, z: -8.36 },
      { x: x + 0.5, y: 5.8, z: -8.36 },
      { x: x + 0.5, y: 3.8, z: -8.36 },
      x === 0 ? "#3f6fb5" : "#b54a3f",
    );

  // Collision: outer walls, columns, planter, altar and chapel tables.
  const wallsKit = new MeshKit();
  const deckKit = new MeshKit();
  const wallT = 0.25;
  wallsKit.box(0, height / 2, -halfZ - wallT, halfX + wallT, height / 2, wallT, 0, "#fff");
  wallsKit.box(0, height / 2, halfZ + wallT, halfX + wallT, height / 2, wallT, 0, "#fff");
  wallsKit.box(-halfX - wallT, height / 2, 0, wallT, height / 2, halfZ + wallT, 0, "#fff");
  wallsKit.box(halfX + wallT, height / 2, 0, wallT, height / 2, halfZ + wallT, 0, "#fff");
  for (const x of columnX)
    for (const z of columnZ) wallsKit.box(x, springY / 2, z, 0.45, springY / 2, 0.45, 0, "#fff");
  wallsKit.box(
    (planter.minX + planter.maxX) / 2,
    0.3,
    (planter.minZ + planter.maxZ) / 2,
    (planter.maxX - planter.minX) / 2,
    0.3,
    (planter.maxZ - planter.minZ) / 2,
    0,
    "#fff",
  );
  wallsKit.box(0, 0.85, -7.8, 1.9, 0.55, 0.6, 0, "#fff");
  for (const z of [-5, 0, 5]) wallsKit.box(-14.2, 0.45, z, 0.55, 0.45, 0.9, 0, "#fff");
  deckKit.box(0, -0.1, 0, halfX + wallT, 0.1, halfZ + wallT, 0, "#fff");
  deckKit.box(0, 0.15, -7.75, 4, 0.15, 1.25, 0, "#fff");
  const walls = translateGeometry(wallsKit.build(), pocket);
  const deck = translateGeometry(deckKit.build(), pocket);

  const solid = interiorMaterial();
  const light = glowMaterial();
  const group = new THREE.Group();
  group.name = "interior:jeronimos";
  group.position.set(pocket.x, pocket.y, pocket.z);
  const visualGeometry = kit.build();
  bakeLighting(visualGeometry, {
    sun: [0.15, 0.55, 0.82],
    ambient: 0.42,
    sunStrength: 0.78,
    height,
    lights: [
      ...[-1.4, -0.7, 0, 0.7, 1.4].map((x) => ({
        x,
        y: 1.9,
        z: -7.8,
        color: WARM,
        intensity: 0.32,
        radius: 6,
      })),
      ...[-5, 0, 5].flatMap((z) => [
        { x: -halfX + 0.4, y: 4.5, z, color: COOL, intensity: 0.22, radius: 8 },
        { x: halfX - 0.4, y: 4.5, z, color: COOL, intensity: 0.22, radius: 8 },
      ]),
      { x: 0, y: 8.5, z: -8.4, color: WARM, intensity: 0.3, radius: 7 },
      { x: 12, y: 1.6, z: 0, color: GREEN, intensity: 0.18, radius: 8 },
    ],
  });
  const lightGeometry = lightKit.build();
  group.add(
    basicMesh(visualGeometry, solid, "jeronimos-interior:stone"),
    basicMesh(lightGeometry, light, "jeronimos-interior:light"),
  );
  if (altarpiece) {
    const piece = basicMesh(altarpiece, solid, "jeronimos-interior:retabulo");
    piece.position.set(0, 0.3, -8.73);
    group.add(piece);
  }
  return {
    group,
    walls,
    deck,
    dispose() {
      visualGeometry.dispose();
      lightGeometry.dispose();
      walls.dispose();
      deck.dispose();
      solid.dispose();
      light.dispose();
    },
  };
}

/** São Jorge: a keep room with a large arched window over Lisbon. */
export function buildCastleInterior(anchor: InteriorAnchor, fittings?: Sculpts): BuiltInterior {
  const pocket = interiorPocket(anchor);
  const { halfX, halfZ } = INTERIOR_LAYOUTS.castelo;
  const height = 7;
  const kit = new MeshKit();
  const STONE = "#a99d86";
  const STONE_DARK = "#857a66";
  const STONE_SHADE = "#978b75";
  const FLOOR = ["#8f8574", "#7d7464", "#9a8f7c"];
  const CEILING = "#3a342c";
  const WOOD = "#6b4a2f";
  const DARK = "#2c2a26";
  const GOLD = "#d9b45a";

  tileFloor(kit, -halfX, halfX, -halfZ, halfZ, 1.3, FLOOR);

  // Walls: the south wall is built around the arched window.
  const wallT = 0.15;
  kit.box(0, height / 2, -(halfZ + wallT), halfX + 0.3, height / 2, wallT, 0, STONE);
  kit.box(-(halfX + wallT), height / 2, 0, wallT, height / 2, halfZ + 0.3, 0, STONE);
  kit.box(halfX + wallT, height / 2, 0, wallT, height / 2, halfZ + 0.3, 0, STONE);
  const winHalf = 2.1;
  const sillY = 1.0;
  const archSpring = 4.8;
  const archTop = archSpring + winHalf;
  kit.box(
    -(winHalf + (halfX - winHalf) / 2),
    height / 2,
    halfZ + wallT,
    (halfX - winHalf) / 2,
    height / 2,
    wallT,
    0,
    STONE,
  );
  kit.box(
    winHalf + (halfX - winHalf) / 2,
    height / 2,
    halfZ + wallT,
    (halfX - winHalf) / 2,
    height / 2,
    wallT,
    0,
    STONE,
  );
  kit.box(0, sillY / 2, halfZ + wallT, winHalf, sillY / 2, wallT, 0, STONE);
  kit.box(
    0,
    (archTop + height) / 2,
    halfZ + wallT,
    winHalf,
    (height - archTop) / 2,
    wallT,
    0,
    STONE,
  );
  archAlongX(kit, halfZ + wallT, -winHalf, winHalf, archSpring, STONE_DARK, 0.32);
  kit.box(
    -winHalf,
    (sillY + archSpring) / 2,
    halfZ + wallT,
    0.18,
    (archSpring - sillY) / 2,
    0.2,
    0,
    STONE_DARK,
  );
  kit.box(
    winHalf,
    (sillY + archSpring) / 2,
    halfZ + wallT,
    0.18,
    (archSpring - sillY) / 2,
    0.2,
    0,
    STONE_DARK,
  );
  kit.box(0, sillY, halfZ - 0.05, winHalf + 0.2, 0.12, 0.25, 0, STONE_DARK);

  // Base course and cornice.
  kit.box(0, 0.4, -halfZ + 0.05, halfX, 0.4, 0.05, 0, STONE_DARK);
  kit.box(-halfX + 0.05, 0.4, 0, 0.05, 0.4, halfZ, 0, STONE_DARK);
  kit.box(halfX - 0.05, 0.4, 0, 0.05, 0.4, halfZ, 0, STONE_DARK);
  kit.box(
    -(winHalf + (halfX - winHalf) / 2),
    0.4,
    halfZ - 0.05,
    (halfX - winHalf) / 2,
    0.4,
    0.05,
    0,
    STONE_DARK,
  );
  kit.box(
    winHalf + (halfX - winHalf) / 2,
    0.4,
    halfZ - 0.05,
    (halfX - winHalf) / 2,
    0.4,
    0.05,
    0,
    STONE_DARK,
  );
  kit.box(0, height - 0.25, -halfZ + 0.08, halfX, 0.2, 0.08, 0, STONE_SHADE);
  kit.box(-halfX + 0.08, height - 0.25, 0, 0.08, 0.2, halfZ, 0, STONE_SHADE);
  kit.box(halfX - 0.08, height - 0.25, 0, 0.08, 0.2, halfZ, 0, STONE_SHADE);

  // Arrow slits.
  for (const x of [-3.5, 3.5]) {
    kit.box(x, 4.2, -halfZ + 0.04, 0.32, 0.9, 0.04, 0, STONE_DARK);
    kit.box(x, 4.2, -halfZ + 0.08, 0.16, 0.7, 0.04, 0, DARK);
  }
  for (const z of [-2, 2]) {
    kit.box(-halfX + 0.04, 4.2, z, 0.04, 0.9, 0.32, 0, STONE_DARK);
    kit.box(-halfX + 0.08, 4.2, z, 0.04, 0.7, 0.16, 0, DARK);
    kit.box(halfX - 0.04, 4.2, z, 0.04, 0.9, 0.32, 0, STONE_DARK);
    kit.box(halfX - 0.08, 4.2, z, 0.04, 0.7, 0.16, 0, DARK);
  }

  // View through the south window: sky, sun, hills, river and a skyline.
  const viewZ = halfZ + 0.9;
  const sky = ["#3f6fb5", "#5f8fc8", "#8fb8e0", "#c9d9e8", "#f0d6a8"];
  for (let i = 0; i < sky.length; i++) {
    const y0 = 9 - i * 1.6;
    const y1 = y0 - 1.6;
    kit.quad(
      { x: -9, y: y1, z: viewZ },
      { x: -9, y: y0, z: viewZ },
      { x: 9, y: y0, z: viewZ },
      { x: 9, y: y1, z: viewZ },
      sky[i]!,
    );
  }
  kit.quad(
    { x: 3.1, y: 6.2, z: viewZ - 0.02 },
    { x: 3.1, y: 7.4, z: viewZ - 0.02 },
    { x: 4.3, y: 7.4, z: viewZ - 0.02 },
    { x: 4.3, y: 6.2, z: viewZ - 0.02 },
    "#ffe9a8",
  );
  for (let i = 0; i < 18; i++) {
    const x0 = -9 + i;
    const x1 = x0 + 1;
    const top0 = 3.0 + 0.4 * Math.sin(i * 1.3);
    const top1 = 3.0 + 0.4 * Math.sin((i + 1) * 1.3);
    kit.quad(
      { x: x0, y: 2.4, z: viewZ - 0.04 },
      { x: x0, y: top0, z: viewZ - 0.04 },
      { x: x1, y: top1, z: viewZ - 0.04 },
      { x: x1, y: 2.4, z: viewZ - 0.04 },
      "#5f7a6a",
    );
  }
  kit.quad(
    { x: -9, y: 1.2, z: viewZ - 0.06 },
    { x: -9, y: 2.4, z: viewZ - 0.06 },
    { x: 9, y: 2.4, z: viewZ - 0.06 },
    { x: 9, y: 1.2, z: viewZ - 0.06 },
    "#4f8fb0",
  );
  kit.quad(
    { x: -9, y: 1.8, z: viewZ - 0.08 },
    { x: -9, y: 2.0, z: viewZ - 0.08 },
    { x: 9, y: 2.0, z: viewZ - 0.08 },
    { x: 9, y: 1.8, z: viewZ - 0.08 },
    "#7fb0c8",
  );
  const roofColors = ["#e8dcc0", "#d9b48a", "#c97a5a", "#f0e6d0"];
  for (let i = 0; i < 32; i++) {
    const x0 = -8 + i * 0.5;
    const h = 0.6 + (0.9 * ((i * 7) % 5)) / 5;
    kit.quad(
      { x: x0, y: 2.4, z: viewZ - 0.1 },
      { x: x0, y: 2.4 + h, z: viewZ - 0.1 },
      { x: x0 + 0.45, y: 2.4 + h, z: viewZ - 0.1 },
      { x: x0 + 0.45, y: 2.4, z: viewZ - 0.1 },
      roofColors[i % roofColors.length]!,
    );
  }
  for (const [tx, th, tw] of [
    [-4.5, 2.8, 0.7],
    [-3.0, 2.2, 0.5],
    [1.5, 2.4, 0.55],
    [5.0, 1.9, 0.5],
  ] as const) {
    kit.quad(
      { x: tx, y: 2.4, z: viewZ - 0.12 },
      { x: tx, y: 2.4 + th, z: viewZ - 0.12 },
      { x: tx + tw, y: 2.4 + th, z: viewZ - 0.12 },
      { x: tx + tw, y: 2.4, z: viewZ - 0.12 },
      "#e8dcc0",
    );
    kit.quad(
      { x: tx - 0.08, y: 2.4 + th, z: viewZ - 0.14 },
      { x: tx + tw / 2, y: 2.4 + th + 0.5, z: viewZ - 0.14 },
      { x: tx + tw + 0.08, y: 2.4 + th, z: viewZ - 0.14 },
      { x: tx + tw + 0.08, y: 2.4 + th, z: viewZ - 0.14 },
      "#b55a3f",
    );
  }

  // Central column.
  kit.box(0, 0.3, 0, 0.75, 0.3, 0.75, 0, STONE_DARK);
  kit.box(0, 3.5, 0, 0.5, 3.2, 0.5, 0, STONE);
  kit.box(0, 6.8, 0, 0.8, 0.2, 0.8, 0, STONE_DARK);

  // Ceiling and beams.
  kit.quad(
    { x: -halfX, y: height, z: -halfZ },
    { x: -halfX, y: height, z: halfZ },
    { x: halfX, y: height, z: halfZ },
    { x: halfX, y: height, z: -halfZ },
    CEILING,
  );
  for (const z of [-4.5, -1.5, 1.5, 4.5])
    kit.beam(
      { x: -halfX, y: height - 0.15, z },
      { x: halfX, y: height - 0.15, z },
      0.25,
      0.25,
      WOOD,
    );

  // Fireplace on the west wall.
  kit.box(-6.15, 1.1, 0, 0.35, 1.1, 1.3, 0, STONE_DARK);
  kit.box(-5.78, 0.75, 0, 0.05, 0.65, 0.9, 0, DARK);
  kit.box(-5.7, 0.35, 0, 0.08, 0.18, 0.6, 0, WOOD);
  kit.box(-5.68, 0.62, -0.25, 0.06, 0.22, 0.18, 0, "#ff9a3a");
  kit.box(-5.68, 0.68, 0.2, 0.06, 0.28, 0.18, 0, "#ffd27a");
  kit.box(-6.15, 2.3, 0, 0.45, 0.12, 1.5, 0, STONE);

  // Table, chest and armor stand.
  kit.box(2.8, 0.85, 2.2, 0.9, 0.06, 0.45, 0, WOOD);
  for (const [dx, dz] of [
    [-0.78, -0.34],
    [0.78, -0.34],
    [-0.78, 0.34],
    [0.78, 0.34],
  ] as const)
    kit.box(2.8 + dx, 0.42, 2.2 + dz, 0.07, 0.42, 0.07, 0, WOOD);
  kit.box(2.6, 0.93, 2.15, 0.35, 0.02, 0.25, 0, "#e8dcc0");
  kit.box(3.1, 1.0, 2.3, 0.05, 0.12, 0.05, 0, "#f4ecd6");
  kit.box(3.1, 1.16, 2.3, 0.07, 0.07, 0.07, 0, "#ffd27a");
  const coffer = fittings?.get("arca");
  const armour = fittings?.get("armadura");
  if (!coffer) {
    kit.box(5.8, 0.35, -2.5, 0.6, 0.35, 0.35, 0, WOOD);
    kit.box(5.8, 0.72, -2.5, 0.62, 0.04, 0.37, 0, STONE_DARK);
    kit.box(5.8, 0.35, -2.5, 0.08, 0.36, 0.37, 0, "#4a4a4a");
  }
  if (!armour) {
    kit.box(-4.5, 0.9, -5.2, 0.35, 0.9, 0.35, 0, "#8a8f94");
    kit.box(-4.5, 1.95, -5.2, 0.22, 0.22, 0.22, 0, "#a9adb2");
  }

  // Banner and torches.
  kit.box(0, 4.5, -halfZ + 0.08, 1.1, 1.5, 0.04, 0, "#1f6b3a");
  kit.box(0, 4.5, -halfZ + 0.12, 0.55, 0.75, 0.03, 0, "#c22c2c");
  kit.box(0, 5.1, -halfZ + 0.14, 0.35, 0.25, 0.03, 0, GOLD);
  for (const [tx, tz] of [
    [-3.5, -halfZ + 0.1],
    [3.5, -halfZ + 0.1],
    [halfX - 0.1, 0],
  ] as const) {
    kit.box(tx, 3.5, tz, 0.12, 0.35, 0.12, 0, "#3a3a3a");
    kit.box(tx, 3.85, tz, 0.16, 0.16, 0.16, 0, "#ffb04a");
  }

  // North door.
  kit.box(0, 1.6, -halfZ + 0.05, 1.1, 1.6, 0.1, 0, WOOD);
  kit.box(0, 3.35, -halfZ + 0.08, 1.35, 0.18, 0.16, 0, STONE_DARK);
  kit.box(-1.25, 1.6, -halfZ + 0.08, 0.18, 1.6, 0.16, 0, STONE_DARK);
  kit.box(1.25, 1.6, -halfZ + 0.08, 0.18, 1.6, 0.16, 0, STONE_DARK);
  kit.box(0, 1.6, -halfZ + 0.12, 0.05, 1.6, 0.04, 0, "#3a2a1c");
  for (const y of [0.8, 2.4]) kit.box(0, y, -halfZ + 0.14, 1.05, 0.06, 0.04, 0, "#3a3a3a");

  // Emissive accents: fire, torches, daylight through the window and the sun.
  const glowKit = new MeshKit();
  glowKit.quad(
    { x: -5.66, y: 0.35, z: -0.55 },
    { x: -5.66, y: 0.35, z: 0.55 },
    { x: -5.66, y: 1.0, z: 0.55 },
    { x: -5.66, y: 1.0, z: -0.55 },
    "#ff9a3a",
  );
  glowKit.quad(
    { x: -5.64, y: 0.1, z: -1.0 },
    { x: -5.64, y: 0.1, z: 1.0 },
    { x: -5.64, y: 1.6, z: 1.0 },
    { x: -5.64, y: 1.6, z: -1.0 },
    "#5a2a10",
  );
  for (const [tx, tz] of [
    [-3.5, -halfZ + 0.1],
    [3.5, -halfZ + 0.1],
    [halfX - 0.1, 0],
  ] as const) {
    glowKit.box(tx, 3.86, tz, 0.12, 0.14, 0.12, 0, "#ffd27a");
    glowKit.box(tx, 3.86, tz, 0.3, 0.34, 0.3, 0, "#5a3410");
  }
  glowKit.quad(
    { x: -winHalf, y: sillY, z: halfZ + 0.2 },
    { x: -winHalf, y: archTop, z: halfZ + 0.2 },
    { x: winHalf, y: archTop, z: halfZ + 0.2 },
    { x: winHalf, y: sillY, z: halfZ + 0.2 },
    "#1e3040",
  );
  glowKit.quad(
    { x: -winHalf, y: 0.04, z: halfZ - 3.2 },
    { x: -winHalf, y: 0.04, z: halfZ - 0.4 },
    { x: winHalf, y: 0.04, z: halfZ - 0.4 },
    { x: winHalf, y: 0.04, z: halfZ - 3.2 },
    "#16242e",
  );
  glowKit.quad(
    { x: 3.1, y: 6.2, z: viewZ - 0.03 },
    { x: 3.1, y: 7.4, z: viewZ - 0.03 },
    { x: 4.3, y: 7.4, z: viewZ - 0.03 },
    { x: 4.3, y: 6.2, z: viewZ - 0.03 },
    "#ffe9a8",
  );

  // Collision: outer walls, column, fireplace, table, chest and armor stand.
  const wallsKit = new MeshKit();
  const deckKit = new MeshKit();
  const cT = 0.25;
  wallsKit.box(0, height / 2, -halfZ - cT, halfX + cT, height / 2, cT, 0, "#fff");
  wallsKit.box(0, height / 2, halfZ + cT, halfX + cT, height / 2, cT, 0, "#fff");
  wallsKit.box(-halfX - cT, height / 2, 0, cT, height / 2, halfZ + cT, 0, "#fff");
  wallsKit.box(halfX + cT, height / 2, 0, cT, height / 2, halfZ + cT, 0, "#fff");
  wallsKit.box(0, 3.5, 0, 0.6, 3.5, 0.6, 0, "#fff");
  wallsKit.box(-6.15, 1.1, 0, 0.35, 1.1, 1.3, 0, "#fff");
  wallsKit.box(2.8, 0.45, 2.2, 0.9, 0.45, 0.45, 0, "#fff");
  wallsKit.box(5.8, 0.35, -2.5, 0.6, 0.35, 0.35, 0, "#fff");
  wallsKit.box(-4.5, 0.9, -5.2, 0.35, 0.9, 0.35, 0, "#fff");
  deckKit.box(0, -0.1, 0, halfX + cT, 0.1, halfZ + cT, 0, "#fff");
  const walls = translateGeometry(wallsKit.build(), pocket);
  const deck = translateGeometry(deckKit.build(), pocket);

  const solid = interiorMaterial();
  const glow = glowMaterial();
  const group = new THREE.Group();
  group.name = "interior:castelo";
  group.position.set(pocket.x, pocket.y, pocket.z);
  const visualGeometry = kit.build();
  bakeLighting(visualGeometry, {
    sun: [0.1, 0.45, 0.88],
    ambient: 0.38,
    sunStrength: 0.82,
    height,
    lights: [
      { x: -5.6, y: 0.7, z: 0, color: FIRE, intensity: 0.55, radius: 6.5 },
      { x: -3.5, y: 3.85, z: -halfZ + 0.2, color: WARM, intensity: 0.35, radius: 5 },
      { x: 3.5, y: 3.85, z: -halfZ + 0.2, color: WARM, intensity: 0.35, radius: 5 },
      { x: halfX - 0.2, y: 3.85, z: 0, color: WARM, intensity: 0.35, radius: 5 },
      { x: 0, y: 3.4, z: halfZ - 0.5, color: COOL, intensity: 0.4, radius: 9 },
    ],
  });
  const glowGeometry = glowKit.build();
  group.add(
    basicMesh(visualGeometry, solid, "castelo-interior:stone"),
    basicMesh(glowGeometry, glow, "castelo-interior:glow"),
  );
  if (coffer) {
    const piece = basicMesh(coffer, solid, "castelo-interior:arca");
    piece.position.set(5.8, 0, -2.5);
    group.add(piece);
  }
  if (armour) {
    const piece = basicMesh(armour, solid, "castelo-interior:armadura");
    piece.position.set(-4.5, 0, -5.2);
    group.add(piece);
  }
  return {
    group,
    walls,
    deck,
    dispose() {
      visualGeometry.dispose();
      glowGeometry.dispose();
      walls.dispose();
      deck.dispose();
      solid.dispose();
      glow.dispose();
    },
  };
}

/** The rideable Santa Justa cabin: open-sided wood and brass, origin on its floor. */
export function buildLiftCabin(sculpts?: Sculpts): { group: THREE.Group; dispose(): void } {
  const shape = sculpts?.get("santa-justa-cabin");
  if (shape) {
    const group = new THREE.Group();
    group.name = "santa-justa:ride-cabin";
    const material = new THREE.MeshBasicMaterial({ vertexColors: true });
    group.add(basicMesh(shape, material, "santa-justa:woodwork"));
    return { group, dispose: () => material.dispose() };
  }
  const kit = new MeshKit();
  const WOOD = "#6e4426";
  const DARK_WOOD = "#4b2f1c";
  const ROOF = "#5e3b22";
  const BRASS = "#c9a24a";
  kit.box(0, -0.08, 0, 1.45, 0.08, 1.25, 0, DARK_WOOD);
  kit.box(0, 2.95, 0, 1.5, 0.1, 1.3, 0, ROOF);
  for (const [x, z] of [
    [-1.4, -1.2],
    [1.4, -1.2],
    [-1.4, 1.2],
    [1.4, 1.2],
  ] as const)
    kit.box(x, 1.5, z, 0.07, 1.5, 0.07, 0, WOOD);
  for (const z of [-1.22, 1.22]) {
    kit.box(0, 0.6, z, 1.4, 0.45, 0.05, 0, WOOD);
    kit.box(0, 1.08, z, 1.4, 0.04, 0.06, 0, BRASS);
  }
  for (const x of [-1.42, 1.42]) {
    kit.box(x, 0.6, 0, 0.05, 0.45, 1.2, 0, WOOD);
    kit.box(x, 1.08, 0, 0.06, 0.04, 1.2, 0, BRASS);
  }
  kit.box(0, 2.82, 0, 0.16, 0.04, 0.16, 0, "#ffe6b0");
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const geometry = kit.build();
  bakeLighting(geometry, {
    sun: [0.2, 0.9, 0.3],
    ambient: 0.55,
    sunStrength: 0.55,
    height: 3,
    lights: [{ x: 0, y: 2.7, z: 0, color: WARM, intensity: 0.25, radius: 3 }],
  });
  const group = new THREE.Group();
  group.name = "santa-justa:ride-cabin";
  group.add(basicMesh(geometry, material, "santa-justa:ride-cabin"));
  return {
    group,
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/** Collision for the upper walkway of Santa Justa: deck plus railings. */
export function buildLiftWalkway(lift: LiftAnchor): {
  walls: THREE.BufferGeometry;
  deck: THREE.BufferGeometry;
  dispose(): void;
} {
  const wallsKit = new MeshKit();
  const deckKit = new MeshKit();
  const { minX, maxX, minZ, maxZ } = lift.walkway;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const halfX = (maxX - minX) / 2;
  const halfZ = (maxZ - minZ) / 2;
  deckKit.box(cx, lift.topY - 0.1, cz, halfX, 0.1, halfZ, 0, "#fff");
  const rail = 1.1;
  const t = 0.08;
  wallsKit.box(cx, lift.topY + rail / 2, minZ, halfX, rail / 2, t, 0, "#fff");
  wallsKit.box(cx, lift.topY + rail / 2, maxZ, halfX, rail / 2, t, 0, "#fff");
  wallsKit.box(minX, lift.topY + rail / 2, cz, t, rail / 2, halfZ, 0, "#fff");
  const walls = wallsKit.build();
  const deck = deckKit.build();
  return {
    walls,
    deck,
    dispose() {
      walls.dispose();
      deck.dispose();
    },
  };
}
