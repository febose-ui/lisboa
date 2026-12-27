import { makeCanvasTexture } from "../../../rendering/texture-factory";
import * as THREE from "three";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { clipRingToBounds } from "../../env/water";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";

const terminal = lines.terminals["cais-do-sodre"];
const centreX = -801;
const opening = 8;
const deckY = 1.12;
const axisYaw = 0.147;
// Follow the boarding point at (-801, 326) to the pontoon at (-803, 345).
// Positive local Z runs towards the river. Keep the pontoon square to the boat.
const gangwayYaw = Math.atan2(-2, 19);
const pontoonYaw = 0.28;

/** Cut the passenger passage before rendering, collision, routing and radar see the footprint. */
export function openCaisDoSodre(area: GeoArea): GeoArea[] {
  if (area.id !== terminal.source || area.footprint.holes.length) return [area];
  const terminalArea = {
    ...area,
    tags: { ...area.tags, height: "4.8", "building:levels": "1", "roof:shape": "flat" },
  };
  const xs = area.footprint.outer.map((p) => p.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  if (maxX <= centreX - opening || minX >= centreX + opening) return [terminalArea];
  return [
    { minX, maxX: centreX - opening, side: "west" },
    { minX: centreX + opening, maxX, side: "east" },
  ].flatMap(({ minX, maxX, side }) => {
    if (maxX <= minX) return [];
    const outer = clipRingToBounds(area.footprint.outer, {
      minX,
      maxX,
      minZ: -Infinity,
      maxZ: Infinity,
    });
    return outer.length < 3
      ? []
      : [{ ...terminalArea, id: area.id + ":" + side, footprint: { outer, holes: [] } }];
  });
}

const concrete = "#d8d5c8";
const stone = "#8f8b7d";
const edge = "#244c56";
const steel = "#1f5964";
const glass = "#173d4b";
const cream = "#eee4ca";
const timber = "#745238";

function rotated(x: number, z: number, yaw: number, lx: number, lz: number) {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return { x: x + lx * cos + lz * sin, z: z - lx * sin + lz * cos };
}

function shedZ(x: number) {
  return 295.5 - 0.147 * (x + 852);
}

function signMaterial(text: string, disposables: { dispose(): void }[]) {
  if (typeof document === "undefined") return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 144;
  const c = canvas.getContext("2d")!;
  c.fillStyle = edge;
  c.fillRect(0, 0, 1024, 144);
  c.strokeStyle = cream;
  c.lineWidth = 4;
  c.strokeRect(7, 7, 1010, 130);
  c.fillStyle = cream;
  c.font = `bold ${text.length > 8 ? 72 : 92}px Georgia, serif`;
  c.textAlign = "center";
  c.fillText(text, 512, 105, 920);
  const map = makeCanvasTexture({ name: `cais-sign-${text}`, role: "color" }, canvas);
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  disposables.push(map, material);
  return material;
}

/**
 * Terminal Fluvial do Cais do Sodré as a pier building rather than a housing
 * extrusion: a stone quay, two low transport halls, an open central concourse,
 * and a railed gangway reaching the ferry berth.
 */
export function buildCaisDoSodre(terrain: TerrainSampler, materials: KitMaterials) {
  const group = new THREE.Group();
  group.name = "Terminal Fluvial do Cais do Sodré";
  const body = new MeshKit();
  const lights = new MeshKit();
  const walls = new MeshKit();
  const deck = new MeshKit();

  // The mapped footprint is a shallow diagonal pier. Raise it as a masonry
  // quay so the river meets stone and iron rather than domestic window rows.
  const outline = [
    { x: -887.3, z: 301.9 },
    { x: -852.2, z: 289.3 },
    { x: -750, z: 266.2 },
    { x: -713.4, z: 259.1 },
    { x: -713.4, z: 286.5 },
    { x: -750, z: 294.7 },
    { x: -811.6, z: 308.7 },
    { x: -855, z: 318.5 },
  ];
  body.prism(outline, -0.65, deckY, stone, "#a79f8e");
  deck.prism(outline, deckY - 0.02, deckY + 0.015, stone, "#c9c1ad");

  // Inlaid concourse strip, continuous from the landward doors to the berth.
  for (let z = 256; z < 318; z += 2) {
    const shade = z % 4 === 0 ? "#1f6f7e" : "#d7ccb2";
    deck.box(centreX, deckY + 0.025, z + 1, 2.55, 0.018, 0.96, 0, shade);
  }

  // Two shallow transport halls flank the passage. Their long axis follows
  // the mapped quay rather than the axis-aligned chunk grid.
  const halls = [
    { x: -846.5, length: 74, width: 18.5 },
    { x: -754.5, length: 76, width: 17.5 },
  ];
  for (const hall of halls) {
    const z = shedZ(hall.x);
    body.box(hall.x, deckY + 2.05, z, hall.length / 2, 2.05, hall.width / 2, axisYaw, concrete);
    walls.box(hall.x, deckY + 2.05, z, hall.length / 2, 2.05, hall.width / 2, axisYaw, concrete);
    body.box(
      hall.x,
      deckY + 4.34,
      z,
      hall.length / 2 + 1.2,
      0.18,
      hall.width / 2 + 1.0,
      axisYaw,
      edge,
    );
    body.box(
      hall.x,
      deckY + 4.53,
      z,
      hall.length / 2 + 0.5,
      0.12,
      hall.width / 2 + 0.35,
      axisYaw,
      "#e5e0d1",
    );
    // River and land glazing bands, ticket-office stone piers and blue steel fins.
    for (const side of [-1, 1]) {
      const face = rotated(hall.x, z, axisYaw, 0, side * (hall.width / 2 + 0.045));
      body.box(face.x, deckY + 2.38, face.z, hall.length / 2 - 4, 0.82, 0.055, axisYaw, glass);
      for (let lx = -hall.length / 2 + 5; lx < hall.length / 2 - 3; lx += 8) {
        const pier = rotated(hall.x, z, axisYaw, lx, side * (hall.width / 2 + 0.09));
        body.box(pier.x, deckY + 2.02, pier.z, 0.32, 1.9, 0.12, axisYaw, cream);
        walls.box(pier.x, deckY + 2.02, pier.z, 0.32, 1.9, 0.12, axisYaw, cream);
      }
    }
  }

  // Open steel canopy over the passenger passage, supported outside the walking line.
  body.box(centreX, deckY + 4.7, 287, 6.8, 0.16, 24.5, 0, edge);
  body.box(centreX, deckY + 4.9, 287, 6.1, 0.13, 23.8, 0, "#e8e2d2");
  for (let z = 266; z <= 310; z += 7.3) {
    for (const side of [-1, 1]) {
      const x = centreX + side * 5.65;
      body.box(x, deckY + 2.32, z, 0.14, 2.32, 0.14, 0, steel);
      walls.box(x, deckY + 2.32, z, 0.14, 2.32, 0.14, 0, steel);
      body.beam({ x, y: deckY + 4.48, z }, { x: centreX, y: deckY + 4.86, z }, 0.1, 0.11, steel);
    }
  }

  // Ticket readers and waiting benches flank a clear accessible centre line.
  for (const side of [-1, 1]) {
    const gateX = centreX + side * 3.65;
    for (const z of [280.5, 283.2]) {
      body.box(gateX, deckY + 0.55, z, 0.34, 0.55, 0.72, 0, edge);
      body.box(gateX - side * 0.42, deckY + 0.92, z, 0.08, 0.28, 0.55, 0, "#c7d8d6");
      walls.box(gateX, deckY + 0.55, z, 0.34, 0.55, 0.72, 0, edge);
    }
    const bx = centreX + side * 4.35;
    for (const z of [294, 302]) {
      for (let i = 0; i < 5; i++)
        body.box(bx + (i - 2) * 0.11, deckY + 0.48, z, 0.05, 0.05, 1.05, 0, timber);
      body.box(bx, deckY + 0.28, z - 0.72, 0.22, 0.28, 0.06, 0, edge);
      body.box(bx, deckY + 0.28, z + 0.72, 0.22, 0.28, 0.06, 0, edge);
      walls.box(bx, deckY + 0.45, z, 0.38, 0.36, 1.1, 0, timber);
    }
  }

  // Gangway and floating pontoon toward the berthed ferry. They are walkable
  // deck geometry, with rails at the edges and open space in the middle.
  body.box(centreX, deckY - 0.02, 326, 4.5, 0.16, 20, gangwayYaw, "#9c9586");
  deck.box(centreX, deckY + 0.065, 326, 4.35, 0.05, 19.7, gangwayYaw, "#c7bda7");
  body.box(-803, deckY - 0.01, 345, 8.3, 0.19, 7.2, pontoonYaw, "#6f746e");
  deck.box(-803, deckY + 0.09, 345, 8.1, 0.05, 7, pontoonYaw, "#b9b19f");
  for (const side of [-1, 1]) {
    for (const lz of [-17, -9, 0, 9, 17]) {
      const p = rotated(centreX, 326, gangwayYaw, side * 4.15, lz);
      body.box(p.x, deckY + 0.66, p.z, 0.07, 0.58, 0.07, gangwayYaw, steel);
      walls.box(p.x, deckY + 0.5, p.z, 0.09, 0.5, 0.09, gangwayYaw, steel);
    }
    const railA = rotated(centreX, 326, gangwayYaw, side * 4.15, -18);
    const railB = rotated(centreX, 326, gangwayYaw, side * 4.15, 18);
    body.beam(
      { x: railA.x, y: deckY + 1.16, z: railA.z },
      { x: railB.x, y: deckY + 1.16, z: railB.z },
      0.08,
      0.08,
      steel,
    );
    walls.beam(
      { x: railA.x, y: deckY + 0.95, z: railA.z },
      { x: railB.x, y: deckY + 0.95, z: railB.z },
      0.12,
      0.12,
      steel,
    );
  }
  for (const side of [-1, 1]) {
    const a = rotated(-803, 345, pontoonYaw, side * 7.75, -6.6);
    const b = rotated(-803, 345, pontoonYaw, side * 7.75, 6.6);
    body.beam(
      { x: a.x, y: deckY + 1.05, z: a.z },
      { x: b.x, y: deckY + 1.05, z: b.z },
      0.08,
      0.08,
      steel,
    );
    walls.beam(
      { x: a.x, y: deckY + 0.85, z: a.z },
      { x: b.x, y: deckY + 0.85, z: b.z },
      0.11,
      0.11,
      steel,
    );
  }
  // Mooring bollards and low navigation lights at the pontoon.
  for (const [lx, lz] of [
    [-6.2, -5.1],
    [6.2, -5.1],
    [-6.2, 5.1],
    [6.2, 5.1],
  ] as const) {
    const p = rotated(-803, 345, pontoonYaw, lx, lz);
    body.box(p.x, deckY + 0.32, p.z, 0.18, 0.22, 0.18, pontoonYaw, "#263237");
    walls.box(p.x, deckY + 0.32, p.z, 0.18, 0.22, 0.18, pontoonYaw, "#263237");
    lights.box(p.x, deckY + 0.62, p.z, 0.13, 0.08, 0.13, pontoonYaw, "#ffe5ac", 1.1);
  }

  // Warm lamps under the concourse canopy and at the landward threshold.
  for (const z of [270, 282, 294, 306]) {
    lights.box(centreX, deckY + 4.34, z, 0.38, 0.08, 0.38, 0, "#ffe7bb", 1.18);
  }
  for (const x of [-806.5, -795.5]) {
    body.box(x, deckY + 1.5, 258, 0.1, 1.5, 0.1, 0, steel);
    lights.box(x, deckY + 3.12, 258, 0.2, 0.24, 0.2, 0, "#fff0c1", 1.2);
    walls.box(x, deckY + 1.5, 258, 0.1, 1.5, 0.1, 0, steel);
  }

  const bodyGeometry = body.build();
  const lightGeometry = lights.build();
  const wallGeometry = walls.build();
  const deckGeometry = deck.build();
  group.add(
    kitMesh(bodyGeometry, materials.floodlit, "Cais do Sodré terminal"),
    kitMesh(lightGeometry, materials.glow, "Cais do Sodré lamps", false),
  );

  const disposables: { dispose(): void }[] = [];
  const board = new THREE.PlaneGeometry(7.6, 1.05);
  disposables.push(board);
  for (const sign of [
    { text: "CAIS DO SODRÉ", x: centreX, y: deckY + 3.95, z: 259.2, yaw: Math.PI },
    { text: "FERRY", x: centreX, y: deckY + 3.75, z: 309.8, yaw: 0 },
    { text: "SAÍDA", x: centreX, y: deckY + 3.55, z: 263.4, yaw: 0 },
  ]) {
    const material = signMaterial(sign.text, disposables);
    if (!material) continue;
    const mesh = new THREE.Mesh(board, material);
    mesh.position.set(sign.x, sign.y, sign.z);
    mesh.rotation.y = sign.yaw;
    group.add(mesh);
  }

  // Keep the sampler argument meaningful and document the intended small step
  // up from the street where the shore clamps to one metre.
  void terrain;

  return {
    group,
    walls: wallGeometry,
    deck: deckGeometry,
    dispose() {
      for (const geometry of [bodyGeometry, lightGeometry, wallGeometry, deckGeometry]) {
        geometry.dispose();
      }
      for (const disposable of disposables) disposable.dispose();
    },
  };
}
