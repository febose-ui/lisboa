import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../../contracts";
import { MeshKit, centroid, kitMesh, samePoint, signedArea, type KitMaterials } from "./kit";
import type { SculptSource } from "./sculpts";

/**
 * OpenStreetMap construction sites (`building=construction`, © OpenStreetMap
 * contributors, ODbL 1.0) rebuilt as unfinished frames behind site hoardings:
 * concrete slabs and columns, rebar, partial masonry, scaffolding and netting,
 * material piles, and a tower crane where the site is large enough.
 */

export interface ConstructionPlan {
  readonly storeys: number;
  readonly storeyHeight: number;
  readonly foundHeight: number;
  readonly kind: string;
}

const CONCRETE = ["#b9b3a5", "#b0aa9c", "#c2bcae"];
const CONCRETE_DARK = "#93907f";
const REBAR = "#7d4934";
const BRICK = "#a8644c";
const BLOCK = "#cac3b4";
const STEEL = "#8d9498";
const STEEL_DARK = "#596266";
const NETTING = "#71907f";
const PLYWOOD = "#b58d5c";
const YELLOW = "#dba527";
const HOARDING = ["#436a77", "#3a5f6c", "#d5d0c2", "#567166", "#4c5f69"];
const MIN_FRAME_AREA = 24;

export interface BuiltSite {
  readonly group: THREE.Group;
  readonly walls: THREE.BufferGeometry;
  finish?: () => void;
  upgrade(source: SculptSource): void;
  update(seconds: number, focus: Vec2, scale: number): void;
  dispose(): void;
}

export function isConstructionArea(area: GeoArea) {
  return area.tags.building === "construction" || area.tags.construction !== undefined;
}

function openRing(ring: readonly Vec2[]) {
  return ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!) ? ring.slice(0, -1) : ring;
}

function outwardNormal(a: Vec2, b: Vec2, area: number): Vec2 {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const length = Math.hypot(dx, dz) || 1;
  return area > 0 ? { x: dz / length, z: -dx / length } : { x: -dz / length, z: dx / length };
}

function insideRing(point: Vec2, ring: readonly Vec2[]) {
  let inside = false;
  let previous = ring.at(-1);
  for (const current of ring) {
    if (
      previous &&
      current.z > point.z !== previous.z > point.z &&
      point.x <
        ((previous.x - current.x) * (point.z - current.z)) / (previous.z - current.z) + current.x
    )
      inside = !inside;
    previous = current;
  }
  return inside;
}

function hashString(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function random(seed: number) {
  let state = seed || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function constructionPlan(area: GeoArea): ConstructionPlan {
  const tags = area.tags;
  const kind = (tags.construction ?? tags["building:construction"] ?? "yes").toLowerCase();
  const levels = Number.parseFloat(tags["building:levels"] ?? "");
  const height = Number.parseFloat(tags.height ?? "");
  let storeys: number;
  if (Number.isFinite(levels) && levels >= 1) storeys = Math.round(levels);
  else if (Number.isFinite(height) && height > 2.5) storeys = Math.round(height / 3.1);
  else if (/apart|resid|dwelling|flat/.test(kind)) storeys = 4;
  else if (/school|office|commercial|hotel|retail/.test(kind)) storeys = 3;
  else if (/house|detached|terrace/.test(kind)) storeys = 2;
  else if (/industrial|warehouse|garage|shed/.test(kind)) storeys = 1;
  else storeys = 3;
  storeys = Math.min(9, Math.max(1, storeys));
  const storeyHeight = 3.05;
  return { storeys, storeyHeight, foundHeight: storeys * storeyHeight + 0.35, kind };
}

export function siteCentre(areas: readonly GeoArea[]): Vec2 {
  let best: readonly Vec2[] = [];
  let bestArea = -1;
  for (const area of areas) {
    const ring = openRing(area.footprint.outer);
    const size = Math.abs(signedArea(ring));
    if (size > bestArea) {
      bestArea = size;
      best = ring;
    }
  }
  if (!best.length) return { x: 0, z: 0 };
  return centroid(best);
}

function medianHeight(sampler: TerrainSampler, points: readonly Vec2[], fallback: number) {
  const heights: number[] = [];
  for (const point of points) {
    const height = sampler.getHeightAt(point.x, point.z);
    if (height !== undefined && Number.isFinite(height)) heights.push(height);
  }
  if (!heights.length) return fallback;
  heights.sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)]!;
}

interface CranePlan {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly dir: Vec2;
}

function planCrane(
  ring: readonly Vec2[],
  plan: ConstructionPlan,
  seed: number,
  rand: () => number,
): CranePlan | undefined {
  if (plan.storeys < 2) return undefined;
  const centre = centroid(ring);
  const area = Math.abs(signedArea(ring));
  let longest = 0;
  let mid: Vec2 = centre;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length > longest) {
      longest = length;
      mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    }
  }
  if (!(area >= 90 || plan.storeys >= 3 || longest >= 14 || rand() < 0.55)) return undefined;
  const vertex = ring[Math.floor(rand() * ring.length) % ring.length]!;
  const x = centre.x + (vertex.x - centre.x) * 0.48;
  const z = centre.z + (vertex.z - centre.z) * 0.48;
  const dx = mid.x - x;
  const dz = mid.z - z;
  const length = Math.hypot(dx, dz) || 1;
  const dir = { x: dx / length, z: dz / length };
  return {
    x,
    z,
    dir,
    yaw: Math.atan2(-dir.x, -dir.z),
    scale: Math.min(1.45, Math.max(0.7, (plan.foundHeight + 10) / 30)),
  };
}

function addHoarding(
  structure: MeshKit,
  kit: MeshKit,
  walls: MeshKit,
  ring: readonly Vec2[],
  baseY: number,
  seed: number,
  gateEdge: number,
) {
  const area = signedArea(ring);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 0.05) continue;
    const n = outwardNormal(a, b, area);
    const offset = 0.34;
    const ax = a.x + n.x * offset;
    const az = a.z + n.z * offset;
    const bx = b.x + n.x * offset;
    const bz = b.z + n.z * offset;
    const yaw = Math.atan2(bx - ax, bz - az);
    const bays = Math.max(1, Math.round(length / 4.3));
    const bayLength = length / bays;
    const gateBay = i === gateEdge ? Math.floor(bays / 2) : -1;
    walls.box(
      (ax + bx) / 2,
      baseY + 0.6,
      (az + bz) / 2,
      0.075,
      1.85,
      length / 2 + 0.02,
      yaw,
      STEEL,
    );
    for (let k = 0; k < bays; k++) {
      const t = (k + 0.5) / bays;
      const px = ax + (bx - ax) * t;
      const pz = az + (bz - az) * t;
      const gate = k === gateBay;
      const colour = gate ? "#5d696d" : HOARDING[(seed + i * 3 + k * 2) % HOARDING.length]!;
      const band = gate ? "#8e989a" : "#e4e0d4";
      structure.box(px, baseY + 0.6, pz, 0.075, 1.85, bayLength / 2 + 0.02, yaw, colour);
      kit.box(
        px + n.x * 0.085,
        baseY + 2.27,
        pz + n.z * 0.085,
        0.03,
        0.15,
        bayLength / 2,
        yaw,
        band,
      );
      if (gate) {
        kit.box(
          px + n.x * 0.09,
          baseY + 1.08,
          pz + n.z * 0.09,
          0.02,
          0.07,
          bayLength * 0.36,
          yaw,
          "#cdc8ba",
        );
      }
      const qx = ax + (bx - ax) * (k / bays);
      const qz = az + (bz - az) * (k / bays);
      for (const target of [kit, walls])
        target.box(qx, baseY + 0.85, qz, 0.11, 2.05, 0.11, yaw, STEEL_DARK);
      kit.box(qx + n.x * 0.11, baseY + 0.22, qz + n.z * 0.11, 0.2, 0.22, 0.42, yaw, CONCRETE_DARK);
    }
    const ex = bx;
    const ez = bz;
    for (const target of [kit, walls])
      target.box(ex, baseY + 0.85, ez, 0.11, 2.05, 0.11, yaw, STEEL_DARK);
  }
}

function addFrame(
  structure: MeshKit,
  kit: MeshKit,
  ring: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  baseY: number,
  plan: ConstructionPlan,
  crane: CranePlan | undefined,
  rand: () => number,
  seed: number,
) {
  const area = signedArea(ring);
  const centre = centroid(ring);
  const { storeys, storeyHeight } = plan;
  const topSlab = baseY + storeys * storeyHeight;
  for (let level = 1; level <= storeys; level++) {
    const y = baseY + level * storeyHeight;
    const colour = CONCRETE[(level + seed) % CONCRETE.length]!;
    structure.prism(ring, y, y + 0.24, colour, colour, holes);
  }
  const columnColour = CONCRETE[(seed + 1) % CONCRETE.length]!;
  const column = (x: number, z: number, yaw: number, extra = 0.98) => {
    const top = baseY + storeys * storeyHeight + extra;
    const bottom = baseY - 0.6;
    structure.box(x, (top + bottom) / 2, z, 0.21, (top - bottom) / 2, 0.21, yaw, columnColour);
    kit.box(x, top + 0.44, z, 0.035, 0.46, 0.035, 0, REBAR);
    kit.box(x, top + 0.44, z, 0.046, 0.46, 0.046, Math.PI / 2, REBAR);
  };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 1.2) continue;
    const n = outwardNormal(a, b, area);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const count = Math.max(1, Math.round(length / 4.6));
    for (let k = 0; k < count; k++) {
      const t = k / count;
      const x = a.x + (b.x - a.x) * t - n.x * 0.18;
      const z = a.z + (b.z - a.z) * t - n.z * 0.18;
      if (crane && Math.hypot(x - crane.x, z - crane.z) < 2.6) continue;
      column(x, z, yaw);
    }
    // Starter bars around the top slab.
    if (rand() > 0.15) {
      const bars = Math.max(2, Math.round(length / 2.8));
      for (let k = 0; k < bars; k++) {
        const t = (k + 0.5) / bars;
        const x = a.x + (b.x - a.x) * t - n.x * 0.14;
        const z = a.z + (b.z - a.z) * t - n.z * 0.14;
        kit.box(x, topSlab + 0.6, z, 0.028, 0.36, 0.028, yaw, REBAR);
      }
    }
  }
  // Interior columns on a coarse grid inside the footprint.
  const xs = ring.map((p) => p.x);
  const zs = ring.map((p) => p.z);
  const width = Math.max(...xs) - Math.min(...xs);
  const depth = Math.max(...zs) - Math.min(...zs);
  for (const fx of [-0.27, 0, 0.27]) {
    for (const fz of [-0.27, 0, 0.27]) {
      if (fx === 0 && fz === 0) continue;
      const x = centre.x + fx * width;
      const z = centre.z + fz * depth;
      if (!insideRing({ x, z }, ring)) continue;
      if (holes.some((hole) => insideRing({ x, z }, hole))) continue;
      if (crane && Math.hypot(x - crane.x, z - crane.z) < 3.2) continue;
      let nearest = Infinity;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.min(
          1,
          Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)),
        );
        nearest = Math.min(nearest, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
      }
      if (nearest < 2.6) continue;
      column(x, z, 0, 0.98);
    }
  }
  // Partial masonry on the upper two storeys and the roof slab.
  const spaces = [storeys - 2, storeys - 1].filter((space) => space >= 0);
  spaces.forEach((space, spaceIndex) => {
    const floor = baseY + space * storeyHeight + (space === 0 ? 0.02 : 0.24);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length < 2.2) continue;
      if (rand() > (spaceIndex === spaces.length - 1 ? 0.62 : 0.42)) continue;
      const n = outwardNormal(a, b, area);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const share = 0.35 + rand() * 0.4;
      const start = rand() * (1 - share);
      const t = start + share / 2;
      const x = a.x + (b.x - a.x) * t - n.x * 0.17;
      const z = a.z + (b.z - a.z) * t - n.z * 0.17;
      const wallHeight = 1.4 + rand() * 1.05;
      structure.box(
        x,
        floor + wallHeight / 2,
        z,
        0.11,
        wallHeight / 2,
        (length * share) / 2,
        yaw,
        spaceIndex % 2 ? BRICK : BLOCK,
      );
      kit.box(
        x,
        floor + wallHeight + 0.16,
        z,
        0.04,
        0.16,
        (length * share) / 2 - 0.1,
        yaw,
        CONCRETE_DARK,
      );
    }
  });
  // Low blockwork on the roof slab and two formwork panels.
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length < 2.4 || rand() > 0.4) continue;
    const n = outwardNormal(a, b, area);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    const share = 0.45 + rand() * 0.35;
    const t = rand() * (1 - share) + share / 2;
    const x = a.x + (b.x - a.x) * t - n.x * 0.18;
    const z = a.z + (b.z - a.z) * t - n.z * 0.18;
    const height = 0.75 + rand() * 0.55;
    structure.box(
      x,
      topSlab + 0.24 + height / 2,
      z,
      0.11,
      height / 2,
      (length * share) / 2,
      yaw,
      BLOCK,
    );
    kit.box(x, topSlab + 0.24 + height + 0.22, z, 0.032, 0.22, 0.032, yaw, REBAR);
  }
  let edgeIndex = 0;
  let bestLength = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    if (length > bestLength) {
      bestLength = length;
      edgeIndex = i;
    }
  }
  const pa = ring[edgeIndex]!;
  const pb = ring[(edgeIndex + 1) % ring.length]!;
  const pn = outwardNormal(pa, pb, area);
  const pyaw = Math.atan2(pb.x - pa.x, pb.z - pa.z);
  for (let k = 0; k < 2; k++) {
    const t = 0.3 + k * 0.32;
    const x = pa.x + (pb.x - pa.x) * t - pn.x * (0.8 + k * 0.3);
    const z = pa.z + (pb.z - pa.z) * t - pn.z * (0.8 + k * 0.3);
    const height = 1.15 + k * 0.15;
    kit.box(
      x,
      topSlab + 0.24 + height / 2,
      z,
      0.035,
      height / 2,
      1.25,
      pyaw + (k ? 0.28 : -0.12),
      PLYWOOD,
    );
  }
  kit.box(
    centre.x + 0.8,
    topSlab + 0.24 + 0.09,
    centre.z - 0.6,
    0.68,
    0.045,
    1.3,
    pyaw + 0.4,
    PLYWOOD,
  );
  // Scaffolding on the longest facade, from the ground to above the roof.
  const t0 = bestLength > 7 ? 0.12 : 0.04;
  const t1 = bestLength > 7 ? 0.82 : 0.96;
  const bays = Math.max(2, Math.round(((t1 - t0) * bestLength) / 2.15));
  const scaffoldTop = topSlab + 0.24 + 1.45;
  const outer = 1.26;
  const inner = 0.62;
  const pointAt = (t: number, offset: number) => ({
    x: pa.x + (pb.x - pa.x) * t + pn.x * offset,
    z: pa.z + (pb.z - pa.z) * t + pn.z * offset,
  });
  for (const offset of [inner, outer]) {
    for (let k = 0; k <= bays; k++) {
      const t = t0 + ((t1 - t0) * k) / bays;
      const p = pointAt(t, offset);
      const height = scaffoldTop - (baseY - 0.2);
      kit.box(p.x, (scaffoldTop + baseY - 0.2) / 2, p.z, 0.045, height / 2, 0.045, pyaw, STEEL);
    }
    for (let level = 0; level <= storeys; level++) {
      const y = baseY + level * storeyHeight + 1.05;
      const mid = pointAt((t0 + t1) / 2, offset);
      kit.box(mid.x, y, mid.z, 0.035, 0.035, ((t1 - t0) * bestLength) / 2, pyaw, STEEL);
    }
  }
  for (let k = 0; k <= bays; k++) {
    const t = t0 + ((t1 - t0) * k) / bays;
    const p = pointAt(t, (inner + outer) / 2);
    for (let level = 0; level <= storeys; level++) {
      const y = baseY + level * storeyHeight + 1.06;
      kit.box(p.x, y, p.z, (outer - inner) / 2, 0.035, 0.045, pyaw, STEEL);
    }
  }
  for (let level = 0; level < storeys; level++) {
    const y = baseY + level * storeyHeight + 1.18;
    for (let k = 0; k < bays; k++) {
      if ((k + level) % 2) continue;
      const t = t0 + ((t1 - t0) * (k + 0.5)) / bays;
      const p = pointAt(t, (inner + outer) / 2);
      kit.box(
        p.x,
        y,
        p.z,
        (outer - inner) / 2 - 0.04,
        0.035,
        ((t1 - t0) * bestLength) / bays / 2 - 0.06,
        pyaw,
        PLYWOOD,
      );
    }
  }
  for (let k = 0; k < bays; k++) {
    if (k % 2) continue;
    const tA = t0 + ((t1 - t0) * k) / bays;
    const tB = t0 + ((t1 - t0) * (k + 1)) / bays;
    const low = baseY + (storeys > 2 ? (storeys - 2) * storeyHeight + 0.3 : 0);
    const mid = pointAt((tA + tB) / 2, outer + 0.03);
    structure.box(
      mid.x,
      (low + scaffoldTop) / 2,
      mid.z,
      0.02,
      (scaffoldTop - low) / 2,
      ((tB - tA) * bestLength) / 2,
      pyaw,
      NETTING,
    );
  }
  for (let k = 0; k < bays; k++) {
    if (k % 3 !== 1) continue;
    const tA = t0 + ((t1 - t0) * k) / bays;
    const tB = t0 + ((t1 - t0) * (k + 1)) / bays;
    const a = pointAt(tA, outer);
    const b = pointAt(tB, outer);
    const levelsUp = Math.max(1, storeys);
    for (let level = 0; level < levelsUp; level++) {
      const y0 = baseY + level * storeyHeight + 0.45;
      const y1 = y0 + storeyHeight - 0.5;
      kit.beam(
        { x: a.x, y: k % 2 ? y0 : y1, z: a.z },
        { x: b.x, y: k % 2 ? y1 : y0, z: b.z },
        0.055,
        0.055,
        STEEL,
      );
    }
  }
  // Material piles on the ground inside the footprint.
  const corner = (index: number, inset: number) => {
    const vertex = ring[index % ring.length]!;
    return {
      x: centre.x + (vertex.x - centre.x) * inset,
      z: centre.z + (vertex.z - centre.z) * inset,
    };
  };
  const skip = corner(0, 0.62);
  kit.box(skip.x, baseY + 0.62, skip.z, 1.18, 0.6, 0.86, pyaw + 0.4, "#4c5f57");
  kit.box(skip.x, baseY + 1.24, skip.z, 0.95, 0.07, 0.65, pyaw + 0.4, "#2f3b36");
  const sand = corner(1, 0.58);
  kit.box(sand.x, baseY + 0.42, sand.z, 1.1, 0.42, 1.1, pyaw, "#cbb48a", 0.12);
  const bricks = corner(2, 0.58);
  kit.box(bricks.x, baseY + 0.08, bricks.z, 0.66, 0.08, 0.56, pyaw, "#8b6a42");
  kit.box(bricks.x, baseY + 0.42, bricks.z, 0.58, 0.28, 0.48, pyaw, BRICK);
  const cabin = corner(3, 0.68);
  if (ring.length > 3) {
    kit.box(cabin.x, baseY + 1.08, cabin.z, 0.56, 1.08, 0.56, pyaw, "#3e6f8d");
    kit.box(cabin.x, baseY + 2.2, cabin.z, 0.6, 0.08, 0.6, pyaw, "#d9d6ca");
  }
}

function addFallbackCrane(kit: MeshKit, crane: CranePlan, baseY: number) {
  const mast = 30 * crane.scale;
  kit.box(crane.x, baseY + mast / 2, crane.z, 0.62, mast / 2, 0.62, crane.yaw, YELLOW);
  const boxYaw = Math.atan2(crane.dir.x, crane.dir.z);
  const jib = 19 * crane.scale;
  kit.box(
    crane.x + crane.dir.x * (jib - 2.5) * crane.scale,
    baseY + mast + 0.4,
    crane.z + crane.dir.z * (jib - 2.5) * crane.scale,
    0.45,
    0.45,
    jib * crane.scale,
    boxYaw,
    YELLOW,
  );
  kit.box(
    crane.x - crane.dir.x * 4 * crane.scale,
    baseY + mast - 1.2,
    crane.z - crane.dir.z * 4 * crane.scale,
    1.2,
    1.1,
    3.6 * crane.scale,
    boxYaw,
    CONCRETE_DARK,
  );
}

function prepareSite(
  areas: readonly GeoArea[],
  sampler: TerrainSampler,
  sculptedCrane: boolean,
  deferFrame: boolean,
) {
  const pieces = areas
    .map((area) => ({ area, ring: openRing(area.footprint.outer), plan: constructionPlan(area) }))
    .filter(({ ring }) => ring.length >= 3);
  if (!pieces.length) return undefined;
  const main = pieces.reduce((best, piece) => {
    const size = Math.abs(signedArea(piece.ring));
    const bestSize = Math.abs(signedArea(best.ring));
    return size > bestSize ? piece : best;
  });
  const seed = hashString(main.area.id);
  const allPoints = pieces.flatMap(({ ring }) => ring);
  const centre = centroid(main.ring);
  const baseY = medianHeight(sampler, [...allPoints, centre], 0);
  const crane =
    Math.abs(signedArea(main.ring)) >= MIN_FRAME_AREA
      ? planCrane(main.ring, main.plan, seed, random(seed ^ 0x9e3779b9))
      : undefined;
  const structure = new MeshKit();
  if (crane && !sculptedCrane) addFallbackCrane(structure, crane, baseY);
  const fallbackCount = structure.vertexCount;
  const detail = new MeshKit();
  const walls = new MeshKit();
  for (const { ring } of pieces) {
    let longest = 0;
    let gateEdge = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      if (length > longest) {
        longest = length;
        gateEdge = i;
      }
    }
    addHoarding(structure, detail, walls, ring, baseY, seed, gateEdge);
  }
  const wallGeometry = walls.build();
  function assemble() {
    for (const { area, ring, plan } of pieces) {
      if (Math.abs(signedArea(ring)) < MIN_FRAME_AREA) continue;
      addFrame(
        structure,
        detail,
        ring,
        area.footprint.holes,
        baseY,
        plan,
        crane,
        random(seed + 17),
        seed,
      );
    }
    return { geometry: structure.build(detail), distant: structure.vertexCount };
  }
  return {
    name: `construction:${main.area.id}`,
    wallGeometry,
    crane,
    baseY,
    fallbackCount,
    ...(deferFrame
      ? { geometry: structure.build(), distant: structure.vertexCount, assemble }
      : { ...assemble(), assemble: undefined }),
  };
}

export function buildConstructionSite(
  areas: readonly GeoArea[],
  sampler: TerrainSampler,
  materials: KitMaterials,
  sculpts?: SculptSource,
  deferFrame = false,
): BuiltSite | undefined {
  const prepared = prepareSite(areas, sampler, !!sculpts?.has("guindaste"), deferFrame);
  if (!prepared) return undefined;
  const { crane, baseY, fallbackCount, wallGeometry } = prepared;
  let assemble = prepared.assemble;
  let distant = prepared.distant;
  let start = 0;
  let near = true;
  const group = new THREE.Group();
  group.name = prepared.name;
  const mesh = kitMesh(prepared.geometry, materials.matte, `${group.name}:site`);
  group.add(mesh);
  function draw() {
    const count = near ? mesh.geometry.getAttribute("position").count : distant;
    mesh.geometry.setDrawRange(start, count - start);
  }
  const site: BuiltSite = {
    group,
    walls: wallGeometry,
    upgrade(source) {
      if (!crane || !source.has("guindaste")) return;
      sculpts = source;
      const model = source.model("guindaste", materials.paintwork, 220);
      model.position.set(crane.x, baseY, crane.z);
      model.rotation.y = crane.yaw;
      model.scale.setScalar(crane.scale);
      group.add(model);
      start = fallbackCount;
      draw();
    },
    update(_seconds, focus, scale) {
      const bounds = mesh.geometry.boundingBox!;
      const dx = Math.max(0, bounds.min.x - focus.x, focus.x - bounds.max.x);
      const dz = Math.max(0, bounds.min.z - focus.z, focus.z - bounds.max.z);
      const threshold = (near ? 120 : 108) * scale;
      const next = dx * dx + dz * dz < threshold * threshold;
      if (near === next) return;
      near = next;
      draw();
    },
    dispose() {
      mesh.geometry.dispose();
      wallGeometry.dispose();
      sculpts?.dispose();
    },
  };
  if (assemble) {
    site.finish = () => {
      if (!assemble) return;
      const frame = assemble();
      assemble = undefined;
      distant = frame.distant;
      mesh.geometry.dispose();
      mesh.geometry = frame.geometry;
      near = true;
      draw();
      delete site.finish;
    };
  }
  if (sculpts) site.upgrade(sculpts);
  return site;
}
