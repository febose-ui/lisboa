import { Float32BufferAttribute } from "three";
import { MeshKit } from "../world/landmarks/lisbon/kit";
import type { StreetPiece } from "./lisbon-street-plan";

const iron = "#293937",
  buff = "#efe6cd",
  wood = "#945b34",
  earth = "#92492b";
const point = (x: number, y: number, z: number) => ({ x, y, z });

/** Local +Z points into the street. Textured pieces use a single front-facing
 * quad with real mouldings and a narrow projecting stone foot. */
export function streetModel(kind: StreetPiece) {
  const kit = new MeshKit();
  let label = -1;
  function paint(x: number, bottom: number, top: number, z: number) {
    label = kit.vertexCount;
    kit.quad(
      point(-x, bottom, z),
      point(x, bottom, z),
      point(x, top, z),
      point(-x, top, z),
      "white",
    );
  }
  function board(x: number, y: number, z: number, a: number, b: number, c: number, color: string) {
    kit.box(x, y, z, a * 0.5, b * 0.5, c * 0.5, 0, color);
  }
  switch (kind) {
    case "shop":
      board(0, 1.58, 0.04, 5, 3.54, 0.18, iron);
      board(0, 3.42, 0.12, 5.08, 0.12, 0.43, buff);
      board(0, 2.7, 0.095, 5.04, 0.082, 0.23, iron);
      board(0, -0.29, 0.16, 5.04, 0.82, 0.36, "#9f9880");
      for (const x of [-2.46, -0.69, 0.69, 2.46]) {
        board(x, 1.46, 0.126, 0.084, 2.7, 0.13, iron);
        board(x, 0.27, 0.15, 0.15, 0.33, 0.15, "#5b5140");
      }
      paint(2.46, 0.1, 3.36, 0.134);
      break;
    case "canopy":
      for (let i = 0; i < 15; i++) {
        const a = (i / 15 - 0.5) * 4.88,
          b = ((i + 1) / 15 - 0.5) * 4.88;
        const tint = i % 2 ? buff : "#ffffff";
        kit.quad(
          point(a, 2.32, 1.48),
          point(b, 2.32, 1.48),
          point(b, 2.74, 0.19),
          point(a, 2.74, 0.19),
          tint,
        );
        board((a + b) / 2, 2.242, 1.48, b - a, 0.16, 0.022, tint);
      }
      for (const x of [-2.37, 2.37])
        kit.beam(point(x, 2, 0.19), point(x, 2.32, 1.46), 0.023, 0.024, iron);
      break;
    case "tiles":
    case "mural": {
      const w = 0.47;
      board(0, 1.63, 0.045, 2 * w + 0.055, 1.03, 0.1, buff);
      paint(w, 1.14, 2.12, 0.104);
      break;
    }
    case "line": {
      for (const x of [-2.21, 2.21])
        kit.beam(point(x, 1.28, 0), point(x, 1.3, 1.07), 0.038, 0.043, iron);
      for (const x of [-2.21, 2.21])
        kit.beam(point(x, 1.3, 0.99), point(0, 1.13, 0.99), 0.02, 0.022, "#554838");
      const colors = ["#9ab9bb", buff, "#bb5d43", "#ffe1ac", "#44658b", "#b1bb86"];
      colors.forEach((tint, i) => {
        const x = (i - 2.5) * 0.696,
          y = 1.12 + Math.abs(x) * 0.08;
        const h = [0.77, 0.92, 0.6, 0.87, 0.82, 0.59][i]!;
        board(x, y - h / 2, 1.01, 0.49, h, 0.035, tint);
        if (i % 2 === 0) board(x, y - 0.124, 1, 0.667, 0.227, 0.038, tint);
        for (const s of [-1, 1]) board(x + s * 0.18, y, 0.99, 0.037, 0.13, 0.087, wood);
      });
      break;
    }
    case "bin":
      kit.box(0, 0.41, 0, 0.216, 0.44, 0.216, 0, "#385c53", 1.14);
      board(0, 0.88, 0, 0.55, 0.09, 0.55, iron);
      board(0, 0.72, 0.24, 0.31, 0.095, 0.03, "#141a18");
      break;
    case "bike": {
      const tyre = "#1f252b",
        paint = "#b44925",
        rim = "#aaa995";
      function bar(ax: number, ay: number, bx: number, by: number, w = 0.04, color = paint) {
        kit.beam(point(ax, ay, 0.015), point(bx, by, 0.015), w, w, color);
      }
      for (const x of [-0.54, 0.54]) {
        const hub = point(x, 0.348, 0);
        const radial = (i: number, r: number) =>
          point(x + r * Math.sin((i * Math.PI) / 8), 0.348 + r * Math.cos((i * Math.PI) / 8), 0);
        for (let i = 0; i < 16; i++) {
          kit.quad(
            radial(i, 0.35),
            radial(i + 1, 0.35),
            radial(i + 1, 0.302),
            radial(i, 0.302),
            tyre,
          );
          if (i % 2 === 0) kit.beam(hub, radial(i, 0.32), 0.008, 0.01, rim);
        }
      }
      bar(-0.54, 0.348, -0.1, 0.37);
      bar(-0.54, 0.348, -0.18, 0.85);
      bar(-0.18, 0.91, -0.1, 0.37);
      bar(-0.1, 0.37, 0.398, 0.81);
      bar(-0.18, 0.807, 0.398, 0.81);
      bar(0.54, 0.348, 0.345, 0.998, 0.04, iron);
      board(-0.19, 0.927, 0, 0.244, 0.065, 0.132, iron);
      board(0.344, 1.01, 0, 0.06, 0.05, 0.444, iron);
      break;
    }
    case "crate":
      for (const y of [0.128, 0.396]) {
        kit.box(0, y, 0, 0.35, 0.13, 0.268, y * 0.24, wood);
        for (const delta of [-0.054, 0.056])
          kit.box(0, y + delta, 0, 0.36, 0.011, 0.273, y * 0.24, "#513a26");
      }
      for (let i = 0; i < 5; i++)
        kit.box((i - 2) * 0.123, 0.54, 0.07, 0.057, 0.043, 0.061, 0.14, "#ee9833", 0.73);
      break;
    case "flowers":
      kit.box(0, 0.244, 0, 0.178, 0.245, 0.178, 0, earth, 1.35);
      board(0, 0.47, 0, 0.55, 0.097, 0.55, "#c96e49");
      for (let i = 0; i < 7; i++) {
        const a = i * 2.39,
          x = Math.sin(a) * 0.225,
          z = Math.cos(a) * 0.225;
        kit.box(
          x * 0.72,
          0.605,
          z * 0.72,
          0.108,
          0.13,
          0.117,
          a,
          i % 2 ? "#637742" : "#456732",
          0.64,
        );
        kit.box(
          x,
          0.715 + 0.069 * Math.sin(i),
          z,
          0.061,
          0.07,
          0.072,
          a,
          i % 2 ? "#da4142" : "#fff7e2",
          0.8,
        );
      }
      break;
    case "terrace":
      board(0, 0.36, 0, 0.083, 0.76, 0.083, iron);
      board(0, 0.08, 0, 0.51, 0.077, 0.51, iron);
      board(0, 0.779, 0, 0.87, 0.078, 0.79, buff);
      for (const s of [-1, 1]) {
        board(s * 0.23, 0.875, 0, 0.134, 0.116, 0.133, buff);
        board(s * 0.79, 0.455, 0, 0.453, 0.055, 0.434, wood);
        for (const z of [-0.197, 0.197]) {
          board(s * 0.607, 0.226, z, 0.044, 0.48, 0.044, iron);
          board(s * 0.99, 0.452, z, 0.043, 0.958, 0.043, iron);
        }
        board(s * 0.99, 0.855, 0, 0.05, 0.18, 0.44, wood);
      }
      break;
    case "kiosk":
      board(0, 1.22, 0, 1.85, 2.6, 1.49, "#28574c");
      board(0, 1.56, 0.75, 1.64, 1, 0.06, "#24333a");
      board(0, 0.99, 0.83, 1.93, 0.11, 0.44, wood);
      board(0, 2.43, 0, 2.33, 0.16, 1.89, iron);
      kit.box(0, 2.72, 0, 1.16, 0.22, 0.93, 0, "#438577", 0.21);
      for (let i = 0; i < 6; i++)
        board(
          (i - 2.5) * 0.241,
          1.197,
          0.873,
          0.21,
          0.286,
          0.052,
          [buff, "#a34731", "#e4a654"][i % 3]!,
        );
      break;
  }
  const g = kit.build();
  if (label !== -1) {
    const uv = new Float32Array(2 * kit.vertexCount);
    uv.fill(-1);
    uv.set([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], label * 2);
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  }
  return g;
}
