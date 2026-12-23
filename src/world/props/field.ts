import {
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Camera,
  type Material,
  type MeshStandardMaterial,
} from "three";

/**
 * One renderer for everything that stands about the city.
 *
 * Items are planted per tile. Every kind has a few levels of detail exported
 * from Blender; each level is one instanced draw over the items in view at that
 * distance. Neighbouring levels cross-fade through a dither, so nothing pops.
 * Shadows come from separate low-detail stand-ins, culled to the sun's view.
 */
export interface FieldPart {
  readonly geometry: BufferGeometry;
  readonly material: Material;
}

export interface FieldLevel {
  readonly parts: readonly FieldPart[];
  /** Metres from the eye, for an item of scale 1, at which the next level takes over. */
  readonly reach: number;
}

export interface FieldShadow {
  readonly geometry: BufferGeometry;
  readonly reach: number;
  /** Needed only where the caster has cut-outs. */
  readonly depth?: Material;
}

export interface FieldKind {
  readonly name: string;
  readonly levels: readonly FieldLevel[];
  readonly shadows: readonly FieldShadow[];
  /** Bounding sphere at scale 1, centred this far above the origin. */
  readonly radius: number;
  readonly middle: number;
  /** Far away, `keep` of the items grow to fill the gaps as the others shrink away. */
  readonly thin?: {
    readonly from: number;
    readonly to: number;
    readonly keep: number;
    readonly grow: number;
  };
}

export interface FieldItem {
  readonly kind: string;
  readonly matrix: Matrix4;
  readonly color?: Color;
  /** 0 to 1; items with a high rank are the first to be thinned out. */
  readonly rank?: number;
}

export interface Eye {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
}

/** Clearance in front of the lens for trees and furniture, in metres. */
export const lensClearance = { value: 3.2 };

/** Width of the cross-fade as a share of the distance where it starts. */
const FADE = 0.1;
const STEPS = 30;

/**
 * Packs a cross-fade into the red instance colour as a multiple of four:
 * 1 to 31 keeps that share of the pixels, 33 to 63 keeps the others.
 */
export function fadeCode(share: number, leaving: boolean): number {
  const step = 1 + Math.round(Math.max(0, Math.min(1, share)) * STEPS);
  return leaving ? step + 32 : step;
}

/**
 * Reads the packed cross-fade, and dissolves anything that comes between the
 * lens and the player. `near` is the distance at which an item is whole again,
 * shared so that it can follow the camera.
 */
export function fadeInField(
  material: MeshStandardMaterial,
  near: { readonly value: number } = { value: 0 },
): MeshStandardMaterial {
  const inner = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    shader.uniforms.fieldNear = near;
    shader.vertexShader = `varying float vFieldFade;\n${shader.vertexShader.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
      vFieldFade = 0.;
      #ifdef USE_INSTANCING_COLOR
      vFieldFade = floor(instanceColor.r * .25);
      vColor.r *= (instanceColor.r - vFieldFade * 4.) / instanceColor.r;
      #endif`,
    )}`;
    shader.fragmentShader = `varying float vFieldFade;\nuniform float fieldNear;\n${shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      float fieldGrain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      float fieldCode = floor(vFieldFade + .5);
      if (fieldCode > 32.5 ? fieldGrain < (fieldCode - 33.) / 30. : fieldCode > .5 && fieldGrain >= (fieldCode - 1.) / 30.) discard;
      if (fieldNear > 0. && smoothstep(fieldNear * .45, fieldNear, length(vViewPosition)) <= fieldGrain) discard;`,
    )}`;
  };
  return material;
}

const hidden = new MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** One growable instanced draw per part, all sharing the same placements. */
class Pool {
  readonly meshes: InstancedMesh[];
  count = 0;
  private capacity = 64;
  private matrices = attribute(this.capacity, 16);
  private colors = attribute(this.capacity, 3);

  constructor(
    name: string,
    parts: readonly FieldPart[],
    private readonly tinted: boolean,
  ) {
    this.meshes = parts.map(({ geometry, material }) => {
      const mesh = new InstancedMesh(geometry, material, 0);
      mesh.name = name;
      // Items are culled one by one; the batch as a whole surrounds the camera.
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = tinted;
      return mesh;
    });
    this.bind();
  }

  private bind() {
    for (const mesh of this.meshes) {
      mesh.instanceMatrix = this.matrices;
      if (this.tinted) mesh.instanceColor = this.colors;
    }
  }

  push(source: Float32Array, at: number, grow: number, tint: Float32Array, code: number) {
    if (this.count === this.capacity) {
      for (const mesh of this.meshes) mesh.dispose();
      const { matrices, colors } = this;
      this.capacity *= 2;
      this.matrices = attribute(this.capacity, 16);
      this.colors = attribute(this.capacity, 3);
      this.matrices.array.set(matrices.array);
      this.colors.array.set(colors.array);
      this.bind();
    }
    const to = this.count * 16;
    const matrix = this.matrices.array;
    for (let i = 0; i < 16; i++) matrix[to + i] = source[at * 16 + i]! * (i < 12 ? grow : 1);
    const color = this.colors.array;
    color[this.count * 3] = tint[at * 3]! + code * 4;
    color[this.count * 3 + 1] = tint[at * 3 + 1]!;
    color[this.count * 3 + 2] = tint[at * 3 + 2]!;
    this.count++;
  }

  commit() {
    for (const mesh of this.meshes) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
    }
    if (!this.count) return;
    for (const [data, size] of [
      [this.matrices, 16],
      [this.colors, 3],
    ] as const) {
      if (size === 3 && !this.tinted) continue;
      data.clearUpdateRanges();
      data.addUpdateRange(0, this.count * size);
      data.needsUpdate = true;
    }
  }
}

function attribute(capacity: number, size: number) {
  const made = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
  made.setUsage(DynamicDrawUsage);
  return made;
}

interface Plot {
  readonly kind: FieldKind;
  readonly count: number;
  /** Items below the thinning rank come first; only these are drawn far away. */
  readonly kept: number;
  readonly matrices: Float32Array;
  readonly tints: Float32Array;
  /** Centre x, y, z, scale and rank of each item. */
  readonly spots: Float32Array;
}

interface Tile {
  readonly plots: readonly Plot[];
  readonly bounds: Sphere;
  readonly count: number;
}

const SPOT = 5;

export type PropField = ReturnType<typeof createPropField>;

export function createPropField() {
  const group = new Group();
  group.name = "props";
  const kinds = new Map<string, { kind: FieldKind; levels: Pool[]; shadows: Pool[] }>();
  const tiles = new Map<string, Tile>();
  const last = { x: NaN, y: 0, z: 0 };
  const facing = new Vector3();
  const lastFacing = new Vector3();
  const eyeView = { known: false, matrix: new Matrix4(), frustum: new Frustum() };
  const sunView = { known: false, matrix: new Matrix4(), frustum: new Frustum() };
  const reach = new Sphere();
  let dirty = true;
  let age = 0;

  let mainCamera: Camera | undefined;

  /** The main camera is the one that stands where the last update said the eye is. */
  function noteCamera(camera: Camera) {
    if (!mainCamera) {
      const at = camera.matrixWorld.elements;
      if (Math.hypot(at[12]! - last.x, at[13]! - last.y, at[14]! - last.z) > 0.02) return;
      mainCamera = camera;
    } else if (mainCamera !== camera) return;
    camera.updateMatrixWorld();
    const at = camera.matrixWorld.elements;
    eyeView.known = true;
    eyeView.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    facing.set(at[8]!, at[9]!, at[10]!);
  }

  function define(kind: FieldKind) {
    if (kinds.has(kind.name)) return;
    const levels = kind.levels.map(({ parts }, level) => {
      const pool = new Pool(`${kind.name}:${level}`, parts, true);
      for (const mesh of pool.meshes) {
        mesh.onBeforeRender = (_renderer, _scene, camera) => noteCamera(camera);
      }
      return pool;
    });
    const shadows = kind.shadows.map(({ geometry, depth }, level) => {
      const pool = new Pool(`${kind.name}:shadow${level}`, [{ geometry, material: hidden }], false);
      for (const mesh of pool.meshes) {
        mesh.castShadow = true;
        if (depth) mesh.customDepthMaterial = depth;
        // Seen by the sun only: the main view draws none of the instances.
        mesh.onBeforeRender = () => {
          mesh.count = 0;
        };
        mesh.onBeforeShadow = (_renderer, _object, _camera, sun) => {
          mesh.count = pool.count;
          sunView.known = true;
          sunView.matrix.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
        };
      }
      return pool;
    });
    for (const pool of [...levels, ...shadows]) group.add(...pool.meshes);
    kinds.set(kind.name, { kind, levels, shadows });
  }

  function deal(eye: Eye) {
    const eyeY = eye.y ?? 0;
    if (eyeView.known) eyeView.frustum.setFromProjectionMatrix(eyeView.matrix);
    if (sunView.known) sunView.frustum.setFromProjectionMatrix(sunView.matrix);
    for (const { levels, shadows } of kinds.values()) {
      for (const pool of [...levels, ...shadows]) pool.count = 0;
    }
    const inside = (
      view: typeof eyeView,
      x: number,
      y: number,
      z: number,
      radius: number,
    ): boolean => {
      if (!view.known) return true;
      reach.center.set(x, y, z);
      reach.radius = radius;
      return view.frustum.intersectsSphere(reach);
    };
    for (const { plots, bounds } of tiles.values()) {
      const { x: tileX, y: tileY, z: tileZ } = bounds.center;
      const span = Math.hypot(tileX - eye.x, tileZ - eye.z);
      // The view of the last frame is used, so allow for a fast turn.
      const slack = 2 + 0.1 * span;
      const seen = inside(eyeView, tileX, tileY, tileZ, bounds.radius + slack);
      const shaded = inside(sunView, tileX, tileY, tileZ, bounds.radius + 4);
      const close = span < bounds.radius + 60;
      if (!seen && !shaded && !close) continue;
      for (const plot of plots) {
        const { kind, count, spots, matrices, tints } = plot;
        const { levels, shadows } = kinds.get(kind.name)!;
        const reaches = kind.levels;
        const lowest = levels.length - 1;
        const { thin } = kind;
        const all = thin && span - bounds.radius > thin.to ? plot.kept : count;
        for (let index = 0; index < all; index++) {
          const at = index * SPOT;
          const x = spots[at]!;
          const y = spots[at + 1]!;
          const z = spots[at + 2]!;
          const scale = spots[at + 3]!;
          const metres = Math.hypot(x - eye.x, y - eyeY, z - eye.z);
          const distance = metres / scale;
          const radius = kind.radius * scale;
          if (shaded && shadows.length) {
            const level = kind.shadows.findIndex((shadow) => distance < shadow.reach);
            if (level >= 0 && inside(sunView, x, y, z, radius + 2))
              shadows[level]!.push(matrices, index, 1, tints, 0);
          }
          if (!seen || !inside(eyeView, x, y, z, radius + 1 + 0.1 * metres)) {
            // Reflections look behind the camera, where the plainest level will do.
            if (metres < 60) levels[lowest]!.push(matrices, index, 1, tints, 0);
            continue;
          }
          let grow = 1;
          if (thin && metres > thin.from) {
            const t = Math.min(1, (metres - thin.from) / (thin.to - thin.from));
            if (spots[at + 4]! > thin.keep) {
              if (t >= 1) continue;
              grow = 1 - t;
            } else grow = 1 + (thin.grow - 1) * t;
          }
          for (let level = 0; level <= lowest; level++) {
            const limit = reaches[level]!.reach;
            const share = (distance - limit) / (limit * FADE);
            if (share >= 1) continue;
            if (!(share > 0)) {
              levels[level]!.push(matrices, index, grow, tints, 0);
              break;
            }
            levels[level]!.push(matrices, index, grow, tints, fadeCode(share, true));
            if (level < lowest)
              levels[level + 1]!.push(matrices, index, grow, tints, fadeCode(share, false));
            break;
          }
        }
      }
    }
    for (const { levels, shadows } of kinds.values()) {
      for (const pool of [...levels, ...shadows]) pool.commit();
    }
  }

  return {
    group,
    define,
    has: (kind: string) => kinds.has(kind),
    /** Items of an undefined kind are ignored, as when a model failed to load. */
    plant(id: string, items: readonly FieldItem[]) {
      const sorted = new Map<string, FieldItem[]>();
      for (const item of items) {
        if (!kinds.has(item.kind)) continue;
        const list = sorted.get(item.kind);
        if (list) list.push(item);
        else sorted.set(item.kind, [item]);
      }
      const points: Vector3[] = [];
      let widest = 0;
      const plots = [...sorted].map(([name, list]): Plot => {
        const { kind } = kinds.get(name)!;
        list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
        const keep = kind.thin?.keep ?? 1;
        const kept = list.filter(({ rank = 0 }) => rank <= keep).length;
        const matrices = new Float32Array(list.length * 16);
        const tints = new Float32Array(list.length * 3).fill(1);
        const spots = new Float32Array(list.length * SPOT);
        list.forEach(({ matrix, color, rank = 0 }, index) => {
          matrix.toArray(matrices, index * 16);
          color?.toArray(tints, index * 3);
          const scale = matrix.getMaxScaleOnAxis();
          const middle = new Vector3(0, kind.middle, 0).applyMatrix4(matrix);
          spots.set([middle.x, middle.y, middle.z, scale, rank], index * SPOT);
          points.push(middle);
          widest = Math.max(widest, kind.radius * scale);
        });
        return { kind, count: list.length, kept, matrices, tints, spots };
      });
      if (!points.length) return;
      const bounds = new Sphere().setFromPoints(points);
      bounds.radius += widest;
      tiles.set(id, { plots, bounds, count: points.length });
      dirty = true;
    },
    fell(id: string) {
      dirty = tiles.delete(id) || dirty;
    },
    /** Re-deals the levels once the eye has moved, turned or waited long enough. */
    update(eye: Eye) {
      const y = eye.y ?? 0;
      const moved = !(Math.hypot(eye.x - last.x, y - last.y, eye.z - last.z) < 0.25);
      Object.assign(last, { x: eye.x, y, z: eye.z });
      // A frame with no props in view does not run onBeforeRender. Refresh the
      // main camera here too, so turning back reveals its props immediately.
      if (mainCamera) noteCamera(mainCamera);
      if (!dirty && !moved && lastFacing.distanceToSquared(facing) < 2e-4 && ++age < 20) {
        return;
      }
      lastFacing.copy(facing);
      dirty = false;
      age = 0;
      deal(eye);
    },
    /** Instances drawn per kind and level, for tests and the debug overlay. */
    counts() {
      return Object.fromEntries(
        [...kinds].map(([name, { levels, shadows }]) => [
          name,
          { levels: levels.map((pool) => pool.count), shadows: shadows.map((pool) => pool.count) },
        ]),
      );
    },
    dispose() {
      for (const { levels, shadows } of kinds.values()) {
        for (const pool of [...levels, ...shadows]) for (const mesh of pool.meshes) mesh.dispose();
      }
      tiles.clear();
    },
  };
}
