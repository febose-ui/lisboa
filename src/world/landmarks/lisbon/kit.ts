import * as THREE from "three";
import { FAR_SEEN } from "../../env/stream-haze";
import type { Vec2 } from "../../../contracts";

/**
 * A tiny vertex-coloured mesh writer for the Lisbon landmark models.
 *
 * Every landmark on this branch is original procedural geometry: boxes,
 * prisms, extruded OSM footprints and swept profiles, written straight into
 * flat arrays and merged into one `BufferGeometry` per material so a monument
 * costs one or two draw calls. No textures, no external assets.
 */
export class MeshKit {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly color = new THREE.Color();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  get vertexCount() {
    return this.positions.length / 3;
  }

  /** One flat triangle; vertices counter-clockwise seen from the front. */
  tri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    color: THREE.ColorRepresentation,
  ) {
    this.a.set(ax, ay, az);
    this.b.set(bx, by, bz);
    this.c.set(cx, cy, cz);
    this.n.subVectors(this.b, this.a).cross(this.d.subVectors(this.c, this.a)).normalize();
    this.color.set(color);
    for (const v of [this.a, this.b, this.c]) {
      this.positions.push(v.x, v.y, v.z);
      this.normals.push(this.n.x, this.n.y, this.n.z);
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
  }

  /** Quad a→b→c→d, counter-clockwise from the front. */
  quad(
    a: THREE.Vector3Like,
    b: THREE.Vector3Like,
    c: THREE.Vector3Like,
    d: THREE.Vector3Like,
    color: THREE.ColorRepresentation,
  ) {
    this.tri(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, color);
    this.tri(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z, color);
  }

  /**
   * Oriented box: centre, half extents along local X/Y/Z and a yaw about +Y.
   * `top` optionally tapers the upper face (fraction of the base half extents).
   */
  box(
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    yaw: number,
    color: THREE.ColorRepresentation,
    top = 1,
  ) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const p = (lx: number, ly: number, lz: number) => {
      const s = ly > 0 ? top : 1;
      const x = lx * s;
      const z = lz * s;
      return { x: cx + x * cos + z * sin, y: cy + ly, z: cz - x * sin + z * cos };
    };
    const v = [
      p(-hx, -hy, -hz),
      p(hx, -hy, -hz),
      p(hx, hy, -hz),
      p(-hx, hy, -hz),
      p(-hx, -hy, hz),
      p(hx, -hy, hz),
      p(hx, hy, hz),
      p(-hx, hy, hz),
    ] as const;
    this.quad(v[4], v[5], v[6], v[7], color); // +Z
    this.quad(v[1], v[0], v[3], v[2], color); // −Z
    this.quad(v[5], v[1], v[2], v[6], color); // +X
    this.quad(v[0], v[4], v[7], v[3], color); // −X
    this.quad(v[7], v[6], v[2], v[3], color); // top
    this.quad(v[0], v[1], v[5], v[4], color); // bottom
  }

  /** Square-section beam between two points. */
  beam(
    from: THREE.Vector3Like,
    to: THREE.Vector3Like,
    width: number,
    depth: number,
    color: THREE.ColorRepresentation,
  ) {
    const dir = new THREE.Vector3(to.x - from.x, to.y - from.y, to.z - from.z);
    const length = dir.length();
    if (length < 1e-4) return;
    dir.divideScalar(length);
    const up = Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3()
      .crossVectors(dir, up)
      .normalize()
      .multiplyScalar(width / 2);
    const lift = new THREE.Vector3()
      .crossVectors(side, dir)
      .normalize()
      .multiplyScalar(depth / 2);
    const f = new THREE.Vector3(from.x, from.y, from.z);
    const t = new THREE.Vector3(to.x, to.y, to.z);
    const corners = (o: THREE.Vector3) => [
      o.clone().sub(side).sub(lift),
      o.clone().add(side).sub(lift),
      o.clone().add(side).add(lift),
      o.clone().sub(side).add(lift),
    ];
    const s = corners(f);
    const e = corners(t);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(s[i]!, e[i]!, e[j]!, s[j]!, color);
    }
    this.quad(s[0]!, s[1]!, s[2]!, s[3]!, color);
    this.quad(e[3]!, e[2]!, e[1]!, e[0]!, color);
  }

  /**
   * Vertical prism over a footprint ring (any winding), walls plus a flat cap.
   * Pass `holes` for footprints with courtyards: the hole edges become inward
   * walls and the cap is triangulated around them.
   */
  prism(
    ring: readonly Vec2[],
    y0: number,
    y1: number,
    color: THREE.ColorRepresentation,
    cap: THREE.ColorRepresentation | null = color,
    holes: readonly (readonly Vec2[])[] = [],
  ) {
    const open = (source: readonly Vec2[]) =>
      source.length > 1 && samePoint(source[0]!, source.at(-1)!) ? source.slice(0, -1) : source;
    const points = open(ring);
    if (points.length < 3) return;
    const openHoles = holes.map(open).filter((hole) => hole.length >= 3);
    const wall = (source: readonly Vec2[], insideOut: boolean) => {
      const ccw = signedArea(source) < 0; // game Z points south, so flip the usual test
      for (let i = 0; i < source.length; i++) {
        const p = source[i]!;
        const q = source[(i + 1) % source.length]!;
        const [a, b] = ccw !== insideOut ? [p, q] : [q, p];
        this.quad(
          { x: a.x, y: y0, z: a.z },
          { x: b.x, y: y0, z: b.z },
          { x: b.x, y: y1, z: b.z },
          { x: a.x, y: y1, z: a.z },
          color,
        );
      }
    };
    wall(points, false);
    for (const hole of openHoles) wall(hole, true);
    if (cap !== null) {
      const contour = points.map((p) => new THREE.Vector2(p.x, p.z));
      const holeContours = openHoles.map((hole) => hole.map((p) => new THREE.Vector2(p.x, p.z)));
      const triangles = THREE.ShapeUtils.triangulateShape(contour, holeContours);
      const all = [...points, ...openHoles.flat()];
      for (const [i, j, k] of triangles as [number, number, number][]) {
        const a = all[i]!;
        const b = all[j]!;
        const c = all[k]!;
        // Make the cap face up whatever the triangulation winding.
        const up = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) < 0;
        if (up) this.tri(a.x, y1, a.z, b.x, y1, b.z, c.x, y1, c.z, cap);
        else this.tri(a.x, y1, a.z, c.x, y1, c.z, b.x, y1, b.z, cap);
      }
    }
  }

  /** Row of crenellation merlons along a polyline at height `y`. */
  merlons(
    points: readonly Vec2[],
    y: number,
    color: THREE.ColorRepresentation,
    spacing = 2.4,
    size = 0.9,
    height = 1.1,
    closed = true,
  ) {
    const count = closed ? points.length : points.length - 1;
    for (let i = 0; i < count; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) - Math.PI / 2;
      const n = Math.floor(length / spacing);
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        this.box(
          a.x + (b.x - a.x) * t,
          y + height / 2,
          a.z + (b.z - a.z) * t,
          size / 2,
          height / 2,
          size / 2,
          yaw,
          color,
        );
      }
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return geometry;
  }
}

export function samePoint(a: Vec2, b: Vec2) {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6;
}

export function signedArea(ring: readonly Vec2[]) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

export function centroid(ring: readonly Vec2[]): Vec2 {
  let x = 0;
  let z = 0;
  for (const p of ring) {
    x += p.x;
    z += p.z;
  }
  return { x: x / ring.length, z: z / ring.length };
}

/** Shared vertex-coloured materials for every Lisbon landmark. */
export function createKitMaterials() {
  // Landmarks are single models, so they show beyond the streamed tiles.
  const materials = {
    // Double-sided so authored quads never vanish because of winding.
    matte: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0,
      side: THREE.DoubleSide,
    }),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.35,
      side: THREE.DoubleSide,
    }),
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      emissive: "#ffd9a0",
      emissiveIntensity: 0,
    }),
  };
  for (const material of Object.values(materials)) {
    material.defines = { ...material.defines, [FAR_SEEN]: "" };
    // Lit faces would stripe themselves; the far side of a solid casts the same shadow.
    material.shadowSide = THREE.BackSide;
  }
  return materials;
}
export type KitMaterials = ReturnType<typeof createKitMaterials>;

export function kitMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
  shadows = true,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Splits a long mesh into sections along its longest horizontal axis so the
 * renderer can frustum-cull the parts that are out of view. Returns the
 * original mesh alone when it is too small to be worth splitting.
 */
export function sectionMesh(mesh: THREE.Mesh, sections: number): THREE.Mesh[] {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  if (!position || sections < 2) return [mesh];
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return [mesh];
  const spanX = box.max.x - box.min.x;
  const spanZ = box.max.z - box.min.z;
  const axis = spanX >= spanZ ? "x" : "z";
  const min = box.min[axis];
  const span = Math.max(spanX, spanZ);
  const count = Math.min(sections, Math.max(1, Math.floor(span / 40)));
  if (count < 2) return [mesh];
  const index = geometry.getIndex();
  const cornerCount = index ? index.count : position.count;
  const triangleCount = Math.floor(cornerCount / 3);
  const buckets: number[][] = Array.from({ length: count }, () => []);
  const cornerAt = (corner: number) => (index ? index.getX(corner) : corner);
  for (let triangle = 0; triangle < triangleCount; triangle++) {
    const a = cornerAt(triangle * 3);
    const b = cornerAt(triangle * 3 + 1);
    const c = cornerAt(triangle * 3 + 2);
    const centre =
      ((axis === "x"
        ? position.getX(a) + position.getX(b) + position.getX(c)
        : position.getZ(a) + position.getZ(b) + position.getZ(c)) /
        3 -
        min) /
      span;
    const bucket = Math.min(count - 1, Math.max(0, Math.floor(centre * count)));
    buckets[bucket]!.push(a, b, c);
  }
  const parts: THREE.Mesh[] = [];
  for (const [bucket, corners] of buckets.entries()) {
    if (!corners.length) continue;
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      const source = attribute as THREE.BufferAttribute;
      const size = source.itemSize;
      const Ctor = source.array.constructor as new (length: number) => THREE.TypedArray;
      const array = new Ctor(corners.length * size);
      for (let at = 0; at < corners.length; at++) {
        const from = corners[at]! * size;
        for (let component = 0; component < size; component++)
          array[at * size + component] = source.array[from + component]!;
      }
      part.setAttribute(name, new THREE.BufferAttribute(array, size, source.normalized));
    }
    part.computeBoundingBox();
    part.computeBoundingSphere();
    const piece = new THREE.Mesh(part, mesh.material);
    piece.name = `${mesh.name}:${bucket}`;
    piece.castShadow = mesh.castShadow;
    piece.receiveShadow = mesh.receiveShadow;
    piece.position.copy(mesh.position);
    piece.quaternion.copy(mesh.quaternion);
    piece.scale.copy(mesh.scale);
    parts.push(piece);
  }
  return parts.length > 1 ? parts : [mesh];
}
