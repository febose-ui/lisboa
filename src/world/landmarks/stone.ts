import * as THREE from "three";
import { setStaticBounds } from "../../assets/static-bounds";

/**
 * Carved-stone helpers for W06.
 *
 * Everything is original, vertex-coloured geometry merged into one buffer per
 * material so a monument costs one or two draw calls. No textures and no
 * external assets are used, which keeps the models deterministic in Node tests
 * and cheap in the browser.
 */
export const STONE = {
  light: "#e8dfc8",
  pale: "#ded2b5",
  warm: "#d3c3a1",
  mid: "#c4b392",
  deep: "#ad9c7c",
  shadow: "#857b66",
} as const;

export interface LandmarkMaterials {
  /** Flat-faced massing stone. */
  readonly stone: THREE.MeshStandardMaterial;
  /** Vertex-coloured carved detail: columns, cornices, sculpture. */
  readonly carved: THREE.MeshStandardMaterial;
  /** Recessed passage walls and window reveals. */
  readonly shadow: THREE.MeshStandardMaterial;
  /** Optional gilded or patinated metal accents. */
  readonly bronze: THREE.MeshStandardMaterial;
}

export function createLandmarkMaterials(): LandmarkMaterials {
  return {
    stone: new THREE.MeshStandardMaterial({
      color: "#ded2b5",
      roughness: 0.9,
      metalness: 0,
    }),
    carved: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0,
    }),
    shadow: new THREE.MeshStandardMaterial({
      color: "#7d7462",
      roughness: 0.96,
      metalness: 0,
    }),
    bronze: new THREE.MeshStandardMaterial({
      color: "#7c6a45",
      roughness: 0.46,
      metalness: 0.62,
    }),
  };
}

export function disposeLandmarkMaterials(materials: LandmarkMaterials): void {
  materials.stone.dispose();
  materials.carved.dispose();
  materials.shadow.dispose();
  materials.bronze.dispose();
}

export interface PartTransform {
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly rotationX?: number;
  readonly rotationY?: number;
  readonly rotationZ?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly scaleZ?: number;
}

interface CarvedPart {
  readonly geometry: THREE.BufferGeometry;
  readonly matrix: THREE.Matrix4;
  readonly color: THREE.Color;
}

const scratchMatrix = new THREE.Matrix4();
const scratchQuaternion = new THREE.Quaternion();
const scratchEuler = new THREE.Euler();
const scratchScale = new THREE.Vector3();
const scratchPosition = new THREE.Vector3();

function transformMatrix(transform: PartTransform): THREE.Matrix4 {
  scratchEuler.set(
    transform.rotationX ?? 0,
    transform.rotationY ?? 0,
    transform.rotationZ ?? 0,
    "YXZ",
  );
  scratchQuaternion.setFromEuler(scratchEuler);
  scratchScale.set(transform.scaleX ?? 1, transform.scaleY ?? 1, transform.scaleZ ?? 1);
  scratchPosition.set(transform.x ?? 0, transform.y ?? 0, transform.z ?? 0);
  return scratchMatrix.compose(scratchPosition, scratchQuaternion, scratchScale).clone();
}

/**
 * Collects authored primitives and merges them into a single vertex-coloured
 * buffer. Every primitive is converted to non-indexed form so primitives with
 * and without an index (extruded shapes, boxes, lathes) can merge together.
 */
export class CarvedStone {
  private readonly parts: CarvedPart[] = [];
  /** Deterministic per-part variation, in HSL lightness units. */
  private readonly variation: number;

  constructor(variation = 0.035) {
    this.variation = variation;
  }

  get partCount(): number {
    return this.parts.length;
  }

  add(geometry: THREE.BufferGeometry, transform: PartTransform, color: THREE.ColorRepresentation) {
    this.parts.push({
      geometry,
      matrix: transformMatrix(transform),
      color: new THREE.Color(color),
    });
    return this;
  }

  box(
    width: number,
    height: number,
    depth: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
  ) {
    return this.add(new THREE.BoxGeometry(width, height, depth), transform, color);
  }

  cylinder(
    radiusTop: number,
    radiusBottom: number,
    height: number,
    segments: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
  ) {
    return this.add(
      new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments, 1),
      transform,
      color,
    );
  }

  cone(
    radius: number,
    height: number,
    segments: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
  ) {
    return this.add(new THREE.ConeGeometry(radius, height, segments, 1), transform, color);
  }

  sphere(
    radius: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
    widthSegments = 8,
    heightSegments = 6,
  ) {
    return this.add(
      new THREE.SphereGeometry(radius, widthSegments, heightSegments),
      transform,
      color,
    );
  }

  prism(
    shape: THREE.Shape | THREE.Shape[],
    depth: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
    curveSegments = 12,
  ) {
    return this.add(
      new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments,
      }),
      transform,
      color,
    );
  }

  /**
   * Extrudes a 2D profile authored in XY along +Z, the usual way round for
   * facades. `centred` recentres the profile on its bounding box.
   */
  profile(
    points: readonly (readonly [number, number])[],
    depth: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
    centred = true,
  ) {
    const first = points[0];
    if (!first) return this;
    let offsetX = 0;
    let offsetY = 0;
    if (centred) {
      let minX = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const [px, py] of points) {
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
      }
      offsetX = (minX + maxX) / 2;
      offsetY = (minY + maxY) / 2;
    }
    const shape = new THREE.Shape();
    shape.moveTo(first[0] - offsetX, first[1] - offsetY);
    for (const point of points.slice(1)) shape.lineTo(point[0] - offsetX, point[1] - offsetY);
    shape.closePath();
    return this.prism(shape, depth, transform, color);
  }

  /** Half-annulus profile in XY, used for archivolts and passage ribs. */
  archRing(
    outerRadius: number,
    innerRadius: number,
    depth: number,
    transform: PartTransform,
    color: THREE.ColorRepresentation,
    segments = 18,
  ) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerRadius, Math.PI, 0, true);
    shape.absarc(0, 0, innerRadius, 0, Math.PI, false);
    shape.closePath();
    return this.prism(shape, depth, transform, color, segments);
  }

  /**
   * Carved capital: an abacus plus a bell and a torus echinus. Cheap enough to
   * repeat over every column while still reading as Corinthian from afar.
   */
  capital(x: number, y: number, z: number, radius: number, color: THREE.ColorRepresentation) {
    this.box(radius * 2.5, radius * 0.46, radius * 2.5, { x, y: y + radius * 0.9, z }, color);
    this.cylinder(
      radius * 1.42,
      radius * 1.06,
      radius * 0.7,
      10,
      { x, y: y + radius * 0.35, z },
      color,
    );
    this.cylinder(radius * 1.08, radius * 0.94, radius * 0.42, 10, { x, y: y, z }, color);
    return this;
  }

  /** Textured stone: small acanthus-like ears at each capital corner. */
  addCapitalEars(
    x: number,
    y: number,
    z: number,
    radius: number,
    color: THREE.ColorRepresentation,
  ) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.sphere(
          radius * 0.3,
          { x: x + sx * radius * 0.95, y: y + radius * 0.2, z: z + sz * radius * 0.95 },
          color,
          6,
          4,
        );
      }
    }
    return this;
  }

  build(): THREE.BufferGeometry | undefined {
    if (this.parts.length === 0) return undefined;
    const vertices = this.parts.reduce(
      (sum, { geometry }) =>
        sum + (geometry.index?.count ?? geometry.getAttribute("position").count),
      0,
    );
    const positions = new Float32Array(vertices * 3);
    const normals = new Float32Array(vertices * 3);
    const colors = new Float32Array(vertices * 3);
    const normalMatrix = new THREE.Matrix3();
    const point = new THREE.Vector3();
    let cursor = 0;
    for (const [partIndex, { geometry, matrix, color }] of this.parts.entries()) {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const count = geometry.index?.count ?? position.count;
      normalMatrix.getNormalMatrix(matrix);
      for (let index = 0; index < count; index++) {
        const vertex = geometry.index?.getX(index) ?? index;
        point.fromBufferAttribute(position, vertex).applyMatrix4(matrix).toArray(positions, cursor);
        point
          .fromBufferAttribute(normal, vertex)
          .applyNormalMatrix(normalMatrix)
          .toArray(normals, cursor);
        const shade = 1 + this.hashShade(partIndex, index);
        colors[cursor++] = color.r * shade;
        colors[cursor++] = color.g * shade;
        colors[cursor++] = color.b * shade;
      }
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    merged.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    setStaticBounds(merged);
    merged.name = "carved-stone";
    return merged;
  }

  /** Stable vertex-shade noise keyed on part index and vertex index. */
  private hashShade(partIndex: number, index: number): number {
    let hash = (partIndex + 1) * 374761393 + index * 668265263;
    hash = (hash ^ (hash >>> 13)) * 1274126177;
    const unit = ((hash ^ (hash >>> 16)) >>> 0) / 4294967295;
    return (unit - 0.5) * this.variation * 2;
  }
}

/* ------------------------------------------------------------------ */
/* Relief lettering                                                     */
/* ------------------------------------------------------------------ */

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"],
  H: ["101", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  M: ["101", "111", "111", "101", "101"],
  N: ["101", "111", "111", "111", "101"],
  O: ["010", "101", "101", "101", "010"],
  P: ["110", "101", "110", "100", "100"],
  Q: ["010", "101", "101", "110", "011"],
  R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
  V: ["101", "101", "101", "101", "010"],
  W: ["101", "101", "111", "111", "101"],
  X: ["101", "101", "010", "101", "101"],
  Y: ["101", "101", "010", "010", "010"],
  Z: ["111", "001", "010", "100", "111"],
  " ": ["000", "000", "000", "000", "000"],
  ".": ["000", "000", "000", "000", "010"],
  "-": ["000", "000", "111", "000", "000"],
};

export interface ReliefTextOptions {
  /** Cap height in metres. */
  readonly height: number;
  /** Relief depth in metres. */
  readonly depth?: number;
  /** Stroke thickness as a fraction of the glyph height. */
  readonly weight?: number;
  readonly spacing?: number;
}

/**
 * Lays out carved capital letters on the XY plane at `z`. Each glyph pixel is a
 * small raised block, which survives low-poly LOD and reads as inscription from
 * the square without a texture.
 */
export function addReliefText(
  stone: CarvedStone,
  text: string,
  options: ReliefTextOptions & {
    x: number;
    y: number;
    z: number;
    color: THREE.ColorRepresentation;
  },
): number {
  const height = options.height;
  const pixel = height / 5;
  const weight = options.weight ?? 0.82;
  const stroke = pixel * weight;
  const depth = options.depth ?? pixel * 0.55;
  const spacing = options.spacing ?? pixel * 0.7;
  const letterAdvance = pixel * 3 + spacing;
  const totalWidth = text.length * letterAdvance - spacing;
  let cursor = options.x - totalWidth / 2;
  for (const raw of text.toUpperCase()) {
    const glyph = GLYPHS[raw];
    if (!glyph) {
      cursor += letterAdvance;
      continue;
    }
    for (let row = 0; row < 5; row++) {
      const line = glyph[row] ?? "";
      for (let column = 0; column < 3; column++) {
        if (line[column] !== "1") continue;
        stone.box(
          stroke,
          stroke,
          depth,
          {
            x: cursor + column * pixel + pixel / 2,
            y: options.y + (4 - row) * pixel + pixel / 2,
            z: options.z,
          },
          options.color,
        );
      }
    }
    cursor += letterAdvance;
  }
  return totalWidth;
}

/* ------------------------------------------------------------------ */
/* Mesh statistics and disposal                                        */
/* ------------------------------------------------------------------ */

export interface MeshCounts {
  readonly meshes: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly drawCalls: number;
}

export function countMeshes(root: THREE.Object3D): MeshCounts {
  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  let drawCalls = 0;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    meshes += 1;
    const position = object.geometry.getAttribute("position");
    if (position) vertices += position.count;
    if (object.geometry.index) triangles += object.geometry.index.count / 3;
    else if (position) triangles += position.count / 3;
    drawCalls += Array.isArray(object.material) ? object.material.length : 1;
  });
  return { meshes, vertices, triangles: Math.round(triangles), drawCalls };
}

/** Disposes every geometry and material below `root` exactly once. */
export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    // Instance matrices and colours own GPU buffers independent of geometry.
    if (object instanceof THREE.InstancedMesh) object.dispose();
    geometries.add(object.geometry);
    if (Array.isArray(object.material)) {
      for (const material of object.material) materials.add(material);
    } else {
      materials.add(object.material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

/** Flags every mesh for shadow casting and receiving. */
export function enableShadows(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
}
