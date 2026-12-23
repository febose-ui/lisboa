import * as THREE from "three";
import { mergeByMaterial, type SculptedPaint, type SculptedBody } from "./body";
import { skinCompact, compactTools, sheet } from "./compact-shell";
import type { VehicleSpec } from "./specs";

function fascias(group: THREE.Group, p: SculptedPaint) {
  const { add, block, oval, bead } = compactTools(group);
  for (const end of [-1, 1]) {
    for (const [y, h, material] of [
      [0.25, 0.148, p.trim],
      [0.375, 0.152, p.body],
    ] as const) {
      add(
        material,
        sheet(
          8,
          30,
          (u, v) => {
            const t = 2 * v - 1,
              bulge = Math.sin(Math.PI * u);
            return [
              t * (0.704 + 0.04 * bulge),
              y + h * (u - 0.5) + 0.047 * t * t,
              end * (1.871 + 0.055 * bulge - 0.105 * t ** 6),
            ];
          },
          end > 0,
        ),
      );
    }
    block(p.trim, [0, 0.396, end * 1.93], [0.44, 0.122, 0.021]);
    block(p.accent, [0, 0.397, end * 1.945], [0.405, 0.091, 0.012]);
    for (let i = 0; i < 6; i++)
      block(p.trim, [(i - 2.5) * 0.056, 0.397, end * 1.953], [0.029, 0.05, 0.006]);
    for (const side of [-1, 1]) {
      const y = end < 0 ? 0.621 : 0.757;
      const lens = (u: number, v: number, offset: number): [number, number, number] => {
        const taper = Math.sin(v * Math.PI) ** 0.38;
        return [
          side * (0.316 + 0.438 * v),
          y + (u - 0.5) * (0.058 + 0.121 * taper) + 0.069 * v * v,
          end * (1.868 + 0.041 * taper - 0.132 * v ** 5 + offset),
        ];
      };
      add(
        p.trim,
        sheet(6, 16, (u, v) => lens(u, v, 0), side * end > 0),
      );
      add(
        end < 0 ? p.headlight : p.taillight,
        sheet(6, 16, (u, v) => lens(0.093 + 0.814 * u, 0.04 + 0.91 * v, 0.011), side * end > 0),
      );
      bead(end < 0 ? p.chrome : p.taillight, 0.012, (v) => lens(0.83, v, 0.017), 16);
      if (end > 0) {
        bead(p.trim, 0.009, (v) => lens(0.41, v, 0.017), 16);
        bead(p.chrome, 0.016, (v) => lens(0.248, 0.085 + 0.289 * v, 0.021), 8);
        for (let i = 0; i < 5; i++) {
          const v = 0.486 + i * 0.086;
          bead(p.trim, 0.005, (u) => lens(0.19 + 0.15 * u, v, 0.018), 3);
        }
      }
      if (end < 0) {
        oval(p.chrome, [side * 0.47, 0.617, -1.92], [0.073, 0.065, 0.016]);
        oval(p.headlight, [side * 0.47, 0.617, -1.937], [0.054, 0.05, 0.014]);
      }
      oval(
        end < 0 ? p.headlight : p.taillight,
        [side * 0.535, 0.329, end * 1.904],
        [0.091, 0.018, 0.021],
      );
    }
  }
  for (const side of [-1, 1]) {
    bead(p.trim, 0.005, (u) => [side * (0.72 - 0.11 * u), 0.47 + 0.409 * u, 1.863], 12);
  }
  block(p.trim, [0, 0.603, -1.867], [0.625, 0.158, 0.039]);
  for (let i = 0; i < 4; i++)
    block(i === 3 ? p.chrome : p.occupant, [0, 0.549 + 0.037 * i, -1.89], [0.59, 0.012, 0.014]);
  block(p.trim, [0, 0.279, -1.923], [0.756, 0.081, 0.017]);
  for (let i = -6; i <= 6; i++) block(p.occupant, [0.05 * i, 0.279, -1.936], [0.014, 0.078, 0.01]);
  block(p.trim, [0, 0.724, 1.874], [0.646, 0.102, 0.03]);
  block(p.chrome, [0, 0.749, 1.892], [0.645, 0.014, 0.017]);
  oval(p.trim, [0, 0.666, 1.896], [0.095, 0.021, 0.025]);
  oval(p.chrome, [-0.456, 0.202, 1.88], [0.081, 0.047, 0.048]);
  oval(p.trim, [-0.456, 0.202, 1.908], [0.068, 0.036, 0.035]);
}

function interior(group: THREE.Group, p: SculptedPaint) {
  const { add, block, oval, bead } = compactTools(group);
  block(p.occupant, [0, 0.32, 0.13], [1.38, 0.054, 2.1]);
  for (const side of [-1, 1]) {
    const x = side * 0.365;
    block(p.trim, [side * 0.765, 0.641, 0.186], [0.068, 0.54, 1.76]);
    block(p.occupant, [side * 0.717, 0.713, 0.156], [0.093, 0.082, 1.34]);
    oval(p.chrome, [side * 0.679, 0.797, -0.18], [0.023, 0.024, 0.085]);
    oval(p.occupant, [x, 0.547, 0.11], [0.262, 0.112, 0.306]);
    oval(p.occupant, [x, 0.818, 0.402], [0.262, 0.348, 0.112]).rotation.x = 0.177;
    oval(p.trim, [x, 1.223, 0.459], [0.151, 0.115, 0.071]);
    for (const edge of [-1, 1]) {
      oval(p.trim, [x + 0.209 * edge, 0.82, 0.343], [0.052, 0.286, 0.087]).rotation.x = 0.168;
      block(p.chrome, [x + 0.077 * edge, 1.118, 0.432], [0.016, 0.138, 0.016]);
    }
    oval(p.occupant, [x, 0.887, 1.007], [0.331, 0.273, 0.137]);
    oval(p.trim, [x, 1.139, 1.083], [0.129, 0.085, 0.065]);
  }
  block(p.trim, [0, 0.866, 1.348], [1.366, 0.05, 0.47]);
  oval(p.trim, [0, 0.831, -0.605], [0.74, 0.142, 0.271]);
  block(p.occupant, [0, 0.639, -0.579], [1.48, 0.349, 0.396]);
  block(p.trim, [0, 0.59, -0.114], [0.218, 0.222, 0.82]);
  block(p.chrome, [0, 0.712, -0.165], [0.029, 0.156, 0.029]);
  oval(p.trim, [0, 0.8, -0.165], [0.047, 0.044, 0.047]);
  oval(p.occupant, [-0.364, 0.983, -0.543], [0.244, 0.125, 0.164]);
  for (const x of [-0.451, -0.286]) {
    const dial = add(p.chrome, new THREE.TorusGeometry(0.071, 0.006, 5, 24), [x, 0.978, -0.382]);
    dial.rotation.x = -0.19;
    oval(p.trim, [x, 0.976, -0.39], [0.071, 0.072, 0.016]);
    bead(p.accent, 0.003, (t) => [x - 0.032 * t, 0.97 + 0.044 * t, -0.369], 3);
  }
  for (const x of [-0.642, 0.024, 0.596]) {
    block(p.trim, [x, 0.903, -0.328], [0.162, 0.095, 0.052]);
    for (let i = 0; i < 3; i++)
      block(p.chrome, [x, 0.879 + i * 0.024, -0.298], [0.138, 0.005, 0.009]);
  }
  block(p.occupant, [0.029, 0.789, -0.328], [0.291, 0.12, 0.064]);
  block(p.chrome, [0.029, 0.824, -0.291], [0.271, 0.008, 0.01]);
  for (let i = 0; i < 6; i++)
    block(p.trim, [-0.06 + i * 0.035, 0.79, -0.289], [0.027, 0.023, 0.013]);
  for (const side of [-1, 1])
    oval(p.chrome, [0.029 + side * 0.12, 0.784, -0.287], [0.018, 0.018, 0.012]);
  const hub: [number, number, number] = [-0.365, 0.926, -0.222];
  const wheel = add(p.trim, new THREE.TorusGeometry(0.174, 0.019, 8, 36), hub);
  wheel.rotation.x = -0.39;
  oval(p.occupant, hub, [0.082, 0.064, 0.043]);
  for (const a of [-0.21, Math.PI + 0.21, -Math.PI / 2]) {
    bead(
      p.trim,
      0.019,
      (t) => [
        hub[0] + 0.165 * t * Math.cos(a),
        hub[1] + 0.151 * t * Math.sin(a),
        hub[2] - 0.064 * t * Math.sin(a),
      ],
      4,
    );
  }
  block(p.trim, [0, 1.315, -0.241], [0.262, 0.081, 0.052]);
  block(p.chrome, [0, 1.315, -0.213], [0.248, 0.064, 0.009]);
  block(p.trim, [0, 1.352, -0.274], [0.031, 0.066, 0.09]);
}

/** A single close-range model for the private compact. The shell is hollow
 * so the glazed cabin is still furnished when the player parks and leaves. */
export function buildCompact(spec: VehicleSpec, p: SculptedPaint): SculptedBody {
  const group = new THREE.Group(),
    cabin = new THREE.Group();
  const first = spec.wheels[0]!;
  group.position.y = first.y - spec.suspension.restLength - first.radius;
  skinCompact(group, p);
  fascias(group, p);
  interior(group, p);
  mergeByMaterial(group);
  cabin.name = "vehicle:cabin";
  const { oval, bead } = compactTools(cabin);
  oval(p.occupant, [-0.365, 0.842, 0.178], [0.216, 0.308, 0.162]);
  oval(p.skin, [-0.365, 1.244, 0.137], [0.102, 0.132, 0.113]);
  oval(p.trim, [-0.365, 1.313, 0.157], [0.115, 0.086, 0.129]);
  for (const side of [-1, 1]) {
    const x = -0.365 + side * 0.174;
    bead(
      p.occupant,
      0.057,
      (t) => [x, 0.986 - 0.142 * Math.sin(Math.PI * t), 0.161 - 0.368 * t],
      9,
    );
    oval(p.skin, [x, 0.938, -0.209], [0.04, 0.057, 0.044]);
  }
  mergeByMaterial(cabin);
  group.add(cabin);
  const lamps = (mat: THREE.Material) =>
    group.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh && o.material === mat);
  return {
    group,
    cabin,
    roofY: 1.519 + group.position.y,
    headlights: lamps(p.headlight),
    taillights: lamps(p.taillight),
  };
}
