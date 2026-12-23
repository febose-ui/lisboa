import * as THREE from "three";
import { mergeByMaterial, type SculptedPaint, type SculptedBody } from "./body";
import { compactTools } from "./compact-tools";
import { artGeometry } from "../art/mesh";
import hatchback from "../art/hatchback.json";
import type { VehicleSpec } from "./specs";

/** Lay the Blender-authored shell and its fittings onto the live paints. */
function shell(group: THREE.Group, p: SculptedPaint) {
  const paints: Readonly<Record<string, THREE.Material>> = {
    body: p.body,
    roof: p.roof,
    trim: p.trim,
    glass: p.glass,
    chrome: p.chrome,
    accent: p.accent,
    headlight: p.headlight,
    taillight: p.taillight,
  };
  for (const key of Object.keys(hatchback.parts)) {
    const material = paints[key];
    if (!material) throw new Error(`No paint for hatchback part ${key}`);
    group.add(new THREE.Mesh(artGeometry(hatchback, key), material));
  }
}

function interior(group: THREE.Group, p: SculptedPaint) {
  const { add, block, oval, bead } = compactTools(group);
  block(p.occupant, [0, 0.32, 0.13], [1.38, 0.054, 2.1]);
  for (const side of [-1, 1]) {
    const x = side * 0.365;
    // Door card, stopping short of the rear arch, then the quarter panel above it.
    block(p.trim, [side * 0.75, 0.605, 0.065], [0.066, 0.49, 1.45]);
    block(p.trim, [side * 0.715, 0.866, 0.065], [0.05, 0.07, 1.45]);
    block(p.trim, [side * 0.69, 0.832, 1.12], [0.05, 0.17, 0.7]);
    block(p.occupant, [side * 0.7, 0.713, 0.09], [0.093, 0.082, 1.34]);
    oval(p.chrome, [side * 0.672, 0.797, -0.18], [0.023, 0.024, 0.085]);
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
  shell(group, p);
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
