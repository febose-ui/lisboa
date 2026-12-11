import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../../contracts";
import { MeshKit, centroid, kitMesh, samePoint, signedArea, type KitMaterials } from "./kit";

/**
 * Landmarks rebuilt on their own OpenStreetMap footprints (© OpenStreetMap
 * contributors, ODbL 1.0): Castelo de São Jorge and the Jerónimos monastery.
 * The streamed extrusions of those footprints are removed from their chunks
 * (see `registry.ts`) and replaced with these original stone models.
 */

export const CASTLE_CENTRE: Vec2 = { x: 263.6, z: -693.6 };
export const JERONIMOS_CENTRE: Vec2 = { x: -6086.1, z: 1071.2 };

/** Castle parts: mapped towers and castle walls on the São Jorge hill. */
export function isCastlePart(area: GeoArea) {
  const c = centroid(area.footprint.outer);
  if (Math.hypot(c.x - CASTLE_CENTRE.x, c.z - CASTLE_CENTRE.z) > 190) return false;
  const tags = area.tags;
  return (
    tags.wall === "castle_wall" ||
    (tags.historic !== undefined && tags.man_made === "tower") ||
    area.id === "way/211288191"
  );
}

/** The monastery outline and the church of Santa Maria de Belém. */
export const JERONIMOS_IDS = new Set(["relation/11318401", "relation/11318402"]);

function ringOf(area: GeoArea) {
  const ring = area.footprint.outer;
  return ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!) ? ring.slice(0, -1) : ring;
}

function groundRange(ring: readonly Vec2[], sampler: TerrainSampler, fallback: number) {
  let min = Infinity;
  let max = -Infinity;
  for (const p of ring) {
    const h = sampler.getHeightAt(p.x, p.z);
    if (h === undefined) continue;
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  if (!Number.isFinite(min)) return { min: fallback, max: fallback };
  return { min, max };
}

/** Outward unit normal of edge a→b for a ring with the given signed area. */
export function outwardNormal(a: Vec2, b: Vec2, area: number): Vec2 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  // Positive signed area in game X/Z (Z south) puts the interior on the right.
  return area > 0 ? { x: dz / l, z: -dx / l } : { x: -dz / l, z: dx / l };
}

/** The ring pushed outward by `distance` metres, with mitres capped at twice that. */
export function offsetRing(ring: readonly Vec2[], distance: number): Vec2[] {
  const area = signedArea(ring);
  const n = ring.length;
  return ring.map((p, i) => {
    const a = outwardNormal(ring[(i - 1 + n) % n]!, p, area);
    const b = outwardNormal(p, ring[(i + 1) % n]!, area);
    const mx = a.x + b.x;
    const mz = a.z + b.z;
    const len = Math.hypot(mx, mz);
    if (len < 1e-6) return { x: p.x + a.x * distance, z: p.z + a.z * distance };
    // Mitre length grows as 1/cos(half angle); cap it so sharp spurs stay tidy.
    const cos = len / 2;
    const scale = Math.min(2, 1 / Math.max(cos, 0.5)) * distance;
    return { x: p.x + (mx / len) * scale, z: p.z + (mz / len) * scale };
  });
}

/** Darken stone towards the foot of the walls: rain splash, lichen and shade. */
function weatherBase(geometry: THREE.BufferGeometry, low: number, high: number, amount: number) {
  const position = geometry.getAttribute("position");
  const color = geometry.getAttribute("color");
  if (!color) return;
  for (let i = 0; i < position.count; i++) {
    const t = Math.min(1, Math.max(0, (position.getY(i) - low) / (high - low)));
    const k = 1 - amount * (1 - t * t * (3 - 2 * t));
    color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
  }
  color.needsUpdate = true;
}

export interface BuiltFootprintLandmark {
  readonly group: THREE.Group;
  /** World-space collision surfaces (walls). */
  readonly walls: THREE.BufferGeometry;
  readonly parts: number;
  dispose(): void;
}

const CASTLE_STONE = ["#b9ad96", "#ada08a", "#c2b7a0", "#a89c86"];

/** Castelo de São Jorge: crenellated towers and curtain walls on the mapped footprints. */
export function buildCastle(
  parts: readonly GeoArea[],
  sampler: TerrainSampler,
  materials: KitMaterials,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  const walls = new MeshKit();
  let keep: { x: number; z: number; top: number } | undefined;
  parts.forEach((part, index) => {
    const ring = ringOf(part);
    if (ring.length < 3) return;
    const ground = groundRange(ring, sampler, 90);
    const tower = part.tags.man_made === "tower";
    const isKeep = /menagem/i.test(part.tags.name ?? "");
    const height = isKeep ? 24 : tower ? 17 : 11;
    const top = ground.max + height;
    const colour = CASTLE_STONE[index % CASTLE_STONE.length]!;
    kit.prism(ring, ground.min - 4, top, colour, "#8f8574");
    walls.prism(ring, ground.min - 4, top, colour, null);
    // Battered plinth where the wall meets the rock, and a string course below
    // the parapet, so the long curtains read as masonry rather than flat slabs.
    kit.prism(offsetRing(ring, 0.75), ground.min - 4, ground.max + 2.4, "#968a74", "#a3977f");
    kit.prism(offsetRing(ring, 0.22), top - 1.75, top - 1.3, "#d3c8b1", "#d3c8b1");
    // Parapet lip, then merlons around the whole top.
    kit.merlons(ring, top, "#c9bea8", tower ? 2.2 : 2.6, 1, 1.3);
    // Arrow slits on towers.
    if (tower) {
      const area = signedArea(ring);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 4) continue;
        const n = outwardNormal(a, b, area);
        const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
        for (const y of [top - 5, top - 11]) {
          if (y < ground.max + 2) continue;
          kit.box(
            (a.x + b.x) / 2 + n.x * 0.05,
            y,
            (a.z + b.z) / 2 + n.z * 0.05,
            0.25,
            1.1,
            0.06,
            yaw,
            "#2c2a26",
          );
        }
      }
    }
    if (isKeep || (!keep && tower)) {
      const c = centroid(ring);
      keep = { x: c.x, z: c.z, top: top + 1.3 };
    }
  });
  // Flag on the keep: an original two-field banner on a pole.
  const flag = new MeshKit();
  if (keep) {
    flag.box(keep.x, keep.top + 5, keep.z, 0.08, 5, 0.08, 0, "#d8d3c6");
    flag.box(keep.x + 1.25, keep.top + 8.6, keep.z, 1.25, 1.2, 0.04, 0, "#1f6b3a");
    flag.box(keep.x + 3.6, keep.top + 8.6, keep.z, 1.1, 1.2, 0.04, 0, "#c22c2c");
  }
  const group = new THREE.Group();
  group.name = "castelo-de-sao-jorge";
  const geometry = kit.build();
  let low = Infinity;
  let high = -Infinity;
  for (const part of parts) {
    const ground = groundRange(ringOf(part), sampler, 90);
    low = Math.min(low, ground.min);
    high = Math.max(high, ground.max);
  }
  if (Number.isFinite(low)) weatherBase(geometry, low - 2, high + 12, 0.24);
  const flagGeometry = flag.build();
  group.add(
    kitMesh(geometry, materials.floodlit, "castelo:stone"),
    kitMesh(flagGeometry, materials.matte, "castelo:flag", false),
  );
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    dispose() {
      geometry.dispose();
      flagGeometry.dispose();
      wallGeometry.dispose();
    },
  };
}

const LIMESTONE = "#e4dac3";
const LIMESTONE_SHADE = "#cfc3a7";
const OPENING = "#3a352d";

/**
 * Jerónimos: Manueline massing on the mapped monastery and church outlines,
 * with window rows, pinnacles along the parapets, the south portal and the
 * domed tower at the church's west end.
 */
export function buildJeronimos(
  parts: readonly GeoArea[],
  sampler: TerrainSampler,
  materials: KitMaterials,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  const walls = new MeshKit();
  let church: { ring: readonly Vec2[]; top: number; ground: number } | undefined;
  for (const part of parts) {
    const ring = ringOf(part);
    if (ring.length < 3) continue;
    const ground = groundRange(ring, sampler, 8);
    const isChurch = part.tags.building === "church" || part.id === "relation/11318402";
    const top = ground.max + (isChurch ? 25 : 17);
    kit.prism(ring, ground.min - 3, top, LIMESTONE, "#b9a98a");
    walls.prism(ring, ground.min - 3, top, LIMESTONE, null);
    // Cornice band.
    const area = signedArea(ring);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2) continue;
      const n = outwardNormal(a, b, area);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      kit.box(
        (a.x + b.x) / 2 + n.x * 0.25,
        top - 0.6,
        (a.z + b.z) / 2 + n.z * 0.25,
        len / 2,
        0.45,
        0.3,
        yaw,
        LIMESTONE_SHADE,
      );
      // Pinnacles every ~4.5 m along the parapet.
      const count = Math.floor(len / 4.5);
      for (let k = 0; k <= count; k++) {
        const t = count ? k / count : 0.5;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        kit.box(x, top + 1.4, z, 0.35, 1.4, 0.35, yaw, LIMESTONE, 0.15);
      }
      // Two rows of tall arched windows on long facades.
      if (len > 9) {
        const bays = Math.floor(len / 5.2);
        for (let k = 0; k < bays; k++) {
          const t = (k + 0.5) / bays;
          const x = a.x + (b.x - a.x) * t + n.x * 0.06;
          const z = a.z + (b.z - a.z) * t + n.z * 0.06;
          const rows = isChurch ? [ground.max + 12] : [ground.max + 4.2, ground.max + 11];
          for (const y of rows) {
            kit.box(x, y, z, 0.8, isChurch ? 3.6 : 1.7, 0.05, yaw, OPENING);
            kit.box(x, y + (isChurch ? 3.9 : 2), z, 0.55, 0.35, 0.06, yaw, OPENING, 0.2);
          }
        }
      }
    }
    if (isChurch) church = { ring, top, ground: ground.max };
  }
  // Domed bell tower at the church's west end and the south portal.
  if (church) {
    const ring = church.ring;
    const west = ring.reduce((best, p) => (p.x < best.x ? p : best), ring[0]!);
    const c = centroid(ring);
    const tower = { x: west.x + (c.x - west.x) * 0.18, z: west.z + (c.z - west.z) * 0.18 };
    const base = church.ground;
    kit.box(tower.x, base + 18, tower.z, 5, 18, 5, 0.3, LIMESTONE);
    kit.box(tower.x, base + 38, tower.z, 4.2, 2, 4.2, 0.3, LIMESTONE_SHADE);
    for (let k = 0; k < 6; k++) {
      kit.box(
        tower.x,
        base + 40.6 + k * 1.1,
        tower.z,
        3.9 - k * 0.65,
        0.55,
        3.9 - k * 0.65,
        0.3 + k * 0.26,
        k % 2 ? "#cdbf9f" : LIMESTONE,
      );
    }
    kit.box(tower.x, base + 48.2, tower.z, 0.25, 1.6, 0.25, 0, LIMESTONE_SHADE);
    walls.box(tower.x, base + 18, tower.z, 5, 18, 5, 0.3, LIMESTONE);
    // Portal on the longest south-facing edge.
    const area = signedArea(ring);
    let best: { a: Vec2; b: Vec2; len: number; n: Vec2 } | undefined;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const n = outwardNormal(a, b, area);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (n.z > 0.5 && (!best || len > best.len)) best = { a, b, len, n };
    }
    if (best) {
      const { a, b, n } = best;
      const x = (a.x + b.x) / 2 + n.x * 0.8;
      const z = (a.z + b.z) / 2 + n.z * 0.8;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      kit.box(x, base + 12, z, 4.2, 12, 0.8, yaw, "#efe6d0");
      kit.box(x + n.x * 0.5, base + 3.6, z + n.z * 0.5, 1.7, 3.6, 0.4, yaw, OPENING);
      for (let k = 0; k < 7; k++) {
        kit.box(
          x + n.x * 0.6,
          base + 9 + k * 2.2,
          z + n.z * 0.6,
          0.5,
          0.8,
          0.3,
          yaw,
          LIMESTONE_SHADE,
        );
      }
      kit.box(x, base + 25.5, z, 1.2, 1.5, 0.9, yaw, LIMESTONE, 0.1);
    }
  }
  const group = new THREE.Group();
  group.name = "mosteiro-dos-jeronimos";
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.matte, "jeronimos:stone"));
  const wallGeometry = walls.build();
  return {
    group,
    walls: wallGeometry,
    parts: parts.length,
    dispose() {
      geometry.dispose();
      wallGeometry.dispose();
    },
  };
}

/**
 * Praça do Comércio arcades: ground-floor arch rows and an attic cornice laid
 * along the plaza-facing facades of the mapped yellow Pombaline wings.
 */
export const PRACA_CENTRE: Vec2 = { x: -24.15, z: -9.15 };

export interface ArcadeFacade {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly normal: Vec2;
  readonly height: number;
}

export function pracaFacades(buildings: Iterable<GeoArea>): ArcadeFacade[] {
  const result: ArcadeFacade[] = [];
  for (const building of buildings) {
    if ((building.tags["building:colour"] ?? "").toLowerCase() !== "#dbbe39") continue;
    const ring = ringOf(building);
    const area = signedArea(ring);
    const height = Number.parseFloat(building.tags.height ?? "17") || 17;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 12) continue;
      const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      const toCentre = { x: PRACA_CENTRE.x - mid.x, z: PRACA_CENTRE.z - mid.z };
      const distance = Math.hypot(toCentre.x, toCentre.z);
      if (distance > 105 || distance < 40) continue;
      const n = outwardNormal(a, b, area);
      if ((n.x * toCentre.x + n.z * toCentre.z) / distance < 0.75) continue;
      // Skip chunk-seam edges (exactly on a 250 m grid line).
      const seam = (v: number) => Math.abs(v / 250 - Math.round(v / 250)) < 1e-4;
      if ((seam(a.x) && seam(b.x)) || (seam(a.z) && seam(b.z))) continue;
      result.push({ a, b, normal: n, height });
    }
  }
  return result;
}

export function buildPracaArcadeSkins(
  facades: readonly ArcadeFacade[],
  sampler: TerrainSampler,
  materials: KitMaterials,
): BuiltFootprintLandmark {
  const kit = new MeshKit();
  for (const { a, b, normal: n } of facades) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
    const ground = sampler.getHeightAt((a.x + b.x) / 2 + n.x * 3, (a.z + b.z) / 2 + n.z * 3) ?? 3;
    const bay = 5.6;
    const bays = Math.max(1, Math.floor(len / bay));
    const off = (t: number, out: number) => ({
      x: a.x + (b.x - a.x) * t + n.x * out,
      z: a.z + (b.z - a.z) * t + n.z * out,
    });
    // Arcade gallery: piers with round arches, dark gallery behind.
    const mid = off(0.5, 0.05);
    kit.box(mid.x, ground + 3.1, mid.z, len / 2, 3.1, 0.04, yaw, "#3b352b");
    for (let k = 0; k <= bays; k++) {
      const p = off(k / bays, 0.55);
      kit.box(p.x, ground + 2.6, p.z, 0.75, 2.6, 0.55, yaw, "#e9dcb0");
    }
    for (let k = 0; k < bays; k++) {
      const p = off((k + 0.5) / bays, 0.55);
      // Stepped round arch head.
      for (let s = 0; s < 4; s++) {
        const w = (bay / 2 - 0.75) * Math.cos((s / 4) * (Math.PI / 2));
        kit.box(p.x, ground + 5.25 + s * 0.42, p.z, bay / 2 - w, 0.21, 0.5, yaw, "#e9dcb0");
      }
    }
    // Entablature over the arcade and a white cornice at the eaves.
    const band = off(0.5, 0.6);
    kit.box(band.x, ground + 7.3, band.z, len / 2, 0.55, 0.62, yaw, "#f1e7cc");
    const cornice = off(0.5, 0.35);
    kit.box(cornice.x, ground + 16.4, cornice.z, len / 2 + 0.3, 0.45, 0.5, yaw, "#f4ecd6");
  }
  const group = new THREE.Group();
  group.name = "praca-arcades";
  const geometry = kit.build();
  group.add(kitMesh(geometry, materials.matte, "praca:arcades"));
  return {
    group,
    walls: new THREE.BufferGeometry(),
    parts: facades.length,
    dispose() {
      geometry.dispose();
    },
  };
}
