import * as THREE from "three";
import type { GeoArea, Vec2 } from "../../../contracts";
import { MeshKit, kitMesh, samePoint, type KitMaterials } from "./kit";
import type { SculptSource } from "./sculpts";

/**
 * The two museum ships moored off Cacilhas, mapped in OpenStreetMap as
 * `building=ship` footprints (way/155449351, the frigate Dom Fernando II e
 * Glória, and way/232222207, the submarine Barracuda; © OpenStreetMap
 * contributors, ODbL 1.0). The hull sculpts live in tools/blender/harbour.py.
 */

export const SHIP_WATERLINE_Y = 0.02;

export interface ShipPose {
  readonly centre: Vec2;
  /** Rotation that points the sculpt's bow (local −Z) along `axis`. */
  readonly yaw: number;
  readonly axis: Vec2;
  readonly length: number;
  readonly width: number;
}

export type ShipKind = "frigate" | "submarine" | "generic";

const SHIP_SCULPT: Record<ShipKind, { sculpt: string; length: number }> = {
  frigate: { sculpt: "fragata", length: 64 },
  submarine: { sculpt: "submarino", length: 57.8 },
  generic: { sculpt: "fragata", length: 64 },
};

export function isShipArea(area: GeoArea) {
  return area.tags.building === "ship";
}

export function shipKind(area: GeoArea): ShipKind {
  const type = (area.tags["ship:type"] ?? "").toLowerCase();
  const name = (area.tags.name ?? "").toLowerCase();
  if (type.includes("submar") || name.includes("barracuda") || name.includes("submarin"))
    return "submarine";
  if (type.includes("frigat") || name.includes("fragata") || name.includes("fernando"))
    return "frigate";
  return "generic";
}

export function shipName(areas: readonly GeoArea[]): string {
  for (const area of areas) if (area.tags.name) return area.tags.name;
  return "Cacilhas";
}

function openRing(ring: readonly Vec2[]) {
  return ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!) ? ring.slice(0, -1) : ring;
}

/**
 * Oriented pose of a ship footprint: centre of its oriented bounding box,
 * length and beam, and an axis pointing from the broad stern to the pointed bow.
 */
export function shipPose(areas: readonly GeoArea[]): ShipPose | undefined {
  const points = areas.flatMap((area) => openRing(area.footprint.outer));
  if (points.length < 3) return undefined;
  let meanX = 0;
  let meanZ = 0;
  for (const point of points) {
    meanX += point.x;
    meanZ += point.z;
  }
  meanX /= points.length;
  meanZ /= points.length;
  let cxx = 0;
  let cxz = 0;
  let czz = 0;
  for (const point of points) {
    const dx = point.x - meanX;
    const dz = point.z - meanZ;
    cxx += dx * dx;
    cxz += dx * dz;
    czz += dz * dz;
  }
  if (cxx + czz < 1e-6) return undefined;
  const theta = 0.5 * Math.atan2(2 * cxz, cxx - czz);
  let axis: Vec2 = { x: Math.cos(theta), z: Math.sin(theta) };
  const perp = { x: axis.z, z: -axis.x };
  const project = (p: Vec2) => ({ u: p.x * axis.x + p.z * axis.z, v: p.x * perp.x + p.z * perp.z });
  const projected = points.map(project);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const { u, v } of projected) {
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  const span = maxU - minU;
  if (span < 1e-6) return undefined;
  const midV = (minV + maxV) / 2;
  const endSpread = (low: number, high: number) => {
    const values = projected
      .filter(({ u }) => u >= low && u <= high)
      .map(({ v }) => Math.abs(v - midV));
    if (!values.length) return 0;
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  };
  const lower = endSpread(minU, minU + span * 0.3);
  const upper = endSpread(maxU - span * 0.3, maxU);
  const midU = (minU + maxU) / 2;
  const centre = {
    x: axis.x * midU + perp.x * midV,
    z: axis.z * midU + perp.z * midV,
  };
  // The bow is the narrower end; flip the axis so +axis points at it.
  if (lower < upper) axis = { x: -axis.x, z: -axis.z };
  return {
    centre,
    yaw: Math.atan2(-axis.x, -axis.z),
    axis,
    length: span,
    width: maxV - minV,
  };
}

export interface BuiltShip {
  readonly group: THREE.Group;
  readonly walls: THREE.BufferGeometry;
  dispose(): void;
}

function fallbackHull(kit: MeshKit, pose: ShipPose, kind: ShipKind, length: number, width: number) {
  const yaw = Math.atan2(pose.axis.x, pose.axis.z);
  const x = pose.centre.x;
  const z = pose.centre.z;
  const hull = kind === "submarine" ? "#2d3235" : "#23272a";
  kit.box(x, 1.5, z, Math.max(1.4, width * 0.36), 2.8, length * 0.43, yaw, hull, 0.72);
  kit.box(x, 3.2, z, Math.max(1.1, width * 0.3), 1.1, length * 0.3, yaw, "#3a4043", 0.86);
  if (kind === "submarine") {
    kit.box(x, 5.6, z, 1.3, 2.4, 4.2, yaw, "#2c3235", 0.8);
  } else {
    kit.box(
      x - pose.axis.x * length * 0.08,
      8.2,
      z - pose.axis.z * length * 0.08,
      0.32,
      5.4,
      0.32,
      yaw,
      "#4c3d2c",
    );
    kit.box(
      x - pose.axis.x * length * 0.08,
      12.2,
      z - pose.axis.z * length * 0.08,
      2.4,
      0.22,
      0.22,
      yaw,
      "#4c3d2c",
    );
  }
}

export function buildShip(
  areas: readonly GeoArea[],
  materials: KitMaterials,
  sculpts?: SculptSource,
): BuiltShip | undefined {
  if (!areas.length) return undefined;
  const pose = shipPose(areas);
  if (!pose) return undefined;
  const primary = areas[0]!;
  const kind = shipKind(primary);
  const spec = SHIP_SCULPT[kind];
  const group = new THREE.Group();
  group.name = `ship:${primary.id}`;
  const walls = new MeshKit();
  const boxYaw = Math.atan2(pose.axis.x, pose.axis.z);
  walls.box(
    pose.centre.x,
    SHIP_WATERLINE_Y + 2.2,
    pose.centre.z,
    Math.max(1.6, pose.width * 0.42),
    4.4,
    Math.max(4, pose.length * 0.44),
    boxYaw,
    "#7d8386",
  );
  const wallGeometry = walls.build();
  const disposables: THREE.BufferGeometry[] = [wallGeometry];
  let placed = false;
  if (sculpts?.has(spec.sculpt)) {
    const model = sculpts.model(spec.sculpt, 850);
    model.position.set(pose.centre.x, SHIP_WATERLINE_Y, pose.centre.z);
    model.rotation.y = pose.yaw;
    const scale = Math.min(1.4, Math.max(0.7, pose.length / spec.length));
    model.scale.setScalar(scale);
    group.add(model);
    placed = true;
  }
  if (!placed) {
    const kit = new MeshKit();
    fallbackHull(kit, pose, kind, pose.length, pose.width);
    const geometry = kit.build();
    disposables.push(geometry);
    group.add(kitMesh(geometry, materials.matte, `ship:${kind}:fallback`));
  }
  return {
    group,
    walls: wallGeometry,
    dispose() {
      for (const geometry of disposables) geometry.dispose();
      sculpts?.dispose();
    },
  };
}

/** Approximate centre of a captured ship footprint, for distance checks. */
export function shipCentre(areas: readonly GeoArea[]): Vec2 {
  const pose = shipPose(areas);
  if (pose) return pose.centre;
  const points = areas.flatMap((area) => area.footprint.outer);
  let x = 0;
  let z = 0;
  for (const point of points) {
    x += point.x;
    z += point.z;
  }
  const n = points.length || 1;
  return { x: x / n, z: z / n };
}
