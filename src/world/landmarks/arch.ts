import * as THREE from "three";
import type { TerrainSampler } from "../../contracts";
import { ARCO_DA_RUA_AUGUSTA, ARCO_INSCRIPTION, surveyDefinition } from "./anchors";
import {
  CarvedStone,
  STONE,
  addReliefText,
  countMeshes,
  createLandmarkMaterials,
  disposeObject3D,
  enableShadows,
  type LandmarkMaterials,
  type MeshCounts,
} from "./stone";
import type { FootprintSurvey } from "./survey";

/**
 * Original low-poly reconstruction of the Arco da Rua Augusta.
 *
 * The facade uses a single extruded profile with the arch cut out of it, so the
 * opening is a real tunnel: its reveal and barrel vault take the shadow
 * material, the square lintel and spandrels stay in raking light. Four engaged
 * columns, the archivolt, carved inscription, coat of arms, winged spandrels
 * and the crowning Glory group give the silhouette read from the Praça.
 */
export interface ArcoDaRuaAugustaOptions {
  readonly survey?: FootprintSurvey;
  readonly sampler?: TerrainSampler;
  readonly groundY?: number;
  /** `reduced` drops lettering and sculpture detail for a distant LOD. */
  readonly detail?: "full" | "reduced";
}

export interface LandmarkMeshStats extends MeshCounts {
  readonly buildMs: number;
}

export interface BuiltLandmark {
  readonly id: string;
  readonly name: string;
  readonly group: THREE.Group;
  readonly survey: FootprintSurvey;
  readonly materials: LandmarkMaterials;
  readonly stats: LandmarkMeshStats;
}

const ARCH_HEIGHT_M = ARCO_DA_RUA_AUGUSTA.heightM;

interface ArchDimensions {
  readonly width: number;
  readonly depth: number;
  readonly halfWidth: number;
  readonly frontZ: number;
  readonly backZ: number;
  readonly blockDepth: number;
  readonly openingHalf: number;
  readonly springY: number;
  readonly apexY: number;
  readonly orderTop: number;
  readonly atticTop: number;
  readonly atticFront: number;
  readonly crownTop: number;
}

function archDimensions(survey: FootprintSurvey): ArchDimensions {
  const width = survey.width;
  const depth = survey.depth;
  const frontInset = 1.45;
  const frontZ = depth / 2 - frontInset;
  const backZ = -depth / 2;
  const openingHalf = Math.min(4.65, Math.max(3.9, width * 0.205));
  const springY = 10.3;
  const orderTop = 16.35;
  const atticTop = 23.95;
  return {
    width,
    depth,
    halfWidth: width / 2,
    frontZ,
    backZ,
    blockDepth: frontZ - backZ,
    openingHalf,
    springY,
    apexY: springY + openingHalf,
    orderTop,
    atticTop,
    atticFront: frontZ - 0.7,
    crownTop: 24.75,
  };
}

function pedestal(
  stone: CarvedStone,
  x: number,
  z: number,
  width: number,
  depth: number,
  top: number,
  color: string,
): void {
  const height = 1.5;
  stone.box(width, 0.28, depth, { x, y: 0.62, z }, STONE.mid);
  stone.box(
    width * 0.88,
    height - 0.52,
    depth * 0.9,
    { x, y: 0.28 + (height - 0.52) / 2, z },
    color,
  );
  stone.box(width * 0.98, 0.24, depth * 0.96, { x, y: top - 0.12, z }, STONE.mid);
}

function column(
  stone: CarvedStone,
  x: number,
  z: number,
  baseY: number,
  topY: number,
  radius: number,
  segments: number,
): void {
  const shaftHeight = topY - baseY;
  stone.cylinder(
    radius * 1.34,
    radius * 1.5,
    radius * 0.34,
    segments,
    {
      x,
      y: baseY + radius * 0.17,
      z,
    },
    STONE.mid,
  );
  stone.cylinder(
    radius * 0.94,
    radius * 1.06,
    shaftHeight - radius * 1.1,
    segments,
    {
      x,
      y: baseY + radius * 0.34 + (shaftHeight - radius * 1.1) / 2,
      z,
    },
    STONE.light,
  );
  // Eight shallow flutes read as carving without the cost of 20-sided shafts.
  const fluteSegments = 8;
  for (let index = 0; index < fluteSegments; index++) {
    const angle = (index / fluteSegments) * Math.PI * 2;
    stone.box(
      radius * 0.12,
      shaftHeight * 0.86,
      radius * 0.12,
      {
        x: x + Math.cos(angle) * radius * 0.93,
        y: baseY + radius * 0.4 + shaftHeight * 0.45,
        z: z + Math.sin(angle) * radius * 0.93,
        rotationY: -angle,
      },
      STONE.pale,
    );
  }
  stone.capital(x, topY, z, radius, STONE.light);
  stone.addCapitalEars(x, topY, z, radius, STONE.pale);
}

/** Small winged allegory in the spandrel above the arch haunch. */
function spandrelFigure(stone: CarvedStone, x: number, y: number, z: number, mirror: number): void {
  const scale = 1;
  stone.cylinder(0.18 * scale, 0.26 * scale, 1.05 * scale, 6, { x, y: y + 0.52, z }, STONE.pale);
  stone.sphere(0.17 * scale, { x: x + 0.05 * mirror, y: y + 1.18, z }, STONE.light, 6, 4);
  // Swept wing: two thin triangular planes angled away from the body.
  stone.profile(
    [
      [0, 0],
      [1.05 * mirror, 0.55],
      [1.15 * mirror, 0.9],
      [0.1, 0.35],
    ],
    0.14,
    { x: x + 0.1 * mirror, y: y + 0.72, z: z + 0.02 },
    STONE.pale,
    false,
  );
  stone.profile(
    [
      [0, 0],
      [0.7 * mirror, 0.35],
      [0.8 * mirror, 0.62],
      [0.05, 0.22],
    ],
    0.12,
    { x: x + 0.1 * mirror, y: y + 0.45, z: z + 0.01 },
    STONE.warm,
    false,
  );
  stone.cylinder(
    0.06,
    0.08,
    0.8,
    5,
    {
      x: x - 0.16 * mirror,
      y: y + 0.95,
      z: z + 0.12,
      rotationZ: mirror * 0.7,
    },
    STONE.deep,
  );
}

/** Heroic standing figure, ~3.4 m tall before the base offset. */
function standingFigure(
  stone: CarvedStone,
  x: number,
  y: number,
  z: number,
  height: number,
  facing: number,
  detail: boolean,
): void {
  const unit = height / 3.4;
  const legY = y + 0.8 * unit;
  for (const side of [-1, 1]) {
    stone.cylinder(
      0.13 * unit,
      0.2 * unit,
      1.55 * unit,
      6,
      {
        x: x + side * 0.19 * unit,
        y: legY,
        z,
        rotationZ: side * 0.05,
      },
      STONE.pale,
    );
    stone.box(
      0.34 * unit,
      0.12 * unit,
      0.55 * unit,
      {
        x: x + side * 0.21 * unit,
        y: y + 0.08 * unit,
        z: z + 0.08 * unit,
      },
      STONE.mid,
    );
  }
  // Draped tunic and torso.
  stone.cylinder(
    0.36 * unit,
    0.46 * unit,
    1.25 * unit,
    7,
    {
      x,
      y: y + 1.72 * unit,
      z,
    },
    STONE.light,
  );
  stone.cylinder(
    0.3 * unit,
    0.38 * unit,
    0.72 * unit,
    7,
    {
      x,
      y: y + 2.65 * unit,
      z,
    },
    STONE.pale,
  );
  // Shoulders and head.
  stone.box(
    0.86 * unit,
    0.2 * unit,
    0.34 * unit,
    {
      x,
      y: y + 3.0 * unit,
      z,
    },
    STONE.pale,
  );
  stone.sphere(0.21 * unit, { x, y: y + 3.2 * unit, z: z + 0.02 }, STONE.light, 7, 5);
  if (!detail) return;
  // Arms: one raised, one holding a fasces or sword.
  stone.cylinder(
    0.085 * unit,
    0.11 * unit,
    1.05 * unit,
    5,
    {
      x: x + 0.45 * unit,
      y: y + 2.6 * unit,
      z: z + 0.02,
      rotationZ: -facing * 0.75,
    },
    STONE.light,
  );
  stone.cylinder(
    0.085 * unit,
    0.11 * unit,
    1.0 * unit,
    5,
    {
      x: x - 0.45 * unit,
      y: y + 2.45 * unit,
      z: z + 0.06,
      rotationZ: facing * 0.35,
    },
    STONE.light,
  );
  stone.box(
    0.1 * unit,
    1.5 * unit,
    0.1 * unit,
    {
      x: x - 0.68 * unit,
      y: y + 2.05 * unit,
      z: z + 0.1,
      rotationZ: facing * 0.12,
    },
    STONE.mid,
  );
  // Cloak folded behind the figure.
  stone.profile(
    [
      [-0.55, 0],
      [0.5, 0],
      [0.72, 1.55],
      [0.3, 2.1],
      [-0.35, 1.9],
      [-0.7, 0.9],
    ],
    0.18,
    { x, y: y + 0.45, z: z - 0.3 },
    STONE.warm,
    false,
  );
}

/** Reclining river allegory, the Tagus and Douro on the outer cornice. */
function recliningFigure(
  stone: CarvedStone,
  x: number,
  y: number,
  z: number,
  mirror: number,
): void {
  const length = 2.3;
  stone.cylinder(
    0.26,
    0.34,
    length,
    7,
    {
      x,
      y: y + 0.42,
      z,
      rotationZ: Math.PI / 2,
    },
    STONE.pale,
  );
  stone.sphere(
    0.26,
    { x: x + mirror * (length / 2 + 0.1), y: y + 0.78, z: z + 0.02 },
    STONE.light,
    7,
    5,
  );
  // Propped elbow and raised forearm.
  stone.cylinder(
    0.08,
    0.11,
    0.95,
    5,
    {
      x: x + mirror * 0.3,
      y: y + 0.95,
      z: z + 0.08,
      rotationZ: mirror * 0.85,
    },
    STONE.light,
  );
  // Urn spilling toward the square.
  stone.cylinder(
    0.34,
    0.22,
    0.72,
    8,
    {
      x: x - mirror * 1.15,
      y: y + 0.42,
      z: z + 0.14,
      rotationZ: mirror * 0.55,
    },
    STONE.warm,
  );
  // Draped cloth along the plinth.
  stone.profile(
    [
      [-1.1, 0],
      [1.0, 0],
      [1.35, 0.3],
      [0.8, 0.52],
      [-0.9, 0.46],
      [-1.35, 0.22],
    ],
    0.5,
    { x, y: y - 0.05, z: z - 0.15 },
    STONE.mid,
    false,
  );
}

function coatOfArms(stone: CarvedStone, y: number, z: number): void {
  stone.profile(
    [
      [-1.15, 1.1],
      [1.15, 1.1],
      [1.15, -0.2],
      [0.75, -0.75],
      [0, -1.3],
      [-0.75, -0.75],
      [-1.15, -0.2],
    ],
    0.28,
    { y, z },
    STONE.warm,
    false,
  );
  // Raised bordure stones along the shield edge.
  const bordurePoints: readonly (readonly [number, number])[] = [
    [-1.15, 1.1],
    [1.15, 1.1],
    [1.15, -0.2],
    [0.75, -0.75],
    [0, -1.3],
    [-0.75, -0.75],
    [-1.15, -0.2],
  ];
  for (let index = 0; index < bordurePoints.length; index++) {
    const a = bordurePoints[index];
    const b = bordurePoints[(index + 1) % bordurePoints.length];
    if (!a || !b) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    stone.box(
      0.12,
      length,
      0.12,
      {
        x: (a[0] + b[0]) / 2,
        y: y + (a[1] + b[1]) / 2,
        z: z + 0.32,
        rotationZ: -Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2,
      },
      STONE.shadow,
    );
  }
  // Five quinas, the Portuguese shield charges.
  const points: readonly (readonly [number, number])[] = [
    [0, 0.55],
    [-0.34, 0.25],
    [0.34, 0.25],
    [-0.22, -0.1],
    [0.22, -0.1],
  ];
  for (const [px, py] of points) {
    stone.cylinder(
      0.11,
      0.11,
      0.08,
      8,
      {
        x: px,
        y: y + py,
        z: z + 0.14,
        rotationX: Math.PI / 2,
      },
      "#8f7650",
    );
  }
  // Seven castle merlons around the bordure.
  for (let index = 0; index < 7; index++) {
    const angle = Math.PI * (0.15 + (0.7 * index) / 6);
    stone.box(
      0.13,
      0.16,
      0.1,
      {
        x: Math.cos(angle) * 0.78,
        y: y + 0.2 + Math.sin(angle) * 0.78,
        z: z + 0.12,
      },
      "#9a8560",
    );
  }
}

export function buildArcoDaRuaAugusta(options: ArcoDaRuaAugustaOptions = {}): BuiltLandmark {
  const started = performance.now();
  const detail = options.detail ?? "full";
  const survey =
    options.survey ??
    surveyDefinition(ARCO_DA_RUA_AUGUSTA, {
      sampler: options.sampler,
      groundY: options.groundY,
    });
  const dims = archDimensions(survey);
  const materials = createLandmarkMaterials();
  const group = new THREE.Group();
  group.name = "arco-da-rua-augusta";
  group.userData = {
    id: survey.id,
    landmark: "arco-da-rua-augusta",
    heightM: ARCH_HEIGHT_M,
    survey,
  };

  const shape = new THREE.Shape();
  shape.moveTo(-dims.halfWidth, 0);
  shape.lineTo(-dims.openingHalf, 0);
  shape.lineTo(-dims.openingHalf, dims.springY);
  shape.absarc(0, dims.springY, dims.openingHalf, Math.PI, 0, true);
  shape.lineTo(dims.openingHalf, dims.springY);
  shape.lineTo(dims.openingHalf, 0);
  shape.lineTo(dims.halfWidth, 0);
  shape.lineTo(dims.halfWidth, dims.orderTop);
  shape.lineTo(-dims.halfWidth, dims.orderTop);
  shape.closePath();

  const massGeometry = new THREE.ExtrudeGeometry(shape, {
    depth: dims.blockDepth,
    bevelEnabled: false,
    curveSegments: detail === "full" ? 24 : 12,
  });
  const mass = new THREE.Mesh(massGeometry, [materials.stone, materials.shadow]);
  mass.name = "arco:mass";
  mass.position.z = dims.backZ;
  group.add(mass);

  const stone = new CarvedStone();
  const front = dims.frontZ;
  // Rua Augusta elevation. The clock sits between the attic cornices.
  const back = dims.backZ;
  for (const y of [1.1, 14.4, 15.9, 22.7, 23.5]) {
    if (y > 2) stone.box(dims.width + 0.26, 0.33, 0.42, { y, z: back - 0.14 }, STONE.pale);
    for (const side of [-1, 1]) {
      const x = side * (dims.openingHalf + 2.45);
      stone.box(3.84, 0.28, 0.36, { x, y, z: back - 0.17 }, STONE.mid);
    }
  }
  for (const side of [-1, 1]) {
    for (const dx of [1.06, 4.14]) {
      const x = side * (dims.openingHalf + dx);
      stone.box(0.77, 14.1, 0.35, { x, y: 7.08, z: back - 0.12 }, STONE.pale);
      stone.box(1.16, 0.54, 0.42, { x, y: 13.6, z: back - 0.2 }, STONE.mid);
    }
  }
  stone.archRing(
    dims.openingHalf + 0.53,
    dims.openingHalf + 0.02,
    0.25,
    { y: dims.springY, z: back - 0.22 },
    STONE.warm,
    24,
  );
  for (const [radius, depth, tint] of [
    [2.72, 0.1, STONE.mid],
    [2.43, 0.18, "#443e34"],
    [2.26, 0.24, "#f6edd2"],
  ] as const) {
    stone.cylinder(
      radius,
      radius,
      0.14,
      48,
      { y: 19.25, z: back - depth, rotationX: Math.PI / 2 },
      tint,
    );
  }
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    stone.box(
      0.096,
      0.4,
      0.06,
      { x: -1.91 * Math.sin(a), y: 19.25 + 1.91 * Math.cos(a), z: back - 0.34, rotationZ: a },
      "#403728",
    );
  }
  for (const a of [-1.04, 0.87])
    stone.box(
      0.12,
      1.59,
      0.07,
      { x: -0.67 * Math.sin(a), y: 19.25 + 0.67 * Math.cos(a), z: back - 0.38, rotationZ: a },
      "#292824",
    );

  // The stepped podium belongs to the two piers. Keep the centre at street level.
  const podium = dims.halfWidth - dims.openingHalf;
  for (const side of [-1, 1]) {
    const x = side * (dims.openingHalf + podium / 2);
    stone.box(podium + 0.27, 0.24, 1.24, { x, y: 0.12, z: front + 0.58 }, STONE.mid);
    stone.box(podium + 0.12, 0.26, 0.84, { x, y: 0.35, z: front + 0.4 }, STONE.warm);
    stone.box(podium - 0.05, 0.52, 0.5, { x, y: 0.72, z: front + 0.22 }, STONE.pale);
  }

  // Order: four columns in two pairs plus corner pilasters.
  const columnTop = 13.95;
  const shaftBase = 1.42;
  const allColumns = [
    -(dims.openingHalf + 1.35),
    -(dims.openingHalf + 3.6),
    dims.openingHalf + 1.35,
    dims.openingHalf + 3.6,
  ];
  for (const x of allColumns) {
    pedestal(stone, x, front + 0.56, 1.5, 1.3, 1.55, STONE.warm);
    column(stone, x, front + 0.56, shaftBase, columnTop, 0.47, detail === "full" ? 14 : 8);
  }
  // Corner pilasters tie the order into the neighbouring blocks.
  for (const side of [-1, 1]) {
    const x = side * (dims.halfWidth - 0.62);
    stone.box(
      0.92,
      columnTop - shaftBase + 0.9,
      0.55,
      {
        x,
        y: shaftBase + (columnTop - shaftBase + 0.9) / 2 - 0.35,
        z: front + 0.16,
      },
      STONE.pale,
    );
    stone.box(1.16, 0.32, 0.7, { x, y: columnTop + 0.28, z: front + 0.24 }, STONE.mid);
    stone.box(1.05, 0.4, 0.66, { x, y: 1.7, z: front + 0.18 }, STONE.mid);
  }

  // Entablature: architrave, frieze, projecting cornice.
  stone.box(dims.width + 0.3, 0.58, 1.15, { y: 14.38, z: front + 0.28 }, STONE.pale);
  stone.box(dims.width + 0.1, 0.92, 0.95, { y: 15.12, z: front + 0.12 }, STONE.warm);
  stone.box(dims.width + 0.62, 0.44, 1.75, { y: 15.82, z: front + 0.4 }, STONE.mid);
  stone.box(dims.width + 0.4, 0.24, 1.55, { y: 16.14, z: front + 0.32 }, STONE.pale);

  // Arch surround, jambs and keystone.
  stone.archRing(
    dims.openingHalf + 0.6,
    dims.openingHalf + 0.02,
    0.5,
    { y: dims.springY, z: front + 0.12 },
    STONE.pale,
    detail === "full" ? 22 : 12,
  );
  for (const side of [-1, 1]) {
    stone.box(
      0.6,
      dims.springY,
      0.44,
      {
        x: side * (dims.openingHalf + 0.29),
        y: dims.springY / 2,
        z: front + 0.18,
      },
      STONE.warm,
    );
  }
  stone.profile(
    [
      [-0.72, 0],
      [0.72, 0],
      [1.05, 1.85],
      [-1.05, 1.85],
    ],
    0.5,
    { x: 0, y: dims.springY + dims.openingHalf + 0.9, z: front + 0.06 },
    STONE.pale,
  );
  // Carved archivolt extrados and a narrow inner bead.
  stone.archRing(
    dims.openingHalf + 0.94,
    dims.openingHalf + 0.82,
    0.2,
    { y: dims.springY, z: front + 0.34 },
    STONE.deep,
    22,
  );

  if (detail === "full") {
    for (const side of [-1, 1]) {
      spandrelFigure(stone, side * (dims.openingHalf + 2.05), 14.55, front + 0.36, side);
    }
  }

  // Attic with recessed inscription band and coat of arms.
  stone.box(
    dims.width - 0.2,
    dims.atticTop - dims.orderTop,
    5.4,
    {
      y: (dims.atticTop + dims.orderTop) / 2,
      z: dims.atticFront - 2.7,
    },
    STONE.pale,
  );
  stone.box(
    dims.width + 0.46,
    0.46,
    6.4,
    {
      y: dims.atticTop - 0.1,
      z: dims.atticFront - 2.7,
    },
    STONE.mid,
  );
  stone.box(
    dims.width - 0.7,
    0.34,
    0.42,
    {
      y: dims.orderTop + 0.35,
      z: dims.atticFront + 0.02,
    },
    STONE.warm,
  );
  for (const side of [-1, 1]) {
    stone.box(
      0.7,
      dims.atticTop - dims.orderTop - 1.2,
      0.32,
      {
        x: side * (dims.halfWidth - 1.1),
        y: (dims.atticTop + dims.orderTop) / 2,
        z: dims.atticFront + 0.06,
      },
      STONE.pale,
    );
  }
  stone.box(
    dims.width * 0.86,
    1.45,
    0.22,
    {
      y: 19.55,
      z: dims.atticFront + 0.04,
    },
    STONE.shadow,
  );
  if (detail === "full") {
    addReliefText(stone, ARCO_INSCRIPTION, {
      x: 0,
      y: 18.95,
      z: dims.atticFront + 0.17,
      height: 0.44,
      depth: 0.09,
      weight: 0.86,
      spacing: 0.09,
      color: STONE.light,
    });
  } else {
    // Distant LOD: a carved band that reads as lettering without the geometry.
    for (let index = 0; index < 26; index++) {
      stone.box(
        0.34,
        0.3,
        0.08,
        {
          x: -7.4 + index * 0.6,
          y: 19.5,
          z: dims.atticFront + 0.17,
        },
        index % 5 === 0 ? STONE.mid : STONE.light,
      );
    }
  }
  if (detail === "full") coatOfArms(stone, 21.75, dims.atticFront + 0.12);
  else stone.sphere(0.7, { y: 21.7, z: dims.atticFront + 0.2 }, STONE.pale, 8, 5);

  // Attic crown and sculpture platform.
  stone.box(dims.width + 0.3, 0.5, 6.5, { y: 24.1, z: dims.atticFront - 2.9 }, STONE.mid);
  stone.box(dims.width * 0.76, 0.4, 4.6, { y: 24.5, z: dims.atticFront - 2.6 }, STONE.pale);

  // Crowning allegories: Glory in the centre, Valour and Genius at the sides.
  const sculptureBase = dims.crownTop - 0.1;
  const groupZ = dims.atticFront - 1.75;
  standingFigure(stone, 0, sculptureBase, groupZ, 5.0, 1, detail === "full");
  standingFigure(stone, -3.1, sculptureBase, groupZ, 3.7, -1, detail === "full");
  standingFigure(stone, 3.1, sculptureBase, groupZ, 3.7, 1, detail === "full");
  if (detail === "full") {
    for (const side of [-1, 1]) {
      recliningFigure(stone, side * (dims.halfWidth - 2.6), 24.4, dims.atticFront - 0.4, side);
    }
    // Gilded laurel wreath raised by Glory.
    const wreath = new THREE.TorusGeometry(0.55, 0.075, 5, 14);
    stone.add(
      wreath,
      { x: 0.95, y: sculptureBase + 4.05, z: groupZ + 0.12, rotationY: 0.35 },
      "#8e7a3f",
    );
    // Wings behind Glory.
    for (const side of [-1, 1]) {
      stone.profile(
        [
          [0, 0],
          [1.35 * side, 0.7],
          [1.85 * side, 1.65],
          [1.35 * side, 2.4],
          [0.4 * side, 1.15],
        ],
        0.22,
        { x: side * 0.35, y: sculptureBase + 2.2, z: groupZ - 0.35 },
        STONE.warm,
        false,
      );
    }
  }

  // Shadowed passage: paved floor and three transverse ribs.
  stone.box(
    dims.openingHalf * 2 - 0.1,
    0.025,
    dims.blockDepth - 0.2,
    {
      y: 0.0125,
      z: (dims.backZ + front) / 2,
    },
    STONE.mid,
  );
  for (const ribZ of [dims.backZ + 2.6, (dims.backZ + front) / 2, front - 2.6]) {
    stone.archRing(
      dims.openingHalf + 0.26,
      dims.openingHalf - 0.04,
      0.52,
      { y: dims.springY, z: ribZ },
      STONE.deep,
      detail === "full" ? 18 : 10,
    );
  }

  const carvedGeometry = stone.build();
  if (carvedGeometry) {
    const carved = new THREE.Mesh(carvedGeometry, materials.carved);
    carved.name = "arco:carved";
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

export function disposeLandmark(built: BuiltLandmark): void {
  disposeObject3D(built.group);
}
