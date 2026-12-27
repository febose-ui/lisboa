import * as THREE from "three";
import type { Vec2 } from "../../../contracts";
import { geoToLocal } from "../../geo";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";
import type { SculptSource } from "./sculpts";

/**
 * Free-standing Lisbon monuments as original low-poly models, each pinned to
 * its mapped position (OpenStreetMap, ODbL 1.0) via `geoToLocal`.
 */
export const CRISTO_REI = geoToLocal(38.678606, -9.171337);
export const PADRAO = geoToLocal(38.69369, -9.20571);
export const SANTA_JUSTA = geoToLocal(38.71211, -9.1394);

/** OSM footprints replaced by these models. */
export const MONUMENT_IDS = new Set([
  "way/87891338", // Cristo Rei
  "way/152327819", // Padrão dos Descobrimentos
  "way/259346570", // its viewing deck
  "way/115238861", // Elevador de Santa Justa
]);

export interface BuiltMonument {
  readonly group: THREE.Group;
  readonly walls: THREE.BufferGeometry;
  /** Walkable/drivable surfaces outside the streamed terrain, if any. */
  readonly ground?: THREE.BufferGeometry;
  /** Raised floors the player walks on. */
  readonly deck?: THREE.BufferGeometry;
  /** Santa Justa: the ride between the street and the upper walkway. */
  readonly lift?: LiftAnchor;
  update?(seconds: number): void;
  dispose(): void;
}

export interface LiftAnchor {
  /** Centre of the tower. */
  readonly centre: Vec2;
  /** Cabin floor at the street and at the walkway. */
  readonly baseY: number;
  readonly topY: number;
  /** Where the player steps out on the walkway, and the way they face there. */
  readonly landing: { readonly x: number; readonly y: number; readonly z: number };
  readonly landingHeading: number;
  readonly walkway: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Hides the working cabins while the player rides their own. */
  setRide(active: boolean): void;
}

const CONCRETE_LIGHT = "#dcd8cf";
const CONCRETE_SHADE = "#c3beb2";

/** Way 1107958191, on the sampled sanctuary terrace. Legacy tiles stop north of the statue. */
export function buildCristoRei(
  materials: KitMaterials,
  plateauY = 92,
  legacy = false,
  sculpts?: SculptSource,
): BuiltMonument {
  const kit = new MeshKit();
  const ground = new MeshKit();
  const { x, z } = CRISTO_REI;
  const top = plateauY;
  if (legacy) {
    // Headland: an irregular plateau from the world edge south past the monument.
    const outline: Vec2[] = [];
    const north = 3082;
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (i / 16);
      const rx = 190 + 25 * Math.sin(i * 1.7);
      const rz = 210 + 20 * Math.cos(i * 2.3);
      outline.push({ x: x - Math.cos(a) * rx, z: Math.max(north, z + Math.sin(a) * rz - 40) });
    }
    outline.push({ x: x + 190, z: north }, { x: x - 190, z: north });
    kit.prism(outline, -2, top, "#7e7356", "#6f7c45");
    ground.prism(outline, top - 0.01, top, "#6f7c45");
  } else {
    ground.box(x, top + 0.14, z, 36, 0.16, 36, 0, "#cfcabd");
  }
  // Paved terrace around the base.
  kit.box(x, top + 0.15, z, 36, 0.15, 36, 0, "#cfcabd");
  const sculpted = sculpts?.has("cristo-rei")
    ? sculpts.model("cristo-rei", materials.floodlit, 420)
    : undefined;
  if (!sculpted) {
    // Pedestal: a tall portico of four piers with an open arch through it.
    const pedestalTop = top + 82;
    for (const [dx, dz] of [
      [-8.5, -8.5],
      [8.5, -8.5],
      [-8.5, 8.5],
      [8.5, 8.5],
    ] as const) {
      kit.box(x + dx, top + 41, z + dz, 3.6, 41, 3.6, 0, CONCRETE_LIGHT, 0.86);
    }
    for (const y of [top + 24, top + 50, top + 72]) {
      kit.box(x, y, z - 8.5, 8.5, 2.2, 3.2, 0, CONCRETE_SHADE);
      kit.box(x, y, z + 8.5, 8.5, 2.2, 3.2, 0, CONCRETE_SHADE);
      kit.box(x - 8.5, y, z, 3.2, 2.2, 8.5, 0, CONCRETE_SHADE);
      kit.box(x + 8.5, y, z, 3.2, 2.2, 8.5, 0, CONCRETE_SHADE);
    }
    kit.box(x, pedestalTop - 3, z, 13, 3, 13, 0, CONCRETE_LIGHT);
    kit.box(x, pedestalTop + 0.6, z, 10, 0.6, 10, 0, CONCRETE_SHADE);
    // The statue, arms open towards Lisbon (north): robe, torso, arms, head.
    const s = pedestalTop + 1.2;
    kit.box(x, s + 7, z, 3.6, 7, 2.6, 0, "#e4e1d9", 0.72);
    kit.box(x, s + 16, z, 2.7, 2.6, 2, 0, "#e4e1d9", 0.9);
    kit.box(x, s + 19.4, z, 13.5, 0.95, 1.1, 0, "#e9e6de");
    for (const side of [-1, 1]) {
      kit.box(x + side * 13.8, s + 19, z - 0.1, 0.7, 1.4, 0.8, 0, "#e4e1d9");
    }
    kit.box(x, s + 22.2, z, 1.25, 1.6, 1.3, 0, "#ece9e2", 0.8);
    kit.box(x, s + 24.2, z + 0.1, 1.05, 0.5, 1.1, 0, "#e4e1d9", 0.6);
  }
  const group = new THREE.Group();
  group.name = "cristo-rei";
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.matte, "cristo-rei:stone"));
  if (sculpted) {
    sculpted.position.set(x, top + 0.3, z);
    group.add(sculpted);
  }
  const walls = new MeshKit();
  for (const [dx, dz] of [
    [-8.5, -8.5],
    [8.5, -8.5],
    [-8.5, 8.5],
    [8.5, 8.5],
  ] as const) {
    walls.box(x + dx, top + 41, z + dz, 3.6, 41, 3.6, 0, CONCRETE_LIGHT);
  }
  const wallGeometry = walls.build();
  const groundGeometry = ground.build();
  return {
    group,
    walls: wallGeometry,
    ground: groundGeometry,
    dispose() {
      geometry.dispose();
      wallGeometry.dispose();
      groundGeometry.dispose();
      sculpts?.dispose();
    },
  };
}

/**
 * Padrão dos Descobrimentos: a 52 m limestone "sail" with a sword relief on
 * the landward face and a stepped prow pointing over the Tagus, plus the
 * compass rose paved into the square behind it.
 */
export function buildPadrao(
  materials: KitMaterials,
  groundY = 1.6,
  sculpts?: SculptSource,
): BuiltMonument {
  const kit = new MeshKit();
  const { x, z } = PADRAO;
  // Local +Z is the prow; it points south-south-east, square to the Belém bank.
  const yaw = 0.22;
  const local = (lx: number, lz: number) => ({
    x: x + lx * Math.cos(yaw) + lz * Math.sin(yaw),
    z: z - lx * Math.sin(yaw) + lz * Math.cos(yaw),
  });
  const g = groundY;
  const sculpted = sculpts?.has("padrao")
    ? sculpts.model("padrao", materials.floodlit, 240)
    : undefined;
  if (sculpted) {
    const c = local(0, 4);
    sculpted.position.set(c.x, g, c.z);
    sculpted.rotation.y = yaw;
  } else {
    // Base platform.
    {
      const c = local(0, 4);
      kit.box(c.x, g + 1, c.z, 11, 1, 27, yaw, "#d9d1bc");
    }
    // Main slab: tall, slightly tapering, set across the monument.
    {
      const c = local(0, -12);
      kit.box(c.x, g + 27, c.z, 10, 25, 3.2, yaw, "#ebe4d2", 0.62);
      const cap = local(0, -12);
      kit.box(cap.x, g + 53, cap.z, 6.2, 1, 2, yaw, "#e3dbc6");
    }
    // Sword and cross-guard relief on the landward (north) face.
    {
      const c = local(0, -15.4);
      kit.box(c.x, g + 24, c.z, 1.05, 19, 0.45, yaw, "#d6cdb6");
      kit.box(c.x, g + 36, c.z, 5.2, 0.9, 0.5, yaw, "#d6cdb6");
      kit.box(c.x, g + 39, c.z, 0.9, 2.2, 0.55, yaw, "#d6cdb6");
    }
    // Prow ramp with figures stepping up on both sides towards the bow.
    for (let i = 0; i < 16; i++) {
      const t = i / 15;
      const lz = -8 + t * 30;
      const half = 7.5 * (1 - t) + 1.2;
      const h = 22 * (1 - t) + 2.5;
      const c = local(0, lz);
      kit.box(c.x, g + h / 2 + 1.5, c.z, half, h / 2, 1.05, yaw, i % 2 ? "#e6dfcb" : "#ddd4bd");
      for (const side of [-1, 1]) {
        const f = local(side * (half + 0.6), lz);
        const fh = 2.6 + (i % 3) * 0.25;
        kit.box(f.x, g + h + 1.5 - 2.5 + fh / 2, f.z, 0.55, fh / 2, 0.55, yaw, "#d2c9b1", 0.7);
        const head = local(side * (half + 0.6), lz);
        kit.box(head.x, g + h + 1.5 - 2.5 + fh + 0.35, head.z, 0.32, 0.35, 0.32, yaw, "#d8cfb8");
      }
    }
    // Leading figure at the bow.
    {
      const c = local(0, 22.5);
      kit.box(c.x, g + 6.5, c.z, 0.9, 3, 0.9, yaw, "#d2c9b1", 0.75);
      kit.box(c.x, g + 10, c.z, 0.5, 0.5, 0.5, yaw, "#d8cfb8");
    }
  }
  // Compass rose in the square inland of the monument.
  const rose = new MeshKit();
  {
    const c = local(0, -95);
    const r = 24;
    for (let i = 0; i < 32; i++) {
      const a0 = (i / 32) * Math.PI * 2;
      const a1 = ((i + 1) / 32) * Math.PI * 2;
      rose.tri(
        c.x,
        g + 0.06,
        c.z,
        c.x + Math.cos(a1) * r,
        g + 0.06,
        c.z + Math.sin(a1) * r,
        c.x + Math.cos(a0) * r,
        g + 0.06,
        c.z + Math.sin(a0) * r,
        i % 2 ? "#e9e2cf" : "#c9b48a",
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const len = i % 2 ? r * 0.6 : r * 0.95;
      const w = i % 2 ? 1.4 : 2.4;
      const p = { x: c.x + Math.cos(a) * len, z: c.z + Math.sin(a) * len };
      const left = { x: c.x - Math.sin(a) * w, z: c.z + Math.cos(a) * w };
      const right = { x: c.x + Math.sin(a) * w, z: c.z - Math.cos(a) * w };
      rose.tri(left.x, g + 0.09, left.z, p.x, g + 0.09, p.z, c.x, g + 0.09, c.z, "#7a3b2a");
      rose.tri(c.x, g + 0.09, c.z, p.x, g + 0.09, p.z, right.x, g + 0.09, right.z, "#2f3e52");
    }
  }
  const group = new THREE.Group();
  group.name = "padrao-dos-descobrimentos";
  const geometry = kit.build();
  const roseGeometry = rose.build();
  group.add(
    sculpted ?? kitMesh(geometry, materials.floodlit, "padrao:stone"),
    kitMesh(roseGeometry, materials.matte, "padrao:rose", false),
  );
  const walls = new MeshKit();
  {
    const c = local(0, 4);
    walls.box(c.x, g + 6, c.z, 11, 6, 27, yaw, "#fff");
  }
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    dispose() {
      geometry.dispose();
      roseGeometry.dispose();
      wallGeometry.dispose();
      sculpts?.dispose();
    },
  };
}

/**
 * Elevador de Santa Justa: a 45 m neo-Gothic iron tower with pointed-arch
 * lattice panels, two cabins that ride up and down, a lookout crown and the
 * walkway to the Carmo terrace on the west side.
 */
export function buildSantaJusta(
  materials: KitMaterials,
  groundY = 20.8,
  sculpts?: SculptSource,
): BuiltMonument {
  const iron = new MeshKit();
  const { x, z } = SANTA_JUSTA;
  const g = groundY;
  const half = 4.2;
  const IRON = "#5d6265";
  const IRON_LIGHT = "#80868a";
  const sculpted = sculpts?.has("santa-justa")
    ? sculpts.model("santa-justa", materials.iron, 170)
    : undefined;
  if (!sculpted) {
    // Corner columns.
    for (const [dx, dz] of [
      [-half, -half],
      [half, -half],
      [-half, half],
      [half, half],
    ] as const) {
      iron.box(x + dx, g + 21, z + dz, 0.45, 21, 0.45, 0, IRON);
    }
    // Floor bands and pointed-arch lattice on each face.
    for (let level = 0; level < 7; level++) {
      const y = g + 2 + level * 6;
      for (const [ax, az, bx, bz] of [
        [-half, -half, half, -half],
        [half, -half, half, half],
        [half, half, -half, half],
        [-half, half, -half, -half],
      ] as const) {
        const a = { x: x + ax, y, z: z + az };
        const b = { x: x + bx, y, z: z + bz };
        iron.beam(a, b, 0.3, 0.45, IRON_LIGHT);
        const midTop = { x: (a.x + b.x) / 2, y: y + 5.2, z: (a.z + b.z) / 2 };
        iron.beam(a, midTop, 0.16, 0.16, IRON);
        iron.beam(b, midTop, 0.16, 0.16, IRON);
        const quarter = (t: number) => ({ x: a.x + (b.x - a.x) * t, y, z: a.z + (b.z - a.z) * t });
        iron.beam(quarter(0.25), { ...quarter(0.25), y: y + 4 }, 0.1, 0.1, IRON);
        iron.beam(quarter(0.75), { ...quarter(0.75), y: y + 4 }, 0.1, 0.1, IRON);
      }
    }
    // Lookout crown: wider platform, railing, small lantern storey and spire.
    iron.box(x, g + 42.5, z, half + 1.4, 0.3, half + 1.4, 0, IRON_LIGHT);
    iron.box(x, g + 44.6, z, half - 0.8, 1.8, half - 0.8, 0, IRON);
    iron.box(x, g + 47.2, z, 1.6, 0.8, 1.6, 0, IRON_LIGHT, 0.4);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      iron.box(
        x + Math.cos(a) * (half + 1.3),
        g + 43.4,
        z + Math.sin(a) * (half + 1.3),
        0.08,
        0.6,
        0.08,
        0,
        IRON,
      );
    }
    // Walkway west to Largo do Carmo.
    const walkY = g + 36;
    iron.box(x - half - 13, walkY, z - 1.5, 13, 0.5, 1.6, 0, IRON_LIGHT);
    iron.box(x - half - 13, walkY + 1.4, z - 3, 13, 0.08, 0.06, 0, IRON);
    iron.box(x - half - 13, walkY + 1.4, z, 13, 0.08, 0.06, 0, IRON);
    for (let k = 0; k < 7; k++) {
      const px = x - half - 2 - k * 3.8;
      iron.beam(
        { x: px, y: walkY - 0.5, z: z - 3 },
        { x: px + 1.9, y: walkY - 2.4, z: z - 3 },
        0.12,
        0.12,
        IRON,
      );
      iron.beam({ x: px, y: walkY - 0.5, z }, { x: px + 1.9, y: walkY - 2.4, z }, 0.12, 0.12, IRON);
    }
  }
  // Cabins (wood and glass), animated.
  const cabin = new MeshKit();
  cabin.box(0, 1.6, 0, 1.6, 1.6, 1.4, 0, "#6e4426");
  cabin.box(0, 2.1, 1.42, 1.3, 0.8, 0.02, 0, "#a9c4cf");
  cabin.box(0, 2.1, -1.42, 1.3, 0.8, 0.02, 0, "#a9c4cf");
  const cabinGeometry = cabin.build();
  const cabins = [-1.9, 1.9].map((dx) => {
    const mesh = sculpts?.has("santa-justa-cabin")
      ? sculpts.model("santa-justa-cabin", materials.matte, 260)
      : kitMesh(cabinGeometry, materials.matte, "santa-justa:cabin");
    mesh.position.set(x + dx, g, z);
    return mesh;
  });
  const group = new THREE.Group();
  group.name = "elevador-de-santa-justa";
  const geometry = iron.build();
  sculpted?.position.set(x, g, z);
  group.add(sculpted ?? kitMesh(geometry, materials.iron, "santa-justa:iron"), ...cabins);
  const walls = new MeshKit();
  walls.box(x, g + 21, z, half + 0.45, 21, half + 0.45, 0, IRON);
  // The upper walkway: the sculpt's floor is at 32.15 m, the stand-in's at 36.5 m.
  const walkway = sculpted
    ? { y: g + 32.15, minX: x - 30.6, minZ: z - 1.6, maxZ: z + 1.6 }
    : { y: g + 36.5, minX: x - 30.2, minZ: z - 3.1, maxZ: z + 0.1 };
  const maxX = x - half - 0.45;
  const middle = { x: (walkway.minX + maxX) / 2, z: (walkway.minZ + walkway.maxZ) / 2 };
  const reach = { x: (maxX - walkway.minX) / 2, z: (walkway.maxZ - walkway.minZ) / 2 };
  const floor = new MeshKit();
  floor.box(middle.x, walkway.y - 0.1, middle.z, reach.x, 0.1, reach.z, 0, IRON);
  // Rails on both sides and at the closed Carmo end, above head height so
  // nobody vaults over them into the street.
  for (const side of [walkway.minZ, walkway.maxZ])
    walls.box(middle.x, walkway.y + 1.2, side, reach.x, 1.2, 0.08, 0, IRON);
  walls.box(walkway.minX, walkway.y + 1.2, middle.z, 0.08, 1.2, reach.z, 0, IRON);
  const wallGeometry = walls.build();
  const deckGeometry = floor.build();
  let clock = 0;
  return {
    group,
    walls: wallGeometry,
    deck: deckGeometry,
    lift: {
      centre: { x, z },
      baseY: g + 0.4,
      topY: walkway.y,
      landing: { x: maxX - 2.6, y: walkway.y, z: middle.z },
      landingHeading: Math.PI / 2,
      walkway: { minX: walkway.minX, maxX, minZ: walkway.minZ, maxZ: walkway.maxZ },
      setRide(active) {
        for (const mesh of cabins) mesh.visible = !active;
      },
    },
    update(seconds) {
      clock += seconds;
      cabins.forEach((mesh, i) => {
        const phase = (clock / 40 + i * 0.5) % 1;
        const t = phase < 0.5 ? phase * 2 : 2 - phase * 2;
        const eased = t * t * (3 - 2 * t);
        mesh.position.y = g + 0.4 + eased * 31;
      });
    },
    dispose() {
      geometry.dispose();
      cabinGeometry.dispose();
      wallGeometry.dispose();
      deckGeometry.dispose();
      sculpts?.dispose();
    },
  };
}
