import * as THREE from "three";
import { setStaticBounds } from "../../../assets/static-bounds";
import type { Vec2 } from "../../../contracts";
import { applySkyView } from "../../../rendering/sky-view";

class Triplets {
  private values = new Float32Array(0);
  length = 0;

  push(x: number, y: number, z: number) {
    if (this.length === this.values.length) {
      const expanded = new Float32Array(this.length * 2 || 288);
      expanded.set(this.values);
      this.values = expanded;
    }
    this.values[this.length++] = x;
    this.values[this.length++] = y;
    this.values[this.length++] = z;
  }

  attribute(detail?: Triplets) {
    const values = new Float32Array(this.length + (detail?.length ?? 0));
    values.set(this.values.subarray(0, this.length));
    if (detail) values.set(detail.values.subarray(0, detail.length), this.length);
    return new THREE.BufferAttribute(values, 3);
  }
}

/**
 * A tiny vertex-coloured mesh writer for the Lisbon landmark models.
 *
 * Every landmark on this branch is original procedural geometry: boxes,
 * prisms, extruded OSM footprints and swept profiles, written straight into
 * flat arrays and merged into one `BufferGeometry` per material so a monument
 * costs one or two draw calls. No textures, no external assets.
 */
export class MeshKit {
  private readonly positions = new Triplets();
  private readonly normals = new Triplets();
  private readonly colors = new Triplets();
  private readonly color = new THREE.Color();
  private lastColor?: string | number;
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
    if (color !== this.lastColor) {
      this.color.set(color);
      this.lastColor = typeof color === "object" ? undefined : color;
    }
    this.positions.push(ax, ay, az);
    this.positions.push(bx, by, bz);
    this.positions.push(cx, cy, cz);
    for (let i = 0; i < 3; i++) {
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
   * `holes` are courtyards: their edges become inward walls and the cap is
   * triangulated around them.
   */
  prism(
    ring: readonly Vec2[],
    y0: number,
    y1: number,
    color: THREE.ColorRepresentation,
    cap: THREE.ColorRepresentation | null = color,
    holes: readonly (readonly Vec2[])[] = [],
  ) {
    const points = openRing(ring);
    if (points.length < 3) return;
    const courts = holes.map(openRing).filter((hole) => hole.length >= 3);
    const wall = (source: readonly Vec2[], inward: boolean) => {
      const ccw = signedArea(source) < 0; // game Z points south, so flip the usual test
      for (let i = 0; i < source.length; i++) {
        const p = source[i]!;
        const q = source[(i + 1) % source.length]!;
        const [a, b] = ccw !== inward ? [p, q] : [q, p];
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
    for (const court of courts) wall(court, true);
    if (cap !== null) {
      const flat = (source: readonly Vec2[]) => source.map((p) => new THREE.Vector2(p.x, p.z));
      const triangles = THREE.ShapeUtils.triangulateShape(flat(points), courts.map(flat));
      const all = [...points, ...courts.flat()];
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

  /** Place finished vertex-coloured art at a point, turned about +Y. */
  append(source: THREE.BufferGeometry, x: number, y: number, z: number, yaw: number) {
    const position = source.getAttribute("position");
    const normal = source.getAttribute("normal");
    const color = source.getAttribute("color");
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const count = source.index?.count ?? position.count;
    for (let corner = 0; corner < count; corner++) {
      const i = source.index?.getX(corner) ?? corner;
      const px = position.getX(i);
      const pz = position.getZ(i);
      const nx = normal.getX(i);
      const nz = normal.getZ(i);
      this.positions.push(x + px * cos + pz * sin, y + position.getY(i), z - px * sin + pz * cos);
      this.normals.push(nx * cos + nz * sin, normal.getY(i), nz * cos - nx * sin);
      this.colors.push(color.getX(i), color.getY(i), color.getZ(i));
    }
  }

  build(detail?: MeshKit): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.positions.attribute(detail?.positions));
    geometry.setAttribute("normal", this.normals.attribute(detail?.normals));
    geometry.setAttribute("color", this.colors.attribute(detail?.colors));
    setStaticBounds(geometry);
    return geometry;
  }
}

/** A ring without its repeated closing point. */
export function openRing(ring: readonly Vec2[]) {
  return ring.length > 1 && samePoint(ring[0]!, ring.at(-1)!) ? ring.slice(0, -1) : ring;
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
/**
 * A vertex-coloured stone or bronze material that can be floodlit at night.
 * Its emissive term is tinted by each vertex's own colour, so pale limestone
 * glows warm, dark bronze stays dark and weathered bases stay darker than the
 * tops, instead of the whole monument lifting to one flat glowing tone.
 */
export function floodlitMaterial(
  parameters: THREE.MeshStandardMaterialParameters,
  light: THREE.ColorRepresentation = "#ffd2a0",
  finish: "stone" | "paint" = "stone",
) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    ...parameters,
    emissive: light,
    emissiveIntensity: 0,
  });
  return floodShaded(material, true, finish);
}

/**
 * Shade a material's emissive term like ground floodlights: vertical faces
 * catch most of it, roofs and ledges little, and faces turned towards the
 * lights' main bearing (south-west, the river side) a little more than the
 * rest, so the masses keep their form at night. With `byVertex` the emissive is
 * also tinted by the vertex colour.
 */
export function floodShaded(
  material: THREE.MeshStandardMaterial,
  byVertex: boolean,
  finish: "stone" | "paint" = "stone",
) {
  const tint =
    finish === "paint" ? "mix(vColor.rgb, sqrt(max(vColor.rgb, vec3(0.0))), 0.65)" : "vColor.rgb";
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFloodNormal;")
      .replace(
        "#include <defaultnormal_vertex>",
        "#include <defaultnormal_vertex>\nvFloodNormal = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFloodNormal;")
      .replace(
        "vec3 totalEmissiveRadiance = emissive;",
        `vec3 floodN = normalize(vFloodNormal);
        float floodSide = 1.0 - abs(floodN.y) * 0.7;
        float floodBearing = 0.72 + 0.28 * dot(normalize(floodN.xz + vec2(1e-4)), vec2(-0.6, 0.8));
        vec3 totalEmissiveRadiance = emissive * floodSide * floodBearing${byVertex ? " * " + tint : ""};`,
      );
  };
  material.customProgramCacheKey = () => `lisboa-flood-v3-${byVertex ? finish : "plain"}`;
  return material;
}

/** Floodlight strength (0 by day, 1 after dark) from the environment's daylight. */
export function floodlightLevel(daylight: number) {
  return Math.min(1, Math.max(0, (0.5 - daylight) / 0.3));
}

export function createKitMaterials() {
  const shop = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.35,
    metalness: 0.1,
    emissive: "#ffcf8f",
    emissiveIntensity: 0,
  });
  const matte = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  return {
    // Double-sided so authored quads never vanish because of winding.
    matte,
    // Covered galleries: the same stone and glazing with a baked sky-view
    // attribute scaling their indirect light (see rendering/sky-view.ts).
    recessStone: applySkyView(matte.clone()),
    recessShop: applySkyView(shop.clone()),
    metal: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.35,
      side: THREE.DoubleSide,
    }),
    // Painted cast iron. The emissive term is a small sky-bounce fill: open
    // lattice has no wall to catch reflected light, so against a low sun it
    // otherwise crushes to a black cut-out and loses its tracery.
    iron: floodShaded(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.2,
        emissive: "#2c3236",
        emissiveIntensity: 1,
        side: THREE.DoubleSide,
      }),
      false,
    ),
    floodlit: floodlitMaterial({ roughness: 0.88, side: THREE.DoubleSide }),
    // The 25 de Abril's towers: the same shader with a paler, weaker light.
    paintwork: floodlitMaterial({ roughness: 0.72, side: THREE.DoubleSide }, "#ffe0c4", "paint"),
    // Lit shop windows: warm, but well under the lanterns so they do not bloom.
    shop,
    glow: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      emissive: "#ffd9a0",
      emissiveIntensity: 0,
    }),
  };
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
