import { MeshKit } from "../../world/landmarks/lisbon/kit";

export const TRAM_HALF_LENGTH = 4.3;
export const TRAM_HALF_WIDTH = 1.12;
const enamel = "#e7a41c",
  cream = "#f1e4c4",
  timber = "#784225",
  brass = "#bc8a45",
  iron = "#2b3030",
  red = "#8a3023";
const L = TRAM_HALF_LENGTH,
  W = TRAM_HALF_WIDTH;

// A turned part with its axle normal to the cab face or to the rails.
function drum(
  kit: MeshKit,
  axis: "x" | "z",
  x: number,
  y: number,
  z: number,
  r: number,
  depth: number,
  colour: string,
) {
  const point = (angle: number, d: number) => {
    const u = r * Math.cos(angle),
      v = r * Math.sin(angle);
    return axis === "z" ? { x: x + u, y: y + v, z: z + d } : { x: x + d, y: y + v, z: z - u };
  };
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8,
      b = ((i + 1) * Math.PI) / 8;
    const p = point(a, depth),
      q = point(b, depth),
      s = point(a, -depth),
      t = point(b, -depth);
    kit.quad(s, t, q, p, colour);
    const dx = axis === "x" ? depth : 0,
      dz = axis === "z" ? depth : 0;
    kit.tri(x + dx, y, z + dz, p.x, p.y, p.z, q.x, q.y, q.z, colour);
    kit.tri(x - dx, y, z - dz, t.x, t.y, t.z, s.x, s.y, s.z, colour);
  }
}

// Enamel roller board with cut brass strokes. Read left to right at both ends.
function board(kit: MeshKit, end: number) {
  kit.box(0, 2.822, end * (L - 0.037), 0.457, 0.162, 0.062, 0, brass);
  kit.box(0, 2.822, end * (L + 0.03), 0.44, 0.147, 0.009, 0, "#172425");
  const glyphs = ["abged", "abcdefg", "afged"];
  for (const [i, glyph] of glyphs.entries()) {
    const x = (i - 1) * 0.201;
    for (const [j, key] of [..."agd"].entries())
      if (glyph.includes(key))
        kit.box(end * x, 2.822 + (1 - j) * 0.104, end * (L + 0.044), 0.069, 0.012, 0.006, 0, cream);
    for (const [j, key] of [..."fbec"].entries())
      if (glyph.includes(key))
        kit.box(
          end * (x + (j % 2 ? 1 : -1) * 0.059),
          2.822 + (j < 2 ? 1 : -1) * 0.052,
          end * (L + 0.044),
          0.011,
          0.052,
          0.006,
          0,
          cream,
        );
  }
}

function chassis(kit: MeshKit) {
  kit.box(0, 0.54, 0, 0.81, 0.11, L - 0.4, 0, iron);
  for (const z of [-1.6, 1.6]) {
    drum(kit, "x", 0, 0.345, z, 0.094, 0.72, iron);
    for (const side of [-1, 1]) {
      drum(kit, "x", side * 0.49, 0.345, z, 0.345, 0.068, "#222323");
      drum(kit, "x", side * 0.567, 0.345, z, 0.254, 0.017, "#515450");
      drum(kit, "x", side * 0.61, 0.345, z, 0.093, 0.042, iron);
      kit.box(side * 0.741, 0.325, z, 0.1, 0.117, 0.13, 0, "#474541");
      for (let j = 0; j < 3; j++)
        kit.box(side * 0.727, 0.45 + j * 0.041, z, 0.06, 0.015, 0.32 + j * 0.098, 0, "#575449");
    }
  }
  for (const side of [-1, 1]) {
    kit.box(side * 0.729, 0.335, 0, 0.063, 0.071, 2.32, 0, iron);
    kit.box(side * 0.78, 0.465, 0, 0.08, 0.105, 0.64, 0, "#4f4e45");
    for (let i = -5; i <= 5; i++) kit.box(side * 0.87, 0.47, i * 0.1, 0.015, 0.084, 0.013, 0, iron);
  }
}

function cab(kit: MeshKit, glazing: MeshKit, lights: MeshKit, end: number) {
  // Three panes wrap around the driver. Build each fascia and pane in its
  // own local frame so the belt lines meet through the angled corners.
  const path = [
    [-W, L - 0.39],
    [-0.52, L - 0.04],
    [0.52, L - 0.04],
    [W, L - 0.39],
  ] as const;
  for (let i = 1; i < path.length; i++) {
    const [x0, z0] = path[i - 1]!,
      [x1, z1] = path[i]!;
    const yaw = Math.atan2(end * (z0 - z1), x1 - x0);
    const span = Math.hypot(x1 - x0, z1 - z0) * 0.5;
    const panel = (
      mesh: MeshKit,
      y: number,
      h: number,
      depth: number,
      offset: number,
      color: string,
    ) => {
      mesh.box(
        (x0 + x1) / 2 + end * Math.sin(yaw) * offset,
        y,
        end * ((z0 + z1) / 2 + Math.cos(yaw) * offset),
        span,
        h,
        depth,
        yaw,
        color,
      );
    };
    panel(kit, 1.17, 0.515, 0.045, 0, enamel);
    panel(kit, 0.713, 0.046, 0.054, 0.005, red);
    panel(kit, 1.577, 0.021, 0.054, 0.005, cream);
    panel(kit, 1.685, 0.055, 0.064, 0.004, timber);
    panel(kit, 1.73, 0.018, 0.069, 0.004, brass);
    panel(glazing, 2.183, 0.444, 0.009, 0, "#ffffff");
    panel(kit, 2.466, 0.018, 0.04, 0.003, timber);
    panel(kit, 2.654, 0.045, 0.054, 0, cream);
    panel(kit, 0.565, 0.081, 0.071, 0.068, iron);
    kit.box(x0, 2.188, end * z0, 0.046, 0.482, 0.043, yaw, cream);
  }
  kit.box(W, 2.188, end * (L - 0.39), 0.046, 0.482, 0.043, 0, cream);
  kit.box(0, 1.514, end * (L - 0.36), 0.59, 0.055, 0.22, 0, "#432e24");
  kit.box(0, 1.145, end * (L - 0.38), 0.36, 0.34, 0.15, 0, timber);
  for (const [z, r, d, c] of [
    [0.023, 0.211, 0.056, iron],
    [0.095, 0.183, 0.026, brass],
    [0.124, 0.155, 0.018, "#554838"],
  ] as const)
    drum(kit, "z", 0, 1.215, end * (L + z), r, d, c);
  drum(lights, "z", 0, 1.215, end * (L + 0.145), 0.134, 0.014, "#ffe7ae");
  for (const side of [-1, 1]) {
    drum(kit, "z", side * 0.409, 1.12, end * (L + 0.028), 0.06, 0.025, iron);
    drum(kit, "z", side * 0.409, 1.12, end * (L + 0.059), 0.044, 0.009, "#ae3020");
    kit.beam(
      { x: side * 0.39, y: 1.75, z: end * L },
      { x: side * 0.107, y: 2.245, z: end * L },
      0.018,
      0.021,
      iron,
    );
    kit.box(side * 0.107, 2.16, end * (L + 0.013), 0.013, 0.231, 0.011, 0, iron);
    kit.box(side * 0.345, 0.54, end * (L + 0.142), 0.115, 0.067, 0.05, 0, "#545450");
  }
  kit.box(0, 0.402, end * (L + 0.15), 0.12, 0.071, 0.168, 0, iron);
  board(kit, end);
}

export function buildTramGeometry() {
  const kit = new MeshKit(),
    lights = new MeshKit(),
    glazing = new MeshKit();
  chassis(kit);
  kit.box(0, 0.685, 0, W, 0.048, L - 0.39, 0, "#66432e");
  kit.box(0, 0.684, 0, 0.56, 0.05, L - 0.08, 0, timber);
  kit.box(0, 2.796, 0, W + 0.047, 0.122, L - 0.065, 0, cream, 0.964);
  kit.box(0, 2.947, 0, W + 0.063, 0.045, L - 0.075, 0, iron, 0.97);
  kit.box(0, 3.012, 0, W + 0.031, 0.066, L - 0.074, 0, "#948b79", 0.85);
  kit.box(0, 3.112, 0, W * 0.56, 0.087, L * 0.72, 0, "#685745");
  kit.box(0, 3.212, 0, W * 0.61, 0.035, L * 0.746, 0, "#a4a295", 0.91);
  for (const side of [-1, 1]) {
    cab(kit, glazing, lights, side);
    const x = side * (W - 0.052);
    kit.box(x, 1.191, 0, 0.047, 0.521, 2.83, 0, enamel);
    kit.box(x, 1.685, 0, 0.067, 0.053, 2.83, 0, timber);
    kit.box(x, 1.577, 0, 0.056, 0.021, 2.83, 0, cream);
    kit.box(x, 0.715, 0, 0.06, 0.046, 2.83, 0, red);
    kit.box(x, 2.654, 0, 0.059, 0.045, L - 0.39, 0, cream);
    const spacing = 5.66 / 7;
    for (let i = -3; i <= 3; i++) {
      const z = spacing * i;
      glazing.box(x, 2.184, z, 0.008, 0.445, spacing / 2, 0, "#ffffff");
      kit.box(x, 2.182, z - spacing / 2, 0.055, 0.462, 0.037, 0, cream);
      kit.box(x, 2.443, z, 0.039, 0.025, spacing / 2, 0, timber);
      kit.box(side * (W + 0.001), 1.138, z, 0.009, 0.344, 0.012, 0, "#bf791b");
      kit.box(side * 0.633, 3.114, z, 0.01, 0.05, 0.323, 0, "#392f28");
      // Bentwood seat, slatted back and a brass rail inside each bay.
      kit.box(side * 0.69, 1.066, z, 0.283, 0.042, 0.222, 0, "#ad693a");
      kit.box(side * 0.69, 1.357, z + 0.2, 0.282, 0.276, 0.037, 0.0, timber, 0.94);
      kit.box(side * 0.69, 1.64, z + 0.2, 0.286, 0.018, 0.023, 0, brass);
    }
    kit.box(x, 2.182, 2.83, 0.055, 0.462, 0.037, 0, cream);
    for (const end of [-1, 1]) {
      kit.box(x, 0.471, end * 3.368, 0.173, 0.046, 0.525, 0, iron);
      kit.box(side * 1.231, 0.485, end * 3.368, 0.018, 0.016, 0.509, 0, brass);
      for (const z of [3.097, 3.638]) {
        kit.box(x, 1.19, end * z, 0.039, 0.503, 0.261, 0, "#985127");
        kit.box(x + side * 0.041, 1.16, end * z, 0.009, 0.376, 0.205, 0, "#663922");
        glazing.box(x, 2.184, end * z, 0.008, 0.447, 0.253, 0, "#ffffff");
        for (const jamb of [-0.24, 0.24])
          kit.box(x, 1.678, end * (z + jamb), 0.056, 0.952, 0.025, 0, timber);
        kit.box(x + side * 0.088, 1.501, end * z, 0.019, 0.286, 0.016, 0, brass);
      }
    }
    kit.box(side * 0.421, 2.62, 0, 0.037, 0.022, 2.9, 0, brass);
  }
  for (const z of [-3, -1, 1, 3]) lights.box(0, 2.619, z, 0.098, 0.044, 0.194, 0, "#ffdd9c");
  kit.box(0, 3.304, 0.62, 0.208, 0.065, 0.258, 0, iron);
  kit.beam({ x: 0, y: 3.34, z: 0.6 }, { x: 0, y: 5.55, z: 3.9 }, 0.056, 0.056, iron);
  kit.beam({ x: 0, y: 3.34, z: 0.6 }, { x: 0, y: 4.08, z: 1.99 }, 0.04, 0.04, brass);
  kit.box(0, 5.55, 3.9, 0.127, 0.042, 0.102, 0, iron);
  return { body: kit.build(), lights: lights.build(), glazing: glazing.build() };
}

/** One short arc at a wire joint. Vary phase by service car, with a
 * single smooth decay and no motion or light in reduced-flashing mode. */
export function contactArc(
  seconds: number,
  phase: number,
  speed: number,
  lamps: number,
  reduced: boolean,
) {
  if (reduced || Math.abs(speed) < 1.5 || lamps < 0.25) return 0;
  const age = (seconds + phase) % 5.37;
  return age >= 0 && age < 0.16 ? lamps * (1 - age / 0.16) ** 2 : 0;
}

export function buildContactArc() {
  const kit = new MeshKit();
  for (let i = 0; i < 7; i++) {
    const angle = i * 2.4;
    const length = 0.13 + 0.021 * i;
    const x = Math.cos(angle) * length,
      z = Math.sin(angle) * length;
    kit.beam({ x: 0, y: 0, z: 0 }, { x, y: -length * 0.48, z: z + 0.08 }, 0.014, 0.014, "#cfeaff");
  }
  return kit.build();
}
