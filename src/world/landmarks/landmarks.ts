import * as THREE from "three";
import type { TerrainSampler } from "../../contracts";
import { ARCO_DA_RUA_AUGUSTA, TORRE_DE_BELEM } from "./anchors";
import { buildArcoDaRuaAugusta, type BuiltLandmark, type LandmarkMeshStats } from "./arch";
import { buildTorreDeBelem } from "./belem";
import { disposeObject3D } from "./stone";

/**
 * One-call integration for the lead's live Lisbon view.
 *
 * Both landmarks are placed on their surveyed OSM footprints. The arch needs a
 * street height: pass `archGroundY` from the real terrain/road surface, or a
 * `TerrainSampler` and the frontage pavement is sampled instead. Belém sits at
 * the riverside and defaults to its own injected height.
 */
export interface LisbonLandmarksOptions {
  readonly sampler?: TerrainSampler;
  readonly archGroundY?: number;
  readonly belemGroundY?: number;
  readonly includeBelem?: boolean;
  readonly detail?: "full" | "reduced";
}

export interface BuiltLisbonLandmarks {
  readonly group: THREE.Group;
  readonly landmarks: readonly BuiltLandmark[];
  readonly stats: LandmarkMeshStats;
}

export function buildLisbonLandmarks(options: LisbonLandmarksOptions = {}): BuiltLisbonLandmarks {
  const started = performance.now();
  const detail = options.detail ?? "full";
  const group = new THREE.Group();
  group.name = "lisbon-landmarks";
  const landmarks: BuiltLandmark[] = [];

  const arch = buildArcoDaRuaAugusta({
    sampler: options.sampler,
    groundY: options.archGroundY,
    detail,
  });
  group.add(arch.group);
  landmarks.push(arch);

  if (options.includeBelem ?? true) {
    const belem = buildTorreDeBelem({
      sampler: options.sampler,
      groundY: options.belemGroundY,
      detail,
    });
    group.add(belem.group);
    landmarks.push(belem);
  }

  const stats: LandmarkMeshStats = landmarks.reduce(
    (sum, landmark) => ({
      meshes: sum.meshes + landmark.stats.meshes,
      vertices: sum.vertices + landmark.stats.vertices,
      triangles: sum.triangles + landmark.stats.triangles,
      drawCalls: sum.drawCalls + landmark.stats.drawCalls,
      buildMs: sum.buildMs + landmark.stats.buildMs,
    }),
    { meshes: 0, vertices: 0, triangles: 0, drawCalls: 0, buildMs: 0 },
  );

  return {
    group,
    landmarks,
    stats: { ...stats, buildMs: performance.now() - started },
  };
}

export function disposeLisbonLandmarks(landmarks: BuiltLisbonLandmarks): void {
  disposeObject3D(landmarks.group);
}

/** Placement summary, useful for minimap pins and photo-tour objectives. */
export const LANDMARK_ANCHORS = [
  {
    id: ARCO_DA_RUA_AUGUSTA.osmId,
    name: ARCO_DA_RUA_AUGUSTA.name,
    centre: { x: -28.125, z: -91.699 },
    heightM: ARCO_DA_RUA_AUGUSTA.heightM,
  },
  {
    id: TORRE_DE_BELEM.osmId,
    name: TORRE_DE_BELEM.name,
    centre: { x: -6910.575, z: 1764.184 },
    heightM: TORRE_DE_BELEM.heightM,
  },
] as const;
