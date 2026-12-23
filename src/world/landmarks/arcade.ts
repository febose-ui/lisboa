import * as THREE from "three";
import type { Vec2 } from "../../contracts";
import { CarvedStone, STONE, countMeshes, disposeObject3D, enableShadows } from "./stone";
import type { LandmarkMeshStats } from "./arch";

/**
 * Reusable Pombaline arcade rows for the Praça do Comércio wings.
 *
 * A row is authored with its facade on local z = 0 facing +Z and its mass
 * extending behind the facade. Ground-floor arches, pilaster bays, upper
 * windows, balconies and the cornice merge into one vertex-coloured mesh, so a
 * 60 m wing costs a single draw call.
 */
export interface ArcadeRowOptions {
  readonly windowGlow?: { value: number };
  /** Facade length in metres. */
  readonly length?: number;
  /** Bay count; defaults to one bay per 4.6 m. */
  readonly bays?: number;
  /** Total facade height including the cornice. */
  readonly height?: number;
  /** Depth of the mass behind the facade. */
  readonly depth?: number;
  readonly floors?: number;
  readonly detail?: "full" | "reduced";
}

export interface BuiltArcadeRow {
  readonly group: THREE.Group;
  readonly length: number;
  readonly bays: number;
  readonly heightM: number;
  readonly stats: LandmarkMeshStats;
}

const WALL = "#edbc56";
const WALL_SHADE = "#c9ad75";
const TRIM = "#f0e6ce";
const SHADOW = "#4a4437";
const IRON = "#3f4038";
const ROOF = "#a85f42";

export function buildArcadeRow(options: ArcadeRowOptions = {}): BuiltArcadeRow {
  const started = performance.now();
  const length = options.length ?? 56;
  const bays = Math.max(2, options.bays ?? Math.round(length / 4.6));
  const height = options.height ?? 13.6;
  const massDepth = options.depth ?? 10;
  const floors = Math.max(1, options.floors ?? 3);
  const detail = options.detail ?? "full";
  const bayWidth = length / bays;
  const pierWidth = Math.min(1.05, bayWidth * 0.24);
  const opening = bayWidth - pierWidth;
  const groundHeight = height * 0.43;
  const radius = opening / 2;
  const springY = Math.min(groundHeight * 0.63, groundHeight - radius - 0.35);
  const upperHeight = height - groundHeight;
  const floorHeight = upperHeight / floors;

  const stone = new CarvedStone(0.02);
  const x0 = -length / 2;

  // Arcade back wall and shaded shopfronts.
  stone.box(length, groundHeight, 0.5, { y: groundHeight / 2, z: -massDepth + 0.25 }, SHADOW);
  for (let bay = 0; bay < bays; bay++) {
    const cx = x0 + (bay + 0.5) * bayWidth;
    stone.box(
      opening * 0.62,
      groundHeight * 0.52,
      0.22,
      {
        x: cx,
        y: groundHeight * 0.26,
        z: -massDepth + 0.56,
      },
      "#5b5343",
    );
    if (detail === "full") {
      for (let pane = 0; pane < 2; pane++) {
        stone.box(
          opening * 0.22,
          groundHeight * 0.34,
          0.12,
          {
            x: cx + (pane === 0 ? -1 : 1) * opening * 0.13,
            y: groundHeight * 0.56,
            z: -massDepth + 0.58,
          },
          "#6d6653",
        );
      }
    }
  }

  // Piers, arches and spandrels.
  for (let pier = 0; pier <= bays; pier++) {
    const x = x0 + pier * bayWidth;
    stone.box(
      pierWidth,
      groundHeight,
      massDepth * 0.55,
      {
        x,
        y: groundHeight / 2,
        z: -massDepth * 0.275,
      },
      WALL,
    );
    stone.box(
      pierWidth + 0.16,
      0.36,
      massDepth * 0.57,
      {
        x,
        y: 0.18,
        z: -massDepth * 0.275,
      },
      WALL_SHADE,
    );
    stone.box(
      pierWidth + 0.12,
      0.26,
      0.55,
      {
        x,
        y: 1.05,
        z: -0.24,
      },
      TRIM,
    );
  }
  for (let bay = 0; bay < bays; bay++) {
    const cx = x0 + (bay + 0.5) * bayWidth;
    const spandrel = new THREE.Shape();
    spandrel.moveTo(-radius, groundHeight);
    spandrel.lineTo(-radius, springY);
    spandrel.absarc(0, springY, radius, Math.PI, 0, true);
    spandrel.lineTo(radius, springY);
    spandrel.lineTo(radius, groundHeight);
    spandrel.closePath();
    stone.add(
      new THREE.ExtrudeGeometry(spandrel, {
        depth: 0.85,
        bevelEnabled: false,
        curveSegments: detail === "full" ? 16 : 8,
      }),
      { x: cx, z: -0.85 },
      WALL,
    );
    stone.archRing(
      radius + 0.3,
      radius + 0.02,
      0.5,
      { x: cx, y: springY, z: -0.16 },
      TRIM,
      detail === "full" ? 18 : 10,
    );
    if (detail === "full") {
      // Keystone on each arch.
      stone.profile(
        [
          [-0.22, 0],
          [0.22, 0],
          [0.34, 0.68],
          [-0.34, 0.68],
        ],
        0.34,
        { x: cx, y: springY + radius - 0.2, z: -0.05 },
        STONE.light,
      );
    }
  }
  stone.box(length, 0.55, 0.85, { y: groundHeight + 0.25, z: -0.42 }, TRIM);

  // Upper massing and facade.
  stone.box(
    length,
    upperHeight + 0.1,
    massDepth,
    {
      y: groundHeight + upperHeight / 2,
      z: -massDepth / 2,
    },
    WALL,
  );
  stone.box(length, 0.3, 0.3, { y: groundHeight + 0.1, z: 0.06 }, WALL_SHADE);

  for (let floor = 0; floor < floors; floor++) {
    const floorY = groundHeight + floorHeight * (floor + 0.5);
    for (let bay = 0; bay < bays; bay++) {
      const cx = x0 + (bay + 0.5) * bayWidth;
      const windowWidth = Math.min(1.5, bayWidth * 0.34);
      const windowHeight = floorHeight * 0.56;
      stone.box(
        windowWidth,
        windowHeight,
        0.18,
        {
          x: cx,
          y: floorY,
          z: 0.04,
        },
        (bay + floor) % 3 === 0 ? "#49616b" : "#344758",
      );
      if (detail === "full") {
        stone.box(0.058, windowHeight, 0.06, { x: cx, y: floorY, z: 0.16 }, TRIM);
        stone.box(windowWidth, 0.057, 0.06, { x: cx, y: floorY + 0.15, z: 0.16 }, TRIM);
        for (const side of [-1, 1])
          stone.box(
            0.35,
            windowHeight,
            0.09,
            { x: cx + side * (windowWidth * 0.5 + 0.32), y: floorY, z: 0.065 },
            "#315950",
          );
      }
      stone.box(
        windowWidth + 0.28,
        0.16,
        0.3,
        {
          x: cx,
          y: floorY - windowHeight / 2 - 0.08,
          z: 0.06,
        },
        TRIM,
      );
      stone.box(
        windowWidth + 0.2,
        0.14,
        0.26,
        {
          x: cx,
          y: floorY + windowHeight / 2 + 0.07,
          z: 0.06,
        },
        TRIM,
      );
      for (const side of [-1, 1]) {
        stone.box(
          0.16,
          windowHeight,
          0.24,
          {
            x: cx + side * (windowWidth / 2 + 0.08),
            y: floorY,
            z: 0.06,
          },
          TRIM,
        );
      }
      if (detail === "full") {
        // Wrought-iron Juliet balcony on the first upper floor.
        if (floor === 0) {
          stone.box(
            windowWidth + 0.5,
            0.12,
            0.5,
            { x: cx, y: floorY - windowHeight / 2 - 0.2, z: 0.2 },
            TRIM,
          );
          for (let bar = 0; bar < 5; bar++) {
            stone.box(
              0.05,
              0.62,
              0.05,
              {
                x: cx - windowWidth / 2 + (bar / 4) * windowWidth,
                y: floorY - windowHeight / 2 + 0.08,
                z: 0.34,
              },
              IRON,
            );
          }
          stone.box(
            windowWidth + 0.3,
            0.06,
            0.06,
            {
              x: cx,
              y: floorY - windowHeight / 2 + 0.4,
              z: 0.34,
            },
            IRON,
          );
        }
      }
      // Pilaster between bays.
      stone.box(
        0.42,
        upperHeight - 0.4,
        0.28,
        {
          x: x0 + bay * bayWidth,
          y: groundHeight + upperHeight / 2,
          z: 0.07,
        },
        TRIM,
      );
    }
  }

  // Cornice, parapet and terracotta roof band.
  stone.box(
    length + 0.4,
    0.5,
    massDepth + 0.8,
    {
      y: height - 0.25,
      z: -massDepth / 2,
    },
    TRIM,
  );
  stone.box(
    length + 0.2,
    0.35,
    massDepth + 0.4,
    {
      y: height + 0.2,
      z: -massDepth / 2,
    },
    ROOF,
  );
  for (let bay = 0; bay < bays; bay += 2) {
    const cx = x0 + (bay + 0.5) * bayWidth;
    stone.box(1.4, 0.5, 1.2, { x: cx, y: height + 0.6, z: -1.6 }, WALL_SHADE);
  }
  // Chimneys break the roofline.
  for (let index = 1; index < bays; index += 3) {
    const cx = x0 + index * bayWidth;
    stone.box(0.6, 1.1, 0.6, { x: cx, y: height + 0.85, z: -massDepth * 0.7 }, TRIM);
  }

  const geometry = stone.build();
  const group = new THREE.Group();
  group.name = "praca-arcade";
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.04,
  });
  const glow = options.windowGlow;
  if (glow) {
    // The lighter blue panes mark occupied rooms. Stone shading preserves
    // colour ratios, so the mask survives merging without a second draw.
    material.onBeforeCompile = (shader) => {
      shader.uniforms.windowGlow = glow;
      shader.fragmentShader =
        "uniform float windowGlow;\n" +
        shader.fragmentShader.replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
      float occupied=step(vColor.r*1.6,vColor.b)*step(vColor.b*.75,vColor.g)*step(vColor.g,vColor.b);
      totalEmissiveRadiance+=occupied*windowGlow*vec3(1.,.51,.19);`,
        );
    };
  }
  if (geometry) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = "arcade:carved";
    group.add(mesh);
  }
  const stats: LandmarkMeshStats = { ...countMeshes(group), buildMs: performance.now() - started };
  enableShadows(group);
  return { group, length, bays, heightM: height, stats };
}

export interface PracaArcadesOptions {
  readonly centre: Vec2;
  readonly width: number;
  readonly depth: number;
  /** Plaza surface height the wings stand on. */
  readonly groundY?: number;
  /** Width of the open gap for Rua Augusta on the north wing. */
  readonly archGap?: number;
  /** World X the north gap is centred on; defaults to the plaza centre. */
  readonly archGapCentreX?: number;
  readonly height?: number;
  readonly detail?: "full" | "reduced";
}

export interface BuiltPracaArcades {
  readonly group: THREE.Group;
  readonly rows: readonly BuiltArcadeRow[];
  readonly stats: LandmarkMeshStats;
}

interface RowPlacement {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly length: number;
}

/**
 * Three Pombaline wings around the Praça, with the Rua Augusta gap left open in
 * the north wing so the arch can stand between them.
 */
export function buildPracaArcades(options: PracaArcadesOptions): BuiltPracaArcades {
  const started = performance.now();
  const gap = options.archGap ?? 34;
  const sideLength = Math.max(24, options.depth - 22);
  const northSegment = Math.max(20, (options.width - gap) / 2 - 2);
  const placements: readonly RowPlacement[] = [
    {
      x: options.centre.x - options.width / 2,
      z: options.centre.z,
      heading: Math.PI / 2,
      length: sideLength,
    },
    {
      x: options.centre.x + options.width / 2,
      z: options.centre.z,
      heading: -Math.PI / 2,
      length: sideLength,
    },
    {
      x: options.centre.x - gap / 2 - northSegment / 2,
      z: options.centre.z - options.depth / 2,
      heading: 0,
      length: northSegment,
    },
    {
      x: options.centre.x + gap / 2 + northSegment / 2,
      z: options.centre.z - options.depth / 2,
      heading: 0,
      length: northSegment,
    },
  ];

  const group = new THREE.Group();
  group.name = "praca-arcades";
  const rows: BuiltArcadeRow[] = [];
  for (const placement of placements) {
    const row = buildArcadeRow({
      length: placement.length,
      height: options.height,
      detail: options.detail,
    });
    row.group.position.set(placement.x, options.groundY ?? 0, placement.z);
    row.group.rotation.y = placement.heading;
    row.group.updateMatrixWorld(true);
    group.add(row.group);
    rows.push(row);
  }
  const totals = rows.reduce(
    (sum, row) => ({
      meshes: sum.meshes + row.stats.meshes,
      vertices: sum.vertices + row.stats.vertices,
      triangles: sum.triangles + row.stats.triangles,
      drawCalls: sum.drawCalls + row.stats.drawCalls,
      buildMs: sum.buildMs + row.stats.buildMs,
    }),
    { meshes: 0, vertices: 0, triangles: 0, drawCalls: 0, buildMs: 0 },
  );
  const stats: LandmarkMeshStats = {
    ...totals,
    buildMs: performance.now() - started,
  };
  return { group, rows, stats };
}

export function disposePracaArcades(arcades: BuiltPracaArcades): void {
  disposeObject3D(arcades.group);
}
