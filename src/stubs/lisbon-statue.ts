import { floodlitMaterial } from "../world/landmarks/lisbon/kit";
import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Vec2 } from "../contracts";

/**
 * OSM way/663318739 maps the equestrian monument to D. José I (Machado de
 * Castro, 1775) as a `building=yes` footprint. Its centroid replaces that
 * footprint with an original low-poly monument; the rider faces the Tagus (+Z).
 * The forms are generic: a collected horse with a raised foreleg over serpents,
 * an armoured rider with a cloak and plumed hat, allegorical groups (a figure
 * with a horse, a figure with an elephant) at the pedestal ends and an oval
 * relief medallion on the river face. Nothing is traced from photographs.
 */
export const DOM_JOSE_STATUE = {
  osmId: "way/663318739",
  centre: { x: 2.62, z: 10.39 } satisfies Vec2,
  /** Overall height above the square, from the platform to the plume. */
  heightM: 14,
} as const;

type Part = [
  geometry: BufferGeometry,
  position: [number, number, number],
  rotation?: [number, number, number],
  scale?: [number, number, number],
];

function place([geometry, position, rotation = [0, 0, 0], scale = [1, 1, 1]]: Part) {
  const matrix = new Matrix4().compose(
    new Vector3(...position),
    new Quaternion().setFromEuler(new Euler(...rotation)),
    new Vector3(...scale),
  );
  const placed = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  placed.applyMatrix4(matrix);
  for (const name of Object.keys(placed.attributes)) {
    if (name !== "position" && name !== "normal") placed.deleteAttribute(name);
  }
  geometry.dispose();
  return placed;
}

/**
 * Merges the parts and bakes a little ambient shading into vertex colours: faces
 * turned down or into the body go darker, so the forms read from across the square.
 */
function merge(parts: Part[], light: string, dark: string) {
  const geometries = parts.map(place);
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) throw new Error("Statue parts could not be merged");
  const normals = merged.getAttribute("normal");
  const colours = new Float32Array(normals.count * 3);
  const top = new Color(light);
  const low = new Color(dark);
  const mixed = new Color();
  for (let i = 0; i < normals.count; i++) {
    const up = normals.getY(i) * 0.5 + 0.5;
    mixed.copy(low).lerp(top, Math.min(1, 0.25 + up * 0.85));
    mixed.toArray(colours, i * 3);
  }
  merged.setAttribute("color", new Float32BufferAttribute(colours, 3));
  merged.computeBoundingSphere();
  return merged;
}

/** One spine point: position and the two radii of the elliptical section. */
type Knot = readonly [x: number, y: number, z: number, side: number, up: number];

/**
 * A smooth tube along a Catmull-Rom spine with elliptical sections. `side` is
 * measured along `reference` (projected off the tangent), `up` across it, so a
 * horse's barrel is wide in X and deep in Y whichever way the spine bends.
 */
function tube(knots: readonly Knot[], sides = 12, steps = 0, reference = new Vector3(1, 0, 0)) {
  const curve = new CatmullRomCurve3(
    knots.map(([x, y, z]) => new Vector3(x, y, z)),
    false,
    "centripetal",
  );
  const count = Math.max(steps, knots.length * 4);
  const positions: number[] = [];
  const indices: number[] = [];
  const tangent = new Vector3();
  const side = new Vector3();
  const up = new Vector3();
  const point = new Vector3();
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    curve.getPointAt(t, point);
    curve.getTangentAt(t, tangent);
    side.copy(reference).addScaledVector(tangent, -reference.dot(tangent));
    if (side.lengthSq() < 1e-6) side.set(0, 0, 1).addScaledVector(tangent, -tangent.z);
    side.normalize();
    up.crossVectors(tangent, side).normalize();
    // Radii follow the knots linearly in arc parameter.
    const f = t * (knots.length - 1);
    const k = Math.min(knots.length - 2, Math.floor(f));
    const u = f - k;
    const a = knots[k]!;
    const b = knots[k + 1]!;
    const rs = a[3] + (b[3] - a[3]) * u;
    const ru = a[4] + (b[4] - a[4]) * u;
    for (let s = 0; s < sides; s++) {
      const angle = (s / sides) * Math.PI * 2;
      const c = Math.cos(angle) * rs;
      const d = Math.sin(angle) * ru;
      positions.push(
        point.x + side.x * c + up.x * d,
        point.y + side.y * c + up.y * d,
        point.z + side.z * c + up.z * d,
      );
    }
  }
  for (let ring = 0; ring < count; ring++) {
    for (let s = 0; s < sides; s++) {
      const a = ring * sides + s;
      const b = ring * sides + ((s + 1) % sides);
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  // End caps.
  const start = positions.length / 3;
  const first = curve.getPointAt(0);
  const last = curve.getPointAt(1);
  positions.push(first.x, first.y, first.z, last.x, last.y, last.z);
  const end = count * sides;
  for (let s = 0; s < sides; s++) {
    indices.push(start, (s + 1) % sides, s);
    indices.push(start + 1, end + s, end + ((s + 1) % sides));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Square frustum (a cornice or plinth course), w × d at the bottom scaled by `taper` on top. */
function course(width: number, depth: number, height: number, taper: number) {
  const geometry = new CylinderGeometry(Math.SQRT1_2 * taper, Math.SQRT1_2, height, 4, 1);
  geometry.rotateY(Math.PI / 4);
  geometry.scale(width, 1, depth);
  return geometry;
}

const at = (geometry: BufferGeometry, x = 0, y = 0, z = 0): Part => [geometry, [x, y, z]];

/** Limestone pedestal, stepped oval platform and the medallion frame. */
function stoneParts(): Part[] {
  const parts: Part[] = [];
  // Three oval steps, 15 m by 12.5 m at the base.
  [7.5, 6.9, 6.3].forEach((radius, step) => {
    parts.push([
      new CylinderGeometry(radius, radius + 0.04, 0.36, 48),
      [0, 0.18 + step * 0.36, 0],
      undefined,
      [1, 1, 0.83],
    ]);
  });
  const top = 1.08;
  // Plinth with a bold moulded base course.
  parts.push(at(course(8.2, 5.8, 0.7, 0.97), 0, top + 0.35, 0));
  parts.push(at(course(7.9, 5.5, 0.4, 0.93), 0, top + 0.9, 0));
  parts.push(at(course(7.4, 5.1, 0.25, 1), 0, top + 1.22, 0));
  // Shaft, slightly tapered, with a base moulding and a cornice that oversails.
  parts.push(at(course(3.9, 4.9, 0.32, 0.94), 0, top + 1.5, 0));
  parts.push(at(course(3.4, 4.4, 4.4, 0.95), 0, top + 3.86, 0));
  parts.push(at(course(3.4, 4.45, 0.3, 1.1), 0, top + 6.2, 0));
  parts.push(at(course(3.95, 5.05, 0.28, 1.04), 0, top + 6.49, 0));
  parts.push(at(course(4.0, 5.1, 0.12, 0.96), 0, top + 6.69, 0));
  // Raised panels on the four faces of the shaft.
  for (const z of [-2.22, 2.22]) parts.push(at(new BoxGeometry(2.5, 3.2, 0.08), 0, top + 3.9, z));
  for (const x of [-1.72, 1.72]) parts.push(at(new BoxGeometry(0.08, 3.2, 3.3), x, top + 3.9, 0));
  // Oval frame round the river-face relief, and a blank plaque below it.
  parts.push([new TorusGeometry(0.9, 0.11, 8, 32), [0, 4.95, 2.29], undefined, [1, 1.22, 1]]);
  parts.push(at(new BoxGeometry(2.0, 0.5, 0.1), 0, 3.0, 2.27));
  // Pedestals for the allegorical groups at the east and west ends.
  for (const side of [-1, 1]) {
    parts.push(at(course(1.9, 3.8, 1.0, 0.94), side * 3.6, top + 1.75, 0));
    // Rough rock the figures stand on.
    parts.push([
      new SphereGeometry(1, 9, 6),
      [side * 3.65, top + 2.35, 0],
      [0, side * 0.4, 0],
      [0.95, 0.38, 1.75],
    ]);
  }
  return parts;
}

/** Limbs, tails and serpents: helpers that offset a list of knots. */
function shift(knots: readonly Knot[], dx = 0, dy = 0, dz = 0): Knot[] {
  return knots.map(([x, y, z, s, u]) => [x + dx, y + dy, z + dz, s, u]);
}

/** A collected horse, life size, hooves at y = 0, facing +Z. Near (−X) foreleg raised. */
function horse(scale = 1, raise = true): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
  const s = (knots: readonly Knot[]) =>
    knots.map(([x, y, z, a, b]) => [x * scale, y * scale, z * scale, a * scale, b * scale] as Knot);
  // Barrel from rump to chest.
  parts.push(
    tube(
      s([
        [0, 1.36, -1.02, 0.17, 0.18],
        [0, 1.36, -0.82, 0.35, 0.37],
        [0, 1.3, -0.35, 0.39, 0.42],
        [0, 1.29, 0.25, 0.38, 0.43],
        [0, 1.33, 0.72, 0.32, 0.4],
        [0, 1.3, 0.95, 0.16, 0.22],
      ]),
      14,
    ),
  );
  // Proud, arched neck and the head carried near vertical.
  parts.push(
    tube(
      s([
        [0, 1.42, 0.66, 0.27, 0.34],
        [0, 1.72, 0.95, 0.21, 0.28],
        [0, 2.0, 1.07, 0.14, 0.18],
        [0, 2.14, 1.12, 0.12, 0.13],
      ]),
      12,
    ),
  );
  parts.push(
    tube(
      s([
        [0, 2.16, 1.08, 0.1, 0.11],
        [0, 2.08, 1.22, 0.11, 0.12],
        [0, 1.84, 1.33, 0.09, 0.1],
        [0, 1.66, 1.38, 0.07, 0.075],
      ]),
      10,
    ),
  );
  // Crest of the mane and the ears.
  parts.push(
    tube(
      s([
        [0, 1.62, 0.7, 0.04, 0.06],
        [0, 1.95, 0.96, 0.05, 0.07],
        [0, 2.22, 1.06, 0.03, 0.05],
      ]),
      6,
    ),
  );
  for (const x of [-0.06, 0.06])
    parts.push(
      tube(
        s([
          [x, 2.2, 1.1, 0.025, 0.035],
          [x * 1.3, 2.34, 1.08, 0.008, 0.012],
        ]),
        6,
      ),
    );
  // Tail falling in a full sweep.
  parts.push(
    tube(
      s([
        [0, 1.38, -1.02, 0.07, 0.07],
        [0, 1.25, -1.2, 0.11, 0.09],
        [0.04, 0.9, -1.28, 0.12, 0.08],
        [0.02, 0.5, -1.22, 0.06, 0.05],
      ]),
      8,
    ),
  );
  // Legs: shoulder or hip → knee or hock → fetlock → hoof.
  const fore: Knot[] = [
    [0, 1.12, 0.72, 0.13, 0.15],
    [0, 0.82, 0.76, 0.09, 0.1],
    [0, 0.5, 0.74, 0.055, 0.065],
    [0, 0.16, 0.74, 0.05, 0.055],
    [0, 0.03, 0.78, 0.065, 0.06],
  ];
  const raised: Knot[] = [
    [0, 1.12, 0.72, 0.13, 0.15],
    [0, 0.88, 0.98, 0.09, 0.1],
    [0, 0.74, 1.12, 0.065, 0.07],
    [0, 0.5, 1.03, 0.05, 0.055],
    [0, 0.4, 1.1, 0.065, 0.06],
  ];
  const hind: Knot[] = [
    [0, 1.24, -0.76, 0.17, 0.2],
    [0, 0.86, -0.62, 0.12, 0.13],
    [0, 0.55, -0.88, 0.07, 0.075],
    [0, 0.17, -0.82, 0.05, 0.055],
    [0, 0.03, -0.78, 0.065, 0.06],
  ];
  parts.push(tube(s(shift(raise ? raised : fore, -0.18)), 8));
  parts.push(tube(s(shift(fore, 0.18)), 8));
  parts.push(tube(s(shift(hind, -0.18, 0, -0.06)), 8));
  parts.push(tube(s(shift(hind, 0.18, 0, 0.06)), 8));
  return parts;
}

/** The bronze: horse and rider on a plinth over serpents, the medallion and the side groups. */
function bronzeParts(): Part[] {
  const base = 7.6;
  const parts: Part[] = [];
  const scale = 1.75;
  const put = (geometry: BufferGeometry, x = 0, y = 0, z = 0) => parts.push(at(geometry, x, y, z));
  // Medallion relief: a domed oval with a profile in low relief.
  parts.push([new SphereGeometry(1, 24, 12), [0, 4.95, 2.24], undefined, [0.8, 1.0, 0.12]]);
  put(
    tube([
      [0.15, 4.4, 2.36, 0.16, 0.06],
      [0.05, 4.95, 2.38, 0.25, 0.07],
      [0.12, 5.4, 2.36, 0.18, 0.06],
    ]),
  );
  // Bronze ground plate with the serpents writhing under the hooves.
  parts.push([new CylinderGeometry(1, 1, 0.3, 20), [0, base + 0.15, 0], undefined, [1.55, 1, 2.3]]);
  for (const [x, z, flip] of [
    [-0.8, 1.2, 1],
    [0.7, 0.4, -1],
    [-0.2, -1.4, 1],
  ] as const) {
    const knots: Knot[] = [];
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      knots.push([
        x + Math.sin(t * Math.PI * 2.2) * 0.35 * flip,
        base + 0.36 + Math.sin(t * Math.PI) * 0.18,
        z + (t - 0.5) * 2.2,
        0.09 - t * 0.05,
        0.08 - t * 0.045,
      ]);
    }
    put(tube(knots, 8));
  }
  // Horse, scaled up to the monument.
  for (const geometry of horse(scale)) put(geometry, 0, base + 0.3, 0);
  const y0 = base + 0.3;
  const k = (x: number, y: number, z: number, a: number, b: number): Knot => [
    x * scale,
    y0 + y * scale,
    z * scale,
    a * scale,
    b * scale,
  ];
  // Saddle cloth: a band draped round the barrel under the rider.
  put(
    tube(
      [k(0, 1.31, -0.28, 0.41, 0.46), k(0, 1.3, 0.05, 0.42, 0.47), k(0, 1.3, 0.36, 0.41, 0.46)],
      14,
    ),
  );
  // Rider: torso in armour, the head and a plumed tricorne.
  put(
    tube(
      [
        k(0, 1.72, -0.04, 0.17, 0.13),
        k(0, 2.02, 0.0, 0.19, 0.13),
        k(0, 2.36, 0.02, 0.21, 0.13),
        k(0, 2.46, 0.02, 0.1, 0.07),
      ],
      12,
    ),
  );
  put(tube([k(0, 2.44, 0.03, 0.05, 0.05), k(0, 2.55, 0.04, 0.05, 0.05)], 8));
  parts.push([new SphereGeometry(0.115 * scale, 14, 10), [0, y0 + 2.64 * scale, 0.05 * scale]]);
  parts.push([
    new CylinderGeometry(0.25 * scale, 0.25 * scale, 0.03 * scale, 3),
    [0, y0 + 2.74 * scale, 0.04 * scale],
    [0, Math.PI, 0],
  ]);
  parts.push([
    new CylinderGeometry(0.1 * scale, 0.12 * scale, 0.1 * scale, 12),
    [0, y0 + 2.8 * scale, 0.04 * scale],
  ]);
  put(
    tube(
      [
        k(0.02, 2.82, 0.0, 0.05, 0.04),
        k(0.04, 2.95, -0.1, 0.06, 0.05),
        k(0.03, 2.9, -0.28, 0.04, 0.03),
      ],
      8,
    ),
  );
  // Cloak from the shoulders over the horse's quarters.
  put(
    tube(
      [
        k(0, 2.36, -0.1, 0.24, 0.05),
        k(0, 2.05, -0.22, 0.3, 0.06),
        k(0, 1.78, -0.38, 0.34, 0.07),
        k(0, 1.6, -0.62, 0.3, 0.05),
      ],
      10,
    ),
  );
  // Legs in long boots, toes in the stirrups.
  for (const side of [-1, 1])
    put(
      tube(
        [
          k(side * 0.13, 1.76, 0.0, 0.085, 0.08),
          k(side * 0.46, 1.52, 0.3, 0.07, 0.07),
          k(side * 0.46, 1.08, 0.22, 0.055, 0.055),
          k(side * 0.46, 1.02, 0.4, 0.04, 0.05),
        ],
        8,
      ),
    );
  // Right arm holds the sceptre forward; the left gathers the reins.
  put(
    tube(
      [
        k(0.22, 2.34, 0.0, 0.07, 0.07),
        k(0.3, 2.06, 0.12, 0.06, 0.06),
        k(0.3, 2.02, 0.44, 0.045, 0.045),
      ],
      8,
    ),
  );
  put(tube([k(0.3, 1.9, 0.38, 0.018, 0.018), k(0.32, 2.5, 0.68, 0.018, 0.018)], 6));
  parts.push([
    new SphereGeometry(0.05 * scale, 8, 6),
    [0.32 * scale, y0 + 2.52 * scale, 0.69 * scale],
  ]);
  put(
    tube(
      [
        k(-0.22, 2.34, 0.0, 0.07, 0.07),
        k(-0.3, 2.04, 0.08, 0.06, 0.06),
        k(-0.12, 1.96, 0.36, 0.045, 0.045),
      ],
      8,
    ),
  );
  put(
    tube(
      [
        k(-0.12, 1.96, 0.38, 0.012, 0.012),
        k(-0.05, 1.95, 0.9, 0.012, 0.012),
        k(0, 1.72, 1.32, 0.012, 0.012),
      ],
      5,
    ),
  );
  // Allegorical groups: west, a striding figure leading a horse; east, an elephant.
  const top = 1.08;
  for (const side of [-1, 1]) {
    const x = side * 3.65;
    const ground = top + 2.62;
    // Standing figure with a flowing robe and a raised arm.
    put(
      tube(
        [
          [x - side * 0.15, ground, 0.55, 0.38, 0.3],
          [x - side * 0.15, ground + 0.7, 0.55, 0.26, 0.2],
          [x - side * 0.15, ground + 1.45, 0.55, 0.24, 0.17],
          [x - side * 0.15, ground + 1.75, 0.55, 0.1, 0.08],
        ],
        10,
      ),
    );
    parts.push([new SphereGeometry(0.16, 10, 8), [x - side * 0.15, ground + 1.92, 0.55]]);
    put(
      tube(
        [
          [x - side * 0.3, ground + 1.6, 0.55, 0.06, 0.06],
          [x - side * 0.45, ground + 2.05, 0.75, 0.05, 0.05],
          [x - side * 0.5, ground + 2.35, 0.9, 0.04, 0.04],
        ],
        6,
      ),
    );
    if (side < 0) {
      for (const geometry of horse(0.62, false)) {
        geometry.rotateY(Math.PI / 2);
        put(geometry, x + 0.15, ground - 0.02, -0.55);
      }
    } else {
      // Elephant: a heavy body, columnar legs, a domed head and a curling trunk.
      const ex = x + 0.1;
      const ez = -0.6;
      put(
        tube(
          [
            [ex, ground + 0.95, ez - 0.75, 0.42, 0.45],
            [ex, ground + 1.0, ez, 0.52, 0.55],
            [ex, ground + 0.98, ez + 0.6, 0.45, 0.5],
          ],
          12,
          0,
          new Vector3(1, 0, 0),
        ),
      );
      parts.push([new SphereGeometry(0.36, 12, 10), [ex, ground + 1.25, ez + 0.95]]);
      for (const ear of [-1, 1])
        parts.push([
          new SphereGeometry(0.3, 8, 6),
          [ex + ear * 0.32, ground + 1.2, ez + 0.85],
          undefined,
          [0.25, 1, 0.9],
        ]);
      put(
        tube(
          [
            [ex, ground + 1.1, ez + 1.25, 0.1, 0.1],
            [ex, ground + 0.7, ez + 1.42, 0.08, 0.08],
            [ex, ground + 0.35, ez + 1.38, 0.05, 0.05],
            [ex, ground + 0.3, ez + 1.2, 0.04, 0.04],
          ],
          8,
        ),
      );
      for (const lx of [-0.28, 0.28])
        for (const lz of [-0.6, 0.45])
          put(
            tube(
              [
                [ex + lx, ground + 0.75, ez + lz, 0.13, 0.13],
                [ex + lx, ground, ez + lz, 0.13, 0.13],
              ],
              8,
            ),
          );
    }
  }
  return parts;
}

export function buildDomJoseStatue(groundY: number) {
  // Floodlit from the paving after dark, like the real square.
  const stone = floodlitMaterial({ roughness: 0.82 });
  const bronze = floodlitMaterial({ roughness: 0.48, metalness: 0.35 }, "#ffe2b8");
  const group = new Group();
  group.name = "landmark:dom-jose-i";
  for (const [geometry, material] of [
    [merge(stoneParts(), "#ece5d4", "#a99f8c"), stone],
    [merge(bronzeParts(), "#6f9682", "#2a3d34"), bronze],
  ] as const) {
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.position.set(DOM_JOSE_STATUE.centre.x, groundY, DOM_JOSE_STATUE.centre.z);
  group.updateMatrixWorld(true);
  return {
    group,
    /** Floodlight level, 0 by day to 1 after dark. */
    setNight(glow: number) {
      stone.emissiveIntensity = glow * 0.32;
      bronze.emissiveIntensity = glow * 0.45;
    },
    dispose() {
      for (const child of group.children) (child as Mesh).geometry.dispose();
      stone.dispose();
      bronze.dispose();
    },
  };
}
