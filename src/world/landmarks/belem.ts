import * as THREE from "three";
import type { TerrainSampler } from "../../contracts";
import { TORRE_DE_BELEM, surveyDefinition } from "./anchors";
import { CarvedStone, STONE, countMeshes, createLandmarkMaterials, enableShadows } from "./stone";
import { toLocalXZ, type FootprintSurvey } from "./survey";
import type { BuiltLandmark, LandmarkMeshStats } from "./arch";

/**
 * Original low-poly Torre de Belém.
 *
 * The silhouette is the Manueline one: a square limestone tower rising behind a
 * crenellated river bastion, rope mouldings, double-light windows, the balcony,
 * the four domed corner turrets and the Virgin of Good Success on the terrace.
 * The OSM footprint supplies the centre, yaw and ground; every vertex is ours.
 */
export interface TorreDeBelemOptions {
  readonly survey?: FootprintSurvey;
  readonly sampler?: TerrainSampler;
  readonly groundY?: number;
  readonly foundationDepth?: number;
  readonly detail?: "full" | "reduced";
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

interface BelemDimensions {
  readonly width: number;
  readonly depth: number;
  readonly frontZ: number;
  readonly backZ: number;
  readonly towerHalf: number;
  readonly bastionHalf: number;
  readonly bastionFront: number;
  readonly bastionBack: number;
  readonly bastionTop: number;
}

function belemDimensions(survey: FootprintSurvey): BelemDimensions {
  const width = survey.width;
  const depth = survey.depth;
  const towerHalf = 5.6;
  return {
    width,
    depth,
    frontZ: depth / 2,
    backZ: -depth / 2,
    towerHalf,
    bastionHalf: Math.min(13.8, width * 0.34),
    bastionFront: depth / 2 - 0.8,
    bastionBack: -1.6,
    bastionTop: 8.4,
  };
}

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

/** Crenellated parapet along one plan edge, with a constant merlon pitch. */
function crenellate(
  stone: CarvedStone,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  merlonHeight: number,
  color: THREE.ColorRepresentation,
): void {
  const length = Math.hypot(bx - ax, bz - az);
  const pitch = 1.7;
  const count = Math.max(2, Math.round(length / pitch));
  const dx = (bx - ax) / length;
  const dz = (bz - az) / length;
  const along = (t: number): [number, number] => [ax + dx * length * t, az + dz * length * t];
  const rotation = Math.atan2(-dz, dx);
  for (let index = 0; index < count; index++) {
    const t = (index + 0.5) / count;
    const [x, z] = along(t);
    stone.box(
      (length / count) * 0.52,
      merlonHeight,
      0.62,
      { x, y: y + merlonHeight / 2, z, rotationY: rotation },
      color,
    );
  }
  // Cap rail under the merlons.
  stone.box(
    length,
    0.26,
    0.58,
    {
      x: (ax + bx) / 2,
      y: y - 0.06,
      z: (az + bz) / 2,
      rotationY: rotation,
    },
    STONE.mid,
  );
}

/** Two-light Manueline window: dark reveal, stone jambs, arched head, sill. */
function manuelineWindow(
  stone: CarvedStone,
  faceRotation: number,
  cx: number,
  cz: number,
  y: number,
  detail: boolean,
): void {
  const width = detail ? 1.7 : 1.4;
  const height = detail ? 2.3 : 2.0;
  const cos = Math.cos(faceRotation);
  const sin = Math.sin(faceRotation);
  const place = (localX: number, localY: number, localZ: number) => ({
    x: cx + localX * cos + localZ * sin,
    y: localY,
    z: cz - localX * sin + localZ * cos,
    rotationY: faceRotation,
  });
  stone.box(width, height, 0.22, place(0, y, 0), "#4c463a");
  stone.box(width + 0.34, 0.22, 0.3, place(0, y - height / 2 - 0.08, 0.02), STONE.pale);
  for (const side of [-1, 1]) {
    stone.box(0.24, height + 0.2, 0.26, place(side * (width / 2 + 0.14), y, 0.02), STONE.light);
  }
  if (detail) {
    const frame = new THREE.TorusGeometry(width / 2 + 0.16, 0.14, 4, 10, Math.PI);
    stone.add(frame, place(0, y + height / 2 - 0.04, 0.02), STONE.light);
    // Central mullion and transom.
    stone.box(0.14, height, 0.2, place(0, y, 0.02), STONE.mid);
    stone.box(width, 0.12, 0.2, place(0, y + height * 0.12, 0.02), STONE.mid);
  }
}

/** Small robed figure, used for the Virgin of Good Success. */
function robedFigure(
  stone: CarvedStone,
  x: number,
  y: number,
  z: number,
  height: number,
  color: THREE.ColorRepresentation,
): void {
  const unit = height / 2.4;
  stone.cylinder(
    0.36 * unit,
    0.5 * unit,
    1.55 * unit,
    7,
    {
      x,
      y: y + 0.78 * unit,
      z,
    },
    color,
  );
  stone.cylinder(
    0.24 * unit,
    0.32 * unit,
    0.5 * unit,
    7,
    {
      x,
      y: y + 1.75 * unit,
      z,
    },
    color,
  );
  stone.sphere(0.17 * unit, { x, y: y + 2.12 * unit, z: z + 0.03 }, STONE.light, 6, 4);
  // Folded hands and a small crown.
  stone.sphere(0.1 * unit, { x, y: y + 1.62 * unit, z: z + 0.24 }, STONE.pale, 5, 4);
  stone.cylinder(
    0.2 * unit,
    0.24 * unit,
    0.12 * unit,
    6,
    {
      x,
      y: y + 2.3 * unit,
      z,
    },
    "#b09a63",
  );
}

export function buildTorreDeBelem(options: TorreDeBelemOptions = {}): BuiltLandmark {
  const started = performance.now();
  const detailMode = options.detail ?? "full";
  const survey =
    options.survey ??
    surveyDefinition(TORRE_DE_BELEM, {
      sampler: options.sampler,
      groundY: options.groundY,
    });
  const dims = belemDimensions(survey);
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
  const towerZ = dims.backZ + dims.towerHalf + 1.4;
  const towerFrontZ = towerZ + dims.towerHalf;
  const towerBackZ = towerZ - dims.towerHalf;
  const bastionPoints: readonly (readonly [number, number])[] = [
    [-dims.bastionHalf, dims.bastionBack],
    [dims.bastionHalf, dims.bastionBack],
    [dims.bastionHalf + 1.1, dims.bastionFront - 4.2],
    [dims.bastionHalf - 2.2, dims.bastionFront],
    [-dims.bastionHalf + 2.2, dims.bastionFront],
    [-dims.bastionHalf - 1.1, dims.bastionFront - 4.2],
  ];

  // Bastion mass, embankment and cobbled deck.
  const foundation = options.foundationDepth ?? 0;
  if (foundation > 0) {
    planPrism(stone, bastionPoints, foundation + 0.06, -foundation, STONE.deep);
    // A wave-washed waterline footing flares beyond the bastion, so the tower
    // is visibly founded in the Tagus rather than floating over the terrain.
    planPrism(
      stone,
      bastionPoints.map(([x, z]) => [x * 1.07 + Math.sign(x) * 0.35, z + 0.4] as const),
      foundation + 0.42,
      -foundation - 0.36,
      STONE.deep,
    );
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
    // The tower block itself needs the same waterline masonry: the bastion
    // alone stops at local z -1.6, while the tower plinth reaches almost 10 m
    // farther landward. Without this apron the rear half of the monument was
    // visibly hovering over the river surface.
    planPrism(
      stone,
      [
        [-dims.towerHalf - 1.05, towerBackZ - 0.85],
        [dims.towerHalf + 1.05, towerBackZ - 0.85],
        [dims.towerHalf + 1.05, towerFrontZ + 0.85],
        [-dims.towerHalf - 1.05, towerFrontZ + 0.85],
      ],
      foundation + 0.08,
      -foundation,
      STONE.deep,
    );
    // OSM footway 118490306 is the real access bridge. It reaches the tower
    // at about local (-11, -9.5); this short stone landing carries that
    // footway across the last few metres of water to the tower plinth.
    planPrism(
      stone,
      [
        [-12.05, -11.05],
        [-5.25, -11.05],
        [-5.25, -7.75],
        [-12.05, -7.75],
      ],
      foundation + 0.35,
      -foundation,
      STONE.pale,
    );
    for (const z of [-10.86, -7.94]) {
      stone.box(6.55, 0.52, 0.2, { x: -8.65, y: 0.6, z }, STONE.mid);
    }
    // Darkened plinth doorway and a pale surround where the landing meets the
    // tower, making the shore connection legible instead of a dead-end slab.
    stone.box(0.2, 2.15, 1.42, { x: -dims.towerHalf - 0.83, y: 1.38, z: -9.4 }, "#332d25");
    stone.box(0.24, 0.28, 1.86, { x: -dims.towerHalf - 0.86, y: 2.5, z: -9.4 }, STONE.light);
    for (const side of [-1, 1])
      stone.box(
        0.24,
        2.22,
        0.18,
        { x: -dims.towerHalf - 0.86, y: 1.38, z: -9.4 + side * 0.82 },
        STONE.light,
      );
  }
  planPrism(stone, bastionPoints, dims.bastionTop, 0, STONE.warm);
  planPrism(
    stone,
    bastionPoints.map(([x, z]) => [x * 0.94, z * 0.96] as const),
    dims.bastionTop + 0.12,
    0,
    STONE.pale,
  );
  // Deck coping and a low parapet, crenellated on the river faces.
  for (let index = 0; index < bastionPoints.length; index++) {
    const a = bastionPoints[index];
    const b = bastionPoints[(index + 1) % bastionPoints.length];
    if (!a || !b) continue;
    crenellate(stone, a[0], a[1], b[0], b[1], dims.bastionTop + 0.12, 0.85, STONE.light);
  }
  // Corbelled string course, rope moulding and Manueline relief on the
  // river face, so the bastion wall does not read as a blank box.
  stone.box(
    dims.bastionHalf * 2 + 0.6,
    0.36,
    0.7,
    { y: 5.9, z: dims.bastionFront - 0.35 },
    STONE.pale,
  );
  for (let index = 0; index < 9; index++) {
    stone.box(
      0.34,
      0.5,
      0.4,
      {
        x: -dims.bastionHalf + 2.4 + index * ((dims.bastionHalf * 2 - 4.8) / 8),
        y: 5.35,
        z: dims.bastionFront + 0.18,
      },
      STONE.mid,
    );
  }
  stone.cylinder(
    0.11,
    0.11,
    dims.bastionHalf * 2 - 4.6,
    5,
    {
      y: 6.55,
      z: dims.bastionFront + 0.2,
      rotationZ: Math.PI / 2,
    },
    STONE.deep,
  );
  for (const side of [-1, 1]) {
    stone.sphere(
      0.28,
      {
        x: side * (dims.bastionHalf - 2.3),
        y: 6.55,
        z: dims.bastionFront + 0.2,
      },
      STONE.deep,
      6,
      4,
    );
  }
  if (detailMode === "full") {
    const armillary = new THREE.TorusGeometry(1.05, 0.09, 5, 16);
    stone.add(armillary, { y: 3.7, z: dims.bastionFront + 0.22 }, STONE.deep);
    stone.box(0.12, 2.0, 0.12, { y: 3.7, z: dims.bastionFront + 0.22 }, STONE.deep);
    stone.box(2.0, 0.12, 0.12, { y: 3.7, z: dims.bastionFront + 0.22 }, STONE.deep);
  }

  // Square tower: plinth, shaft, string courses and corner pilasters.
  stone.box(
    dims.towerHalf * 2 + 1.6,
    1.5,
    dims.towerHalf * 2 + 1.6,
    {
      y: 0.75,
      z: towerZ,
    },
    STONE.mid,
  );
  stone.box(
    dims.towerHalf * 2,
    8.2,
    dims.towerHalf * 2,
    {
      y: 1.5 + 4.1,
      z: towerZ,
    },
    STONE.warm,
  );
  stone.box(
    dims.towerHalf * 2 - 0.5,
    6.2,
    dims.towerHalf * 2 - 0.5,
    {
      y: 9.7 + 3.1,
      z: towerZ,
    },
    STONE.light,
  );
  stone.box(
    dims.towerHalf * 2 - 0.9,
    7.4,
    dims.towerHalf * 2 - 0.9,
    {
      y: 15.9 + 3.7,
      z: towerZ,
    },
    STONE.warm,
  );
  for (const [sx, sz] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ] as const) {
    stone.box(
      0.8,
      21.2,
      0.8,
      {
        x: sx * (dims.towerHalf - 0.4),
        y: 1.5 + 10.6,
        z: towerZ + sz * (dims.towerHalf - 0.4),
      },
      STONE.pale,
    );
  }
  for (const [level, size] of [
    [9.4, 0.5],
    [15.7, 0.45],
    [22.6, 0.7],
  ] as const) {
    stone.box(
      dims.towerHalf * 2 + size,
      size,
      dims.towerHalf * 2 + size,
      {
        y: level,
        z: towerZ,
      },
      STONE.mid,
    );
  }
  // Rope mouldings: four rods per band with knots at the corners.
  for (const level of [10.6, 17.05]) {
    for (const side of [-1, 1]) {
      stone.cylinder(
        0.09,
        0.09,
        dims.towerHalf * 2,
        5,
        {
          x: 0,
          y: level,
          z: towerZ + side * (dims.towerHalf + 0.02),
          rotationZ: Math.PI / 2,
        },
        STONE.deep,
      );
      stone.cylinder(
        0.09,
        0.09,
        dims.towerHalf * 2,
        5,
        {
          x: side * (dims.towerHalf + 0.02),
          y: level,
          z: towerZ,
          rotationX: Math.PI / 2,
        },
        STONE.deep,
      );
    }
    for (const [sx, sz] of [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ] as const) {
      stone.sphere(
        0.24,
        {
          x: sx * (dims.towerHalf + 0.02),
          y: level,
          z: towerZ + sz * (dims.towerHalf + 0.02),
        },
        STONE.deep,
        6,
        4,
      );
    }
  }

  // Windows: two tiers of double lights on all four faces.
  for (const y of [13.0, 18.6]) {
    for (const offset of [-2.1, 2.1]) {
      manuelineWindow(stone, 0, offset, towerFrontZ + 0.12, y, detailMode === "full");
      manuelineWindow(stone, Math.PI, offset, towerBackZ - 0.12, y, detailMode === "full");
      manuelineWindow(
        stone,
        -Math.PI / 2,
        -dims.towerHalf - 0.12,
        towerZ + offset,
        y,
        detailMode === "full",
      );
      manuelineWindow(
        stone,
        Math.PI / 2,
        dims.towerHalf + 0.12,
        towerZ + offset,
        y,
        detailMode === "full",
      );
    }
  }

  // Balcony on the river face.
  stone.box(
    6.4,
    0.32,
    1.5,
    {
      y: 20.5,
      z: towerFrontZ + 0.75,
    },
    STONE.pale,
  );
  for (const side of [-1, 1]) {
    stone.box(
      0.4,
      1.1,
      1.1,
      {
        x: side * 2.4,
        y: 21.0,
        z: towerFrontZ + 0.6,
      },
      STONE.mid,
    );
  }
  for (let index = 0; index < 7; index++) {
    stone.cylinder(
      0.09,
      0.12,
      0.85,
      5,
      {
        x: -2.7 + index * 0.9,
        y: 21.1,
        z: towerFrontZ + 1.4,
      },
      STONE.light,
    );
  }
  stone.box(
    6.2,
    0.18,
    0.22,
    {
      y: 21.58,
      z: towerFrontZ + 1.4,
    },
    STONE.pale,
  );

  // Armillary-sphere relief above the balcony.
  if (detailMode === "full") {
    const sphere = new THREE.TorusGeometry(0.78, 0.09, 5, 16);
    stone.add(sphere, { y: 23.35, z: towerFrontZ + 0.14 }, STONE.deep);
    stone.box(0.12, 1.5, 0.12, { y: 23.35, z: towerFrontZ + 0.14 }, STONE.deep);
    stone.box(1.5, 0.12, 0.12, { y: 23.35, z: towerFrontZ + 0.14 }, STONE.deep);
  }

  // Top terrace: parapet, merlons and the four domed turrets.
  stone.box(
    dims.towerHalf * 2 + 1.2,
    0.5,
    dims.towerHalf * 2 + 1.2,
    {
      y: 23.6,
      z: towerZ,
    },
    STONE.mid,
  );
  for (const side of [-1, 1]) {
    crenellate(
      stone,
      side * (dims.towerHalf + 0.3),
      towerBackZ - 0.3,
      side * (dims.towerHalf + 0.3),
      towerFrontZ + 0.3,
      24.05,
      0.95,
      STONE.light,
    );
    crenellate(
      stone,
      -dims.towerHalf - 0.3,
      towerZ + side * (dims.towerHalf + 0.3),
      dims.towerHalf + 0.3,
      towerZ + side * (dims.towerHalf + 0.3),
      24.05,
      0.95,
      STONE.light,
    );
  }
  for (const [sx, sz] of [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ] as const) {
    const x = sx * (dims.towerHalf - 0.1);
    const z = towerZ + sz * (dims.towerHalf - 0.1);
    stone.cylinder(0.95, 1.05, 2.6, 8, { x, y: 25.4, z }, STONE.light);
    stone.cylinder(1.18, 1.0, 0.3, 8, { x, y: 26.8, z }, STONE.pale);
    // Ribbed dome.
    for (let rib = 0; rib < 6; rib++) {
      const angle = (rib / 6) * Math.PI * 2;
      stone.box(
        0.1,
        1.35,
        0.1,
        {
          x: x + Math.cos(angle) * 0.72,
          y: 27.65,
          z: z + Math.sin(angle) * 0.72,
          rotationZ: Math.cos(angle) * 0.35,
          rotationX: Math.sin(angle) * 0.35,
        },
        STONE.pale,
      );
    }
    stone.sphere(0.92, { x, y: 27.7, z }, STONE.warm, 8, 5);
    stone.cone(0.18, 0.7, 5, { x, y: 28.7, z }, STONE.deep);
  }

  // River-front sentry boxes with domes.
  for (const side of [-1, 1]) {
    const x = side * (dims.bastionHalf - 1.6);
    const z = dims.bastionFront - 0.9;
    stone.cylinder(
      0.95,
      1.05,
      2.4,
      8,
      {
        x,
        y: dims.bastionTop + 1.2,
        z,
      },
      STONE.light,
    );
    stone.sphere(1.0, { x, y: dims.bastionTop + 2.7, z }, STONE.warm, 8, 5);
    stone.cone(0.2, 0.75, 5, { x, y: dims.bastionTop + 3.5, z }, STONE.deep);
    // Machicolation corbels under the turret.
    for (let index = 0; index < 4; index++) {
      stone.box(
        0.3,
        0.4,
        0.3,
        {
          x: x + Math.cos((index / 4) * Math.PI * 2) * 0.9,
          y: dims.bastionTop + 0.1,
          z: z + Math.sin((index / 4) * Math.PI * 2) * 0.9,
        },
        STONE.mid,
      );
    }
  }

  // Virgin of Good Success on the bastion corner.
  stone.box(
    1.4,
    0.7,
    1.4,
    {
      x: dims.bastionHalf - 4.2,
      y: dims.bastionTop + 0.35,
      z: dims.bastionFront - 1.6,
    },
    STONE.mid,
  );
  robedFigure(
    stone,
    dims.bastionHalf - 4.2,
    dims.bastionTop + 0.7,
    dims.bastionFront - 1.6,
    2.4,
    STONE.pale,
  );

  // A few cannon embrasures on the bastion face keep the scale honest.
  for (const x of [-7.2, 0, 7.2]) {
    stone.box(
      1.0,
      0.9,
      0.4,
      {
        x,
        y: 5.2,
        z: dims.bastionFront + 0.16,
      },
      "#4c463a",
    );
    stone.box(1.4, 0.26, 0.6, { x, y: 5.75, z: dims.bastionFront + 0.2 }, STONE.pale);
  }

  const carvedGeometry = stone.build();
  if (carvedGeometry) {
    const carved = new THREE.Mesh(carvedGeometry, materials.carved);
    carved.name = "belem:carved";
    group.add(carved);
  }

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
