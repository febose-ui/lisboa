import * as THREE from "three";
import type { SculptedPaint } from "./body";

type Point = [number, number, number];
type Surface = (u: number, v: number) => Point;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = THREE.MathUtils.smoothstep;

/** Sample a continuous sheet before batching. Shared grid vertices yield
 * smooth normals inside a panel and a hard crease where two sheets join. */
export function sheet(rows: number, columns: number, point: Surface, reverse = false) {
  const positions = [],
    indices = [],
    uv = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= columns; j++) {
      const u = i / rows,
        v = j / columns;
      positions.push(...point(u, v));
      uv.push(u, v);
      if (i === rows || j === columns) continue;
      const a = i * (columns + 1) + j,
        b = a + columns + 1;
      if (reverse) indices.push(a, a + 1, b, b, a + 1, b + 1);
      else indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export const compactAxles = [-1.2, 1.22];
const nose = -1.86,
  tail = 1.86,
  foot = -0.84,
  hatch = 1.56;
const crown = (z: number) =>
  0.904 +
  0.089 * smooth(z, -0.35, 1.64) -
  0.165 * (1 - smooth(z, nose, -0.73)) -
  0.068 * smooth(z, 1.59, tail);
const envelope = (z: number) => 0.839 - 0.16 * smooth(Math.abs(z), 1.48, 1.91);
export function wheelOpening(z: number) {
  const d = Math.min(...compactAxles.map((axle) => Math.abs(z - axle)));
  return d <= 0.3910001 ? 0.32 + Math.sqrt(Math.max(0, 0.391 ** 2 - d * d)) : 0.157;
}
export function flank(y: number, z: number) {
  const h = THREE.MathUtils.clamp((y - 0.157) / (crown(z) - 0.157), 0, 1);
  const arch = Math.max(...compactAxles.map((axle) => 1 - smooth(Math.abs(z - axle), 0.19, 0.57)));
  return (
    envelope(z) -
    0.061 * (1 - h) ** 4 -
    0.07 * h ** 7 +
    0.018 * Math.sin(Math.PI * h) +
    0.021 * arch -
    0.016 * Math.exp(-((h - 0.69) ** 2) / 0.002)
  );
}
function rail(z: number, t: number): Point {
  const y = crown(z);
  return [flank(y, z) * t, y + 0.051 * (1 - t * t), z];
}
function canopy(z: number, t: number): Point {
  const length = (z + 0.126) / 1.194;
  const y = 1.405 + 0.068 * Math.sin(length * Math.PI);
  return [(0.607 + 0.018 * Math.sin(Math.PI * length)) * t, y + 0.046 * (1 - t * t), z];
}
function sideWindow(u: number, v: number, side: number): Point {
  const [x0, y0, z0] = rail(mix(foot, hatch, v), side);
  const [x1, y1, z1] = canopy(mix(-0.126, 1.068, v), side);
  return [mix(x0, x1, u) + side * 0.026 * Math.sin(Math.PI * u), mix(y0, y1, u), mix(z0, z1, u)];
}
function screen(end: number, u: number, t: number): Point {
  const [x0, y0, z0] = rail(end < 0 ? foot : hatch, t);
  const [x1, y1, z1] = canopy(end < 0 ? -0.126 : 1.068, t);
  return [
    mix(x0, x1, u) + t * 0.026 * Math.sin(Math.PI * u),
    mix(y0, y1, u),
    mix(z0, z1, u) + end * 0.041 * Math.sin(Math.PI * u) * (1 - t * t),
  ];
}

export function compactTools(group: THREE.Group) {
  const add = (mat: THREE.Material, geometry: THREE.BufferGeometry, at: Point = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(...at);
    group.add(mesh);
    return mesh;
  };
  const block = (mat: THREE.Material, at: Point, dims: Point) =>
    add(mat, new THREE.BoxGeometry(...dims), at);
  const oval = (mat: THREE.Material, at: Point, radii: Point) => {
    const mesh = add(mat, new THREE.SphereGeometry(1, 16, 8), at);
    mesh.scale.set(...radii);
    return mesh;
  };
  const bead = (mat: THREE.Material, radius: number, path: (u: number) => Point, count = 12) => {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: count + 1 }, (_, i) => new THREE.Vector3(...path(i / count))),
    );
    add(mat, new THREE.TubeGeometry(curve, count, radius, 5, false));
  };
  return { add, block, oval, bead };
}

export function skinCompact(group: THREE.Group, p: SculptedPaint) {
  const { add, block, oval, bead } = compactTools(group);
  for (const side of [-1, 1]) {
    bead(p.trim, 0.005, (u) => rail(mix(-1.797, -0.851, u), side * (0.791 + 0.038 * u)), 22);
    const cuts = [nose, -1.591, -0.809, 0.829, 1.611, tail];
    for (let i = 0; i < 5; i++) {
      const start = cuts[i]!,
        end = cuts[i + 1]!;
      const arch = i === 1 || i === 3;
      add(
        p.body,
        sheet(
          12,
          arch ? 30 : 16,
          (u, v) => {
            const z = mix(start, end, arch ? 0.5 - 0.5 * Math.cos(Math.PI * v) : v);
            const y = mix(arch ? wheelOpening(z) : 0.157, crown(z), u);
            return [side * flank(y, z), y, z];
          },
          side < 0,
        ),
      );
    }
    for (const axle of compactAxles) {
      const edge = (t: number): Point => {
        const a = Math.PI * t;
        const z = axle - 0.391 * Math.cos(a),
          y = 0.32 + 0.391 * Math.sin(a);
        return [side * flank(y, z), y, z];
      };
      add(
        p.trim,
        sheet(
          30,
          2,
          (u, v) => {
            const [x, y, z] = edge(u);
            return [mix(x, side * 0.48, v), y, z];
          },
          side < 0,
        ),
      );
      // Close the inboard face. The outboard side stays open for steering.
      add(
        p.trim,
        sheet(
          2,
          30,
          (u, v) => {
            const [, y, z] = edge(v);
            return [side * 0.48, mix(0.157, y, u), z];
          },
          side < 0,
        ),
      );
      bead(p.body, 0.018, edge, 30);
      for (const sign of [-1, 1]) {
        const z = axle + 0.391 * sign;
        add(
          p.trim,
          sheet(
            2,
            2,
            (u, v) => {
              const y = 0.157 + 0.163 * u;
              return [mix(side * flank(y, z), side * 0.48, v), y, z];
            },
            sign * side < 0,
          ),
        );
      }
    }
    for (const z of [-0.745, 0.244, 0.768]) {
      bead(p.trim, 0.005, (u) => {
        const y = mix(0.205, crown(z), u);
        const offset = z + 0.035 * Math.sin(u * Math.PI);
        return [side * (flank(y, offset) + 0.002), y, offset];
      });
    }
    for (const z of [0.096, 0.646]) {
      oval(p.trim, [side * flank(0.818, z), 0.818, z], [0.021, 0.034, 0.108]);
      oval(p.chrome, [side * (flank(0.818, z) + 0.017), 0.82, z], [0.015, 0.013, 0.087]);
    }
    bead(p.trim, 0.027, (u) => [side * 0.805, 0.195, mix(-0.79, 0.81, u)]);
    add(
      p.glass,
      sheet(8, 20, (u, v) => sideWindow(u, v, side), side < 0),
    );
    for (const [a, b] of [
      [0, 0.032],
      [0.464, 0.53],
      [0.85, 1],
    ] as const) {
      add(
        a === 0.464 ? p.trim : p.body,
        sheet(
          8,
          5,
          (u, v) => {
            const [x, y, z] = sideWindow(u, mix(a, b, v), side);
            return [x + side * 0.009, y, z];
          },
          side < 0,
        ),
      );
    }
    for (const u of [0, 1]) bead(p.trim, 0.017, (v) => sideWindow(u, v, side), 18);
    bead(
      p.trim,
      0.025,
      (u) => [side * (0.705 + 0.181 * u), 0.987 + 0.053 * u, -0.621 + 0.069 * u],
      4,
    );
    oval(p.body, [side * 0.927, 1.056, -0.553], [0.119, 0.064, 0.071]);
    oval(p.chrome, [side * 0.927, 1.056, -0.509], [0.102, 0.047, 0.03]);
  }
  for (const end of [-1, 1]) {
    const z = end < 0 ? nose : tail;
    add(
      p.body,
      sheet(14, 22, (u, v) => rail(end < 0 ? mix(nose, foot, u) : mix(hatch, tail, u), 2 * v - 1)),
    );
    add(
      p.body,
      sheet(
        12,
        24,
        (u, v) => {
          const t = 2 * v - 1,
            y = mix(0.157, crown(z), u);
          return [t * flank(y, z), y + u * 0.051 * (1 - t * t), z];
        },
        end > 0,
      ),
    );
    add(
      p.glass,
      sheet(12, 24, (u, v) => screen(end, u, v * 2 - 1), end > 0),
    );
    for (const t of [-1, 1]) bead(p.body, end < 0 ? 0.036 : 0.045, (u) => screen(end, u, t));
    for (const u of [0, 1]) bead(p.trim, 0.018, (v) => screen(end, u, 2 * v - 1), 18);
  }
  add(
    p.trim,
    sheet(6, 22, (u, v) => {
      const t = 2 * v - 1;
      const [x, y, z] = rail(foot, t);
      return [x, mix(y - 0.004, 0.865, u), mix(z, -0.47, u)];
    }),
  );
  add(
    p.roof,
    sheet(18, 22, (u, v) => canopy(mix(-0.126, 1.068, u), v * 2 - 1)),
  );
  for (let i = 1; i <= 6; i++)
    bead(p.trim, 0.002, (v) => {
      const [x, y, z] = screen(1, i / 7, 1.72 * v - 0.86);
      return [x, y, z + 0.004];
    });
  bead(p.trim, 0.012, (v) => {
    const [x, y, z] = screen(1, 0.12 + 0.31 * v, 0.15 - 0.68 * v);
    return [x, y, z + 0.027];
  });
  for (const z of [-1.77, 1.77]) block(p.trim, [0, 0.331, z], [1.274, 0.307, 0.146]);
  block(p.trim, [0, 0.191, 0], [1.22, 0.06, 3.54]);
}
