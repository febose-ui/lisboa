import {
  CanvasTexture,
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from "three";
import type { TerrainSampler, Vec3 } from "../contracts";
import { MeshKit } from "../world/landmarks/lisbon/kit";
import { streetModel } from "./lisbon-street-models";

const iron = "#183533",
  brass = "#d3a449",
  ivory = "#f7e6bf",
  wood = "#9c6137",
  marine = "#124860",
  tile = "#2d7891";
const point = (x: number, y: number, z: number) => ({ x, y, z });
function painted(kit: MeshKit) {
  return new Mesh(kit.build(), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
}
function sign(label: string, width: number, height: number, background: string, ink: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = Math.round((canvas.width * height) / width);
  const c = canvas.getContext("2d")!;
  c.fillStyle = background;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = ink;
  c.lineWidth = 4;
  c.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "bold " + Math.round(canvas.height * 0.63) + "px Georgia, serif";
  c.fillStyle = ink;
  c.fillText(label, canvas.width * 0.5, canvas.height * 0.536, canvas.width - 43);
  const texture = new CanvasTexture(canvas);
  texture.name = `belem-sign-${label}`;
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: texture }));
  return mesh;
}
export function bakery() {
  const group = new Group(),
    kit = new MeshKit();
  kit.box(0, 1.63, 0, 2.88, 1.75, 0.12, 0, marine);
  kit.box(0, 3.38, 0, 2.96, 0.06, 0.28, 0, ivory);
  kit.box(0, 2.68, 0.17, 2.94, 0.04, 0.16, 0, brass);
  for (let i = 0; i < 36; i++)
    for (let j = 0; j < 4; j++)
      kit.box(
        (i - 17.5) * 0.16,
        0.08 + j * 0.16,
        0.131,
        0.079,
        0.079,
        0.017,
        0,
        (i + j) % 2 ? ivory : tile,
      );
  for (const x of [-1.89, -0.06, 1.8]) {
    const door = x > 1;
    kit.box(x, door ? 1.32 : 1.55, 0.14, 0.82, door ? 1.32 : 0.93, 0.038, 0, wood);
    kit.box(x, 1.59, 0.18, 0.76, 0.82, 0.016, 0, "#293834");
    kit.box(x, 1.69, 0.211, 0.015, 0.74, 0.012, 0, brass);
    if (door) {
      kit.box(x, 1.02, 0.224, 0.68, 0.028, 0.027, 0, brass);
      kit.box(x, 0.085, 0.35, 0.88, 0.084, 0.25, 0, "#795846");
      continue;
    }
    for (const height of [0.83, 1.19, 1.55]) {
      kit.box(x, height, 0.29, 0.786, 0.034, 0.105, 0, ivory);
      for (let i = 0; i < 7; i++) {
        kit.box(
          x + (i - 3) * 0.204,
          height + 0.085,
          0.294,
          0.076,
          0.057,
          0.066,
          0,
          "#d2862d",
          1.14,
        );
        kit.box(x + (i - 3) * 0.204, height + 0.141, 0.294, 0.056, 0.014, 0.045, 0, "#ffcf65");
      }
    }
    for (const dx of [-0.38, 0.38])
      kit.box(x + dx, 2.2, 0.219, 0.208, 0.063, 0.029, 0, "#ffde82", 0.56);
  }
  for (let i = 0; i < 23; i++) {
    const a = (i - 11.5) * 0.25,
      b = a + 0.25,
      color = i % 2 ? ivory : tile;
    kit.quad(
      point(a, 2.3, 1.83),
      point(b, 2.3, 1.83),
      point(b, 2.67, 0.17),
      point(a, 2.67, 0.17),
      color,
    );
    kit.box(a + 0.125, 2.22, 1.83, 0.125, 0.082, 0.018, 0, color);
  }
  for (const x of [-2.84, 2.84])
    kit.beam(point(x, 1.93, 0.16), point(x, 2.31, 1.77), 0.022, 0.025, iron);
  const title = sign("FORNO DA ROSA", 5.65, 0.607, marine, ivory);
  title.position.set(0, 3.015, 0.134);
  group.add(painted(kit), title);
  return group;
}
export function terrace() {
  return new Mesh(streetModel("terrace"), new MeshLambertMaterial({ vertexColors: true }));
}
function seat(kit: MeshKit, width: number) {
  for (const x of [-width * 0.84, width * 0.84]) {
    kit.box(x, 0.21, 0, 0.043, 0.25, 0.19, 0, iron);
    kit.box(x, 0.59, -0.195, 0.044, 0.33, 0.041, 0, iron);
  }
  for (const offset of [-0.15, 0, 0.15]) {
    kit.box(0, 0.465, offset, width, 0.029, 0.066, 0, wood);
    kit.box(0, 0.76 + offset, -0.175, width, 0.063, 0.032, 0, wood);
  }
}
export function tramStop() {
  const group = new Group(),
    kit = new MeshKit();
  for (const x of [-2.18, 2.18]) {
    kit.box(x, 1.26, -0.45, 0.055, 1.34, 0.055, 0, iron);
    kit.box(x, 0.14, -0.45, 0.12, 0.19, 0.12, 0, "#636663");
    kit.beam(point(x, 1.86, -0.45), point(x, 2.63, 0.65), 0.058, 0.056, iron);
  }
  seat(kit, 1.76);
  kit.box(0, 2.64, 0.04, 2.43, 0.103, 0.89, 0, iron);
  kit.box(0, 2.56, 0.04, 2.46, 0.026, 0.923, 0, brass);
  kit.box(0, 2.82, -0.24, 2.36, 0.091, 0.54, 0, marine, 0.93);
  kit.box(0, 1.48, -0.45, 2.16, 0.054, 0.04, 0, iron);
  kit.box(-2.87, 1.53, 0.03, 0.044, 1.64, 0.044, 0, iron);
  kit.box(-2.87, 2.81, 0.035, 0.43, 0.4, 0.06, 0, brass);
  kit.box(-2.87, 1.75, 0.087, 0.226, 0.36, 0.038, 0, ivory);
  for (let i = 0; i < 9; i++)
    kit.box(-2.87, 2.04 - i * 0.07, 0.13, i % 3 ? 0.14 : 0.18, 0.01, 0.015, 0, marine);
  const number = sign("15E", 0.825, 0.69, "#ffd259", "#183737");
  number.position.set(-2.87, 2.81, 0.11);
  const title = sign("MOSTEIRO DOS JERÓNIMOS", 4.55, 0.4, iron, ivory);
  title.position.set(0, 2.66, 0.974);
  group.add(painted(kit), title, number);
  return group;
}
export function rest() {
  const kit = new MeshKit();
  seat(kit, 1.06);
  kit.box(1.43, 1.91, -0.1, 0.052, 2.01, 0.052, 0, iron);
  kit.box(1.43, 0.39, -0.1, 0.11, 0.45, 0.11, 0, iron, 0.77);
  kit.box(1.43, 3.87, -0.1, 0.121, 0.19, 0.121, 0, "#ffe6b4", 1.4);
  kit.box(1.43, 4.11, -0.1, 0.217, 0.092, 0.217, 0, iron, 0.26);
  return painted(kit);
}

/** Bike frame is shared with the street racks. +X is the direction of travel. */
export function cycle(tint: string) {
  const group = new Group(),
    kit = new MeshKit();
  const skin = "#a36d50",
    navy = "#293345";
  kit.beam(point(-0.19, 1.004, 0), point(0.082, 1.375, 0), 0.31, 0.2, tint);
  kit.box(-0.177, 0.989, 0, 0.14, 0.088, 0.161, 0, navy);
  kit.box(0.143, 1.5, 0, 0.106, 0.133, 0.097, 0, skin, 0.96);
  kit.box(0.124, 1.624, 0, 0.169, 0.069, 0.119, 0, ivory, 0.74);
  kit.box(0.231, 1.531, 0, 0.022, 0.031, 0.099, 0, navy);
  for (const side of [-1, 1]) {
    const shoulder = point(0.027, 1.326, side * 0.174),
      elbow = point(0.104, 1.169, side * 0.194);
    kit.beam(shoulder, elbow, 0.103, 0.102, tint);
    kit.beam(elbow, point(0.351, 1.001, side * 0.17), 0.071, 0.07, skin);
  }
  group.add(
    new Mesh(
      streetModel("bike"),
      new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    ),
    painted(kit),
  );
  return group;
}

// A single additive draw for the row of lanterns. Each radial pool follows
// the sampled slope, with a bright centre and zero contribution at the rim.
export function lanterns(lights: readonly Vec3[], terrain: TerrainSampler) {
  const kit = new MeshKit();
  const edges: number[] = [];
  for (const { x, y, z } of lights) {
    kit.box(x, y + 3.87, z, 0.155, 0.202, 0.155, 0, "#ffdd9b", 1.25);
    const sample = (i: number) => {
      const px = x + Math.sin((i * Math.PI) / 12) * 4.6,
        pz = z + Math.cos((i * Math.PI) / 12) * 4.6;
      return { x: px, y: (terrain.getHeightAt(px, pz) ?? y) + 0.09, z: pz };
    };
    for (let i = 0; i < 24; i++) {
      const a = sample(i),
        b = sample(i + 1);
      edges.push(kit.vertexCount + 1, kit.vertexCount + 2);
      kit.tri(x, y + 0.096, z, a.x, a.y, a.z, b.x, b.y, b.z, "#805329");
    }
  }
  const geometry = kit.build(),
    colors = geometry.getAttribute("color");
  for (const i of edges) colors.setXYZ(i, 0, 0, 0);
  const mesh = new Mesh(
    geometry,
    new MeshBasicMaterial({
      transparent: true,
      blending: AdditiveBlending,
      vertexColors: true,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  mesh.name = "Belém promenade lighting";
  return mesh;
}
