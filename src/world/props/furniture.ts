import * as THREE from "three";
import type { TerrainSampler, Vec2 } from "../../contracts";
import { CarvedStone, disposeObject3D, enableShadows } from "../landmarks/stone";
import { streetModel } from "./street-models";

/**
 * Praça do Comércio street furniture: cast-iron lamps, benches, bins, bollards
 * and the green kiosks.
 *
 * Each prop is an original merged geometry instanced over a placement list, so
 * twenty lamps cost two draw calls (iron and lit glass) instead of forty. The
 * caller supplies world positions and headings; heights come from the injected
 * terrain sampler or an explicit y.
 */
export interface PropPlacement {
  readonly x: number;
  readonly z: number;
  readonly y?: number;
  /** Radians about +Y; the prop's local +Z faces this way. */
  readonly heading?: number;
  readonly scale?: number;
}

export interface FurnitureLayout {
  readonly lamps?: readonly PropPlacement[];
  readonly benches?: readonly PropPlacement[];
  readonly bins?: readonly PropPlacement[];
  readonly bollards?: readonly PropPlacement[];
  readonly kiosks?: readonly PropPlacement[];
}

export interface FurnitureOptions {
  readonly sampler?: TerrainSampler;
  /** Emissive multiplier for the lamp glass, 0 by day to 1 at night. */
  readonly lampGlow?: number;
}

export interface FurnitureStats {
  readonly lamps: number;
  readonly benches: number;
  readonly bins: number;
  readonly bollards: number;
  readonly kiosks: number;
  readonly triangles: number;
  readonly drawCalls: number;
  readonly buildMs: number;
}

export interface BuiltFurniture {
  readonly group: THREE.Group;
  readonly layout: Required<FurnitureLayout>;
  readonly stats: FurnitureStats;
  readonly lampMaterial: THREE.MeshStandardMaterial;
  /** 0..1 emissive drive for a day/night controller. */
  setLampGlow(intensity: number): void;
}

const IRON = "#39413b";
const IRON_DARK = "#262d29";
const WOOD = "#8b5a38";
const WOOD_PALE = "#a9744c";
const KIOSK_GREEN = "#2f5a45";
const KIOSK_CREAM = "#e7ddc4";
const KIOSK_ROOF = "#7c4a36";
const GLASS = "#f6e2b7";

function ironGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0.02);
  // Base, plinth and post of the Praça candelabra.
  stone.cylinder(0.36, 0.46, 0.42, 10, { y: 0.21 }, IRON_DARK);
  stone.cylinder(0.17, 0.32, 1.25, 10, { y: 1.05 }, IRON);
  stone.cylinder(0.3, 0.34, 0.1, 10, { y: 0.55 }, IRON_DARK);
  stone.cylinder(0.23, 0.27, 0.08, 10, { y: 1.62 }, IRON_DARK);
  stone.cylinder(0.075, 0.13, 3.1, 8, { y: 2.95 }, IRON);
  // Four scroll brackets under the lantern.
  for (let index = 0; index < 4; index++) {
    const angle = (index / 4) * Math.PI * 2;
    stone.box(
      0.06,
      0.06,
      0.62,
      {
        y: 4.42,
        z: 0.38,
        rotationY: angle,
        rotationX: 0.55,
      },
      IRON_DARK,
    );
    stone.sphere(
      0.09,
      {
        x: Math.sin(angle) * 0.62,
        y: 4.68,
        z: Math.cos(angle) * 0.62,
      },
      IRON_DARK,
      5,
      4,
    );
  }
  // Lantern frame: lower and upper rings, six ribs, cap and finial.
  stone.cylinder(0.4, 0.32, 0.12, 6, { y: 4.6 }, IRON);
  stone.cylinder(0.3, 0.36, 0.12, 6, { y: 5.24 }, IRON);
  for (let index = 0; index < 6; index++) {
    const angle = (index / 6) * Math.PI * 2;
    stone.box(
      0.045,
      0.62,
      0.045,
      {
        x: Math.sin(angle) * 0.33,
        y: 4.92,
        z: Math.cos(angle) * 0.33,
        rotationY: angle,
      },
      IRON_DARK,
    );
  }
  stone.cone(0.44, 0.32, 6, { y: 5.46 }, IRON);
  stone.sphere(0.08, { y: 5.68 }, IRON_DARK, 5, 4);
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-lamp-iron";
  return geometry ?? new THREE.BufferGeometry();
}

function lampGlassGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0);
  stone.cylinder(0.3, 0.35, 0.62, 6, { y: 4.94 }, GLASS);
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-lamp-glass";
  return geometry ?? new THREE.BufferGeometry();
}

function benchGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0.03);
  // Cast-iron end frames.
  for (const side of [-1, 1]) {
    const x = side * 0.78;
    stone.box(0.09, 0.46, 0.52, { x, y: 0.23 }, IRON);
    stone.box(0.09, 0.1, 0.62, { x, y: 0.5 }, IRON_DARK);
    stone.box(0.09, 0.62, 0.1, { x, y: 0.78, z: -0.27, rotationX: -0.12 }, IRON);
    stone.box(0.09, 0.4, 0.09, { x, y: 0.62, z: 0.22 }, IRON);
    stone.sphere(0.06, { x, y: 0.62, z: 0.22 }, IRON_DARK, 5, 4);
  }
  // Five timber seat slats and three back slats.
  for (let index = 0; index < 5; index++) {
    stone.box(
      1.85,
      0.055,
      0.095,
      {
        y: 0.5,
        z: -0.22 + index * 0.11,
      },
      index % 2 === 0 ? WOOD : WOOD_PALE,
    );
  }
  for (let index = 0; index < 3; index++) {
    stone.box(
      1.85,
      0.09,
      0.06,
      {
        y: 0.66 + index * 0.13,
        z: -0.3 - index * 0.018,
        rotationX: -0.12,
      },
      index % 2 === 0 ? WOOD : WOOD_PALE,
    );
  }
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-bench";
  return geometry ?? new THREE.BufferGeometry();
}

function binGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0.02);
  stone.cylinder(0.3, 0.34, 0.72, 10, { y: 0.42 }, KIOSK_GREEN);
  stone.cylinder(0.35, 0.32, 0.12, 10, { y: 0.82 }, IRON_DARK);
  stone.cylinder(0.33, 0.36, 0.08, 10, { y: 0.06 }, IRON_DARK);
  for (let index = 0; index < 8; index++) {
    const angle = (index / 8) * Math.PI * 2;
    stone.box(
      0.035,
      0.58,
      0.035,
      {
        x: Math.sin(angle) * 0.33,
        y: 0.4,
        z: Math.cos(angle) * 0.33,
        rotationY: angle,
      },
      "#1f3a2d",
    );
  }
  stone.cone(0.3, 0.22, 10, { y: 0.94 }, IRON);
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-bin";
  return geometry ?? new THREE.BufferGeometry();
}

function bollardGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0.02);
  stone.cylinder(0.15, 0.19, 0.16, 8, { y: 0.08 }, IRON_DARK);
  stone.cylinder(0.1, 0.14, 0.72, 8, { y: 0.52 }, IRON);
  stone.cylinder(0.15, 0.13, 0.1, 8, { y: 0.9 }, IRON_DARK);
  stone.sphere(0.13, { y: 0.98 }, IRON_DARK, 6, 4);
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-bollard";
  return geometry ?? new THREE.BufferGeometry();
}

function kioskStructureGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0.03);
  stone.cylinder(2.15, 2.3, 0.28, 8, { y: 0.14 }, IRON_DARK);
  stone.cylinder(1.85, 1.9, 2.7, 8, { y: 1.63 }, KIOSK_GREEN);
  // Cream cornice and service counters.
  stone.cylinder(2.1, 2.0, 0.22, 8, { y: 2.98 }, KIOSK_CREAM);
  for (let index = 0; index < 3; index++) {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6;
    stone.box(
      1.5,
      0.16,
      0.5,
      {
        x: Math.sin(angle) * 1.82,
        y: 1.18,
        z: Math.cos(angle) * 1.82,
        rotationY: angle,
      },
      KIOSK_CREAM,
    );
  }
  // Copper dome and lantern cupola.
  stone.cone(2.35, 1.05, 8, { y: 3.62 }, KIOSK_ROOF);
  stone.cylinder(0.35, 0.45, 0.35, 8, { y: 4.28 }, KIOSK_CREAM);
  stone.sphere(0.38, { y: 4.55 }, KIOSK_ROOF, 8, 5);
  stone.cone(0.06, 0.5, 6, { y: 5.0 }, IRON_DARK);
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-kiosk";
  return geometry ?? new THREE.BufferGeometry();
}

function kioskGlassGeometry(): THREE.BufferGeometry {
  const stone = new CarvedStone(0);
  for (let index = 0; index < 3; index++) {
    const angle = (index / 3) * Math.PI * 2 + Math.PI / 6;
    stone.box(
      1.25,
      1.15,
      0.16,
      {
        x: Math.sin(angle) * 1.62,
        y: 1.95,
        z: Math.cos(angle) * 1.62,
        rotationY: angle,
      },
      GLASS,
    );
  }
  const geometry = stone.build();
  if (geometry) geometry.name = "praça-kiosk-glass";
  return geometry ?? new THREE.BufferGeometry();
}

function instance(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: readonly PropPlacement[],
  name: string,
  fallbackY: (placement: PropPlacement) => number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, placements.length));
  mesh.name = name;
  mesh.count = placements.length;
  const dummy = new THREE.Object3D();
  placements.forEach((placement, index) => {
    const scale = placement.scale ?? 1;
    dummy.position.set(placement.x, placement.y ?? fallbackY(placement), placement.z);
    dummy.rotation.set(0, placement.heading ?? 0, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function triangleCount(geometry: THREE.BufferGeometry, count: number): number {
  const position = geometry.getAttribute("position");
  if (!position) return 0;
  const triangles = geometry.index ? geometry.index.count / 3 : position.count / 3;
  return Math.round(triangles) * count;
}

export function buildPracaFurniture(
  layout: FurnitureLayout,
  options: FurnitureOptions = {},
): BuiltFurniture {
  const started = performance.now();
  const lamps = layout.lamps ?? [];
  const benches = layout.benches ?? [];
  const bins = layout.bins ?? [];
  const bollards = layout.bollards ?? [];
  const kiosks = layout.kiosks ?? [];
  const fallbackY = (placement: PropPlacement) =>
    options.sampler?.getHeightAt(placement.x, placement.z) ?? 0;

  const solids = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.58,
    metalness: 0.32,
  });
  const lampMaterial = new THREE.MeshStandardMaterial({
    color: "#fff0cb",
    emissive: "#ffcf7d",
    emissiveIntensity: options.lampGlow ?? 0.25,
    roughness: 0.32,
    metalness: 0,
    transparent: true,
    opacity: 0.86,
  });

  const group = new THREE.Group();
  group.name = "praca-furniture";
  const meshes: THREE.InstancedMesh[] = [];
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    placements: readonly PropPlacement[],
    name: string,
  ) => {
    if (placements.length === 0) {
      geometry.dispose();
      return;
    }
    const mesh = instance(geometry, material, placements, name, fallbackY);
    meshes.push(mesh);
    group.add(mesh);
  };

  add(streetModel("lamp") ?? ironGeometry(), solids, lamps, "furniture:lamps");
  add(
    streetModel("lamp-glass") ?? lampGlassGeometry(),
    lampMaterial,
    lamps,
    "furniture:lamp-glass",
  );
  add(streetModel("bench") ?? benchGeometry(), solids, benches, "furniture:benches");
  add(streetModel("bin") ?? binGeometry(), solids, bins, "furniture:bins");
  add(streetModel("bollard") ?? bollardGeometry(), solids, bollards, "furniture:bollards");
  add(streetModel("kiosk") ?? kioskStructureGeometry(), solids, kiosks, "furniture:kiosks");
  add(
    streetModel("kiosk-glass") ?? kioskGlassGeometry(),
    lampMaterial,
    kiosks,
    "furniture:kiosk-glass",
  );

  let triangles = 0;
  const byName = new Map<string, THREE.InstancedMesh>();
  for (const mesh of meshes) {
    byName.set(mesh.name, mesh);
    triangles += triangleCount(mesh.geometry, mesh.count);
  }
  const stats: FurnitureStats = {
    lamps: lamps.length,
    benches: benches.length,
    bins: bins.length,
    bollards: bollards.length,
    kiosks: kiosks.length,
    triangles,
    drawCalls: meshes.length,
    buildMs: performance.now() - started,
  };

  enableShadows(group);
  const glass = byName.get("furniture:lamp-glass");
  if (glass) glass.castShadow = false;

  return {
    group,
    layout: { lamps, benches, bins, bollards, kiosks },
    stats,
    lampMaterial,
    setLampGlow: (intensity: number) => {
      lampMaterial.emissiveIntensity = Math.max(0, Math.min(1, intensity));
    },
  };
}

export function disposePracaFurniture(furniture: BuiltFurniture): void {
  disposeObject3D(furniture.group);
}

export interface PracaFurnitureLayoutOptions {
  readonly centre: Vec2;
  readonly width: number;
  readonly depth: number;
  /** Adds the two lamps that flank the Rua Augusta arch. */
  readonly arch?: { readonly centre: Vec2; readonly yaw: number };
}

/**
 * Schematic Praça layout: lamps inside the three wings, benches facing the
 * square, bins at every third lamp, kiosks at the north corners, and bollards
 * along the river edge. Authored, not OSM-derived; the lead can replace any
 * placement list with surveyed furniture positions.
 */
export function pracaFurnitureLayout(
  options: PracaFurnitureLayoutOptions,
): Required<FurnitureLayout> {
  const { centre, width, depth } = options;
  const lamps: PropPlacement[] = [];
  const benches: PropPlacement[] = [];
  const bins: PropPlacement[] = [];
  const bollards: PropPlacement[] = [];
  const kiosks: PropPlacement[] = [];
  const inset = 3.2;
  const west = centre.x - width / 2 + inset;
  const east = centre.x + width / 2 - inset;
  const north = centre.z - depth / 2 + inset;
  const south = centre.z + depth / 2 - 2.4;

  for (let z = north + 10; z <= centre.z + depth / 2 - 12; z += 17) {
    lamps.push({ x: west, z, heading: Math.PI / 2 });
    lamps.push({ x: east, z, heading: -Math.PI / 2 });
  }
  const northGap = 15;
  for (let x = centre.x - width / 2 + 12; x <= centre.x + width / 2 - 12; x += 16) {
    if (Math.abs(x - centre.x) < northGap) continue;
    lamps.push({ x, z: north, heading: 0 });
  }
  if (options.arch) {
    const { centre: archCentre, yaw } = options.arch;
    const right = { x: Math.cos(yaw), z: -Math.sin(yaw) };
    const front = { x: Math.sin(yaw), z: Math.cos(yaw) };
    for (const side of [-1, 1]) {
      lamps.push({
        x: archCentre.x + right.x * side * 11 + front.x * 10,
        z: archCentre.z + right.z * side * 11 + front.z * 10,
        heading: -yaw,
      });
    }
  }
  lamps.forEach((lamp, index) => {
    if (index % 3 === 1) bins.push({ x: lamp.x, z: lamp.z + 2.6 });
  });

  for (let z = north + 22; z <= centre.z + depth / 2 - 24; z += 26) {
    benches.push({ x: centre.x - width / 2 + 6.4, z, heading: Math.PI / 2 });
    benches.push({ x: centre.x + width / 2 - 6.4, z, heading: -Math.PI / 2 });
  }
  benches.push({ x: centre.x - 26, z: centre.z + depth / 2 - 16, heading: Math.PI });
  benches.push({ x: centre.x + 18, z: centre.z + depth / 2 - 16, heading: Math.PI });

  kiosks.push({ x: centre.x - width / 2 + 14, z: north + 14, heading: Math.PI / 2 });
  kiosks.push({ x: centre.x + width / 2 - 14, z: north + 14, heading: -Math.PI / 2 });

  for (let x = centre.x - width / 2 + 8; x <= centre.x + width / 2 - 8; x += 8.5) {
    bollards.push({ x, z: south, heading: 0 });
  }

  return { lamps, benches, bins, bollards, kiosks };
}
