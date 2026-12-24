import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import belem from "../../art/belem.json";
import { artGeometry } from "../../art/mesh";
import type { TerrainSampler } from "../../contracts";
import { TORRE_DE_BELEM, surveyDefinition } from "./anchors";
import { CarvedStone, STONE, countMeshes, createLandmarkMaterials, enableShadows } from "./stone";
import { toLocalXZ, type FootprintSurvey } from "./survey";
import type { BuiltLandmark, LandmarkMeshStats } from "./arch";

/**
 * Original Torre de Belém, carved in tools/blender/belem.py and stood on its
 * mapped plan: the hexagonal bastion runs out over the river along the outline's
 * long axis and the tower rises at the landward end, beside the footbridge.
 * The OSM footprint supplies the centre, yaw and wall line; every vertex is ours.
 */
export interface TorreDeBelemOptions {
  readonly survey?: FootprintSurvey;
  readonly sampler?: TerrainSampler;
  readonly groundY?: number;
  readonly foundationDepth?: number;
}

/**
 * `way/118490306`, the surveyed pedestrian bridge to the tower (OSM ODbL).
 * Only the polyline is data; the low stone deck and parapets built from it are
 * original geometry. Keeping the real alignment matters because the generated
 * footway already follows exactly this line.
 */
const ACCESS_BRIDGE_WORLD: readonly (readonly [number, number])[] = [
  [-6855.981, 1727.407],
  [-6864.934, 1735.397],
  [-6881.925, 1750.56],
  [-6898.236, 1748.602],
  [-6899.347, 1754.98],
];

/**
 * Bastion wall line in the survey's local frame, matching tools/blender/belem.py.
 * +X points over the river; the tower stands at the landward end.
 */
const BASTION: readonly (readonly [number, number])[] = [
  [-10.9, -11.3],
  [13.4, -11.4],
  [19.0, -4.3],
  [18.9, 4.9],
  [13.4, 11.8],
  [-10.4, 12.0],
];

/** Extrudes a plan polygon (x, z) upward from `y`, for the bastion deck. */
function planPrism(
  stone: CarvedStone,
  points: readonly (readonly [number, number])[],
  height: number,
  y: number,
  color: THREE.ColorRepresentation,
): void {
  const first = points[0];
  if (!first) return;
  const shape = new THREE.Shape();
  shape.moveTo(first[0], -first[1]);
  for (const [x, z] of points.slice(1)) shape.lineTo(x, -z);
  shape.closePath();
  stone.add(
    new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false }),
    {
      y,
      rotationX: -Math.PI / 2,
    },
    color,
  );
}

export function buildTorreDeBelem(options: TorreDeBelemOptions = {}): BuiltLandmark {
  const started = performance.now();
  const survey =
    options.survey ??
    surveyDefinition(TORRE_DE_BELEM, {
      sampler: options.sampler,
      groundY: options.groundY,
    });
  const materials = createLandmarkMaterials();
  const group = new THREE.Group();
  group.name = "torre-de-belem";
  group.userData = {
    id: survey.id,
    landmark: "torre-de-belem",
    heightM: TORRE_DE_BELEM.heightM,
    survey,
  };

  const stone = new CarvedStone();
  // Founded in the river: footings below the waterline and the access bridge.
  const foundation = options.foundationDepth ?? 0;
  if (foundation > 0) {
    planPrism(stone, BASTION, foundation + 0.06, -foundation, STONE.deep);
    // A wave-washed waterline footing flares beyond the bastion, so the tower
    // is visibly founded in the Tagus rather than floating over the terrain.
    planPrism(
      stone,
      BASTION.map(([x, z]) => [x * 1.07 + Math.sign(x) * 0.35, z * 1.07] as const),
      foundation + 0.42,
      -foundation - 0.36,
      STONE.deep,
    );
    // The terrain keeps one dry sample just off the landward wall, which would
    // surface as a tuft of grass in the river. A low stepped landing covers it.
    for (const [spread, top] of [
      [0, -0.12],
      [0.9, -0.42],
    ] as const) {
      planPrism(
        stone,
        [
          [-5 - spread, -21 - spread],
          [10 + spread, -21.4 - spread],
          [11.6 + spread, -11],
          [-5 - spread, -11],
        ],
        foundation + top,
        -foundation,
        STONE.deep,
      );
    }
    // One continuous masonry apron follows the surveyed OSM ring. It covers
    // the small grass lenses inside the monument footprint and makes the whole
    // composition read as a stone embankment founded in the river.
    planPrism(
      stone,
      survey.ring.map((point) => {
        const local = toLocalXZ(point, survey.centre, survey.yaw);
        return [local.x, local.z] as const;
      }),
      foundation + 0.18,
      -foundation - 0.22,
      STONE.deep,
    );
    // Rebuild the real access footway as a pale stone bridge slightly above
    // the generated brown path. Each span follows the mapped polyline rather
    // than an invented straight line, so the landing, bridge and shore path
    // meet cleanly from every angle.
    const access = ACCESS_BRIDGE_WORLD.map(([x, z]) =>
      toLocalXZ({ x, z }, survey.centre, survey.yaw),
    );
    for (let index = 1; index < access.length; index++) {
      const a = access[index - 1]!;
      const b = access[index]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = Math.hypot(dx, dz);
      if (length < 0.2) continue;
      const rotation = Math.atan2(-dz, dx);
      const centre = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
      stone.box(length + 0.7, 0.34, 2.72, { ...centre, y: 0.18, rotationY: rotation }, STONE.pale);
      // Slender individual piers rather than a continuous wall, so the footway
      // reads as a bridge over the inlet instead of a solid causeway.
      const pierCount = Math.max(1, Math.ceil(length / 8));
      for (let pier = 0; pier < pierCount; pier++) {
        const t = (pier + 0.5) / pierCount;
        stone.box(
          1.5,
          1.9,
          1.85,
          {
            x: a.x + dx * t,
            y: -0.72,
            z: a.z + dz * t,
            rotationY: rotation,
          },
          STONE.deep,
        );
      }
      const across = { x: -dz / length, z: dx / length };
      for (const side of [-1, 1]) {
        stone.box(
          length + 0.45,
          0.5,
          0.18,
          {
            x: centre.x + across.x * side * 1.26,
            y: 0.58,
            z: centre.z + across.z * side * 1.26,
            rotationY: rotation,
          },
          STONE.mid,
        );
      }
    }
  }

  // One draw: the Blender carving joined to the footings and bridge.
  const model = artGeometry(belem, "stone");
  model.deleteAttribute("uv");
  const carving = model.toNonIndexed();
  model.dispose();
  const footings = stone.build();
  const carvedGeometry = footings ? mergeGeometries([carving, footings]) : carving;
  if (footings) {
    footings.dispose();
    carving.dispose();
  }
  const carved = new THREE.Mesh(carvedGeometry, materials.carved);
  carved.name = "belem:carved";
  group.add(carved);

  const counts = countMeshes(group);
  const stats: LandmarkMeshStats = { ...counts, buildMs: performance.now() - started };
  enableShadows(group);
  group.position.set(survey.centre.x, survey.groundY, survey.centre.z);
  group.rotation.y = survey.yaw;
  group.updateMatrixWorld(true);

  return {
    id: survey.id,
    name: survey.name,
    group,
    survey,
    materials,
    stats,
  };
}
