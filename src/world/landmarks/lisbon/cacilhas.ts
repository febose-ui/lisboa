import { makeCanvasTexture } from "../../../rendering/texture-factory";
import * as THREE from "three";
import type { GeoArea, TerrainSampler } from "../../../contracts";
import lines from "../../../transit/lisbon/lines.json";
import { clipRingToBounds } from "../../env/water";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";

const terminal = lines.terminals.cacilhas;
const centre = -985;
const opening = 7;

/** Cut the concourse before rendering, collision, routing and radar see the footprint.
 * Both tile fragments retain the original exterior edges on either side. */
export function openCacilhas(area: GeoArea): GeoArea[] {
  if (area.id !== terminal.source || area.footprint.holes.length) return [area];
  const xs = area.footprint.outer.map((p) => p.x);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  if (maxX <= centre - opening || minX >= centre + opening) return [area];
  return [
    { minX, maxX: centre - opening, side: "west" },
    { minX: centre + opening, maxX, side: "east" },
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
      : [{ ...area, id: area.id + ":" + side, footprint: { outer, holes: [] } }];
  });
}

const blue = "#165166",
  dark = "#193b43",
  cream = "#f4e3bf",
  pale = "#e7d8b8",
  tile = "#196e81",
  timber = "#995a32";

function nameBoards(group: THREE.Group) {
  if (typeof document === "undefined") return;
  const disposables: { dispose(): void }[] = [];
  const makeBoard = (text: string) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 144;
    const c = canvas.getContext("2d")!;
    c.fillStyle = blue;
    c.fillRect(0, 0, 1024, 144);
    c.fillStyle = c.strokeStyle = cream;
    c.lineWidth = 4;
    c.strokeRect(7, 7, 1010, 130);
    c.font = `bold ${text.length > 7 ? 88 : 100}px Georgia, serif`;
    c.textAlign = "center";
    c.fillText(text, 512, 107, 806);
    if (text === "CACILHAS") {
      for (const x of [65, 959]) {
        c.beginPath();
        c.moveTo(x, 43);
        c.lineTo(x + 21, 72);
        c.lineTo(x, 101);
        c.lineTo(x - 21, 72);
        c.closePath();
        c.fill();
      }
    }
    const map = makeCanvasTexture({ name: `cacilhas-nameboard`, role: "color" }, canvas);
    const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    disposables.push(material, map);
    return material;
  };
  const board = new THREE.PlaneGeometry(7.36, 1.035);
  disposables.push(board);
  const materials = new Map<string, THREE.MeshBasicMaterial>();
  const materialFor = (text: string) => {
    let material = materials.get(text);
    if (!material) materials.set(text, (material = makeBoard(text)));
    return material;
  };
  // Exterior nameboards face the water and the street. Interior boards give
  // passengers a destination in both directions instead of blank backing.
  for (const sign of [
    { text: "CACILHAS", z: 2152.81, yaw: Math.PI },
    { text: "FERRY", z: 2153.19, yaw: 0 },
    { text: "SAÍDA", z: 2169.81, yaw: Math.PI },
    { text: "CACILHAS", z: 2170.19, yaw: 0 },
  ]) {
    const mesh = new THREE.Mesh(board, materialFor(sign.text));
    mesh.position.set(centre, 5.97, sign.z);
    mesh.rotation.y = sign.yaw;
    group.add(mesh);
  }
  return () => {
    for (const disposable of disposables) disposable.dispose();
  };
}

export function buildCacilhas(terrain: TerrainSampler, materials: KitMaterials) {
  const group = new THREE.Group();
  group.name = "Terminal Fluvial de Cacilhas";
  const stone = new MeshKit(),
    lights = new MeshKit(),
    walls = new MeshKit(),
    deck = new MeshKit();
  const floor = (x: number, z: number) => Math.max(1, terrain.getHeightAt(x, z) ?? 1) + 0.04;
  // Conform the concourse to the slight rise from the water to the pavement.
  // A continuous surface below the inlaid pavers also serves as the walkable deck.
  const corner = (x: number, z: number, dy = 0) => ({ x, y: floor(x, z) + dy, z });
  for (let z = 2138; z < 2173; z++) {
    const radius = z < 2155 ? 15 : 7;
    for (let x = centre - radius; x < centre + radius; x++) {
      const corners = [
        corner(x, z),
        corner(x, z + 1),
        corner(x + 1, z + 1),
        corner(x + 1, z),
      ] as const;
      deck.quad(...corners, cream);
      stone.quad(...corners, "#948772");
      const strip = Math.abs(x + 0.5 - centre) === 3.5;
      const colour = strip ? (z % 2 === 0 ? tile : dark) : (x + 3 * z) % 5 === 0 ? "#d4c6a9" : pale;
      stone.quad(
        corner(x + 0.01, z + 0.01, 0.009),
        corner(x + 0.01, z + 0.99, 0.009),
        corner(x + 0.99, z + 0.99, 0.009),
        corner(x + 0.99, z + 0.01, 0.009),
        colour,
      );
    }
  }
  stone.box(centre, 0.54, 2146.5, 15, 0.49, 8.5, 0, "#958f82");
  stone.box(centre, 0.9, 2138, 15, 0.13, 0.16, 0, cream);
  for (let x = centre - 14; x <= centre + 14; x += 2) {
    stone.box(x, 0.55, 2137.8, 0.12, 0.48, 0.12, 0, dark);
    if (Math.abs(x - centre) < 3) continue;
    stone.box(x, 1.64, 2138.15, 0.048, 0.6, 0.048, 0, dark);
    if (Math.abs(x - centre) < 14 && x !== centre - 4)
      for (const h of [1.56, 2.18]) stone.box(x + 1, h, 2138.15, 1, 0.038, 0.038, 0, blue);
  }
  for (const dx of [-9, 9]) walls.box(centre + dx, 1.64, 2138.15, 5, 0.65, 0.1, 0, dark);

  // Iron and timber hall. Keep the centre line unobstructed for passengers.
  for (const side of [-1, 1]) {
    const edge = centre + side * 14;
    for (let z = 2140; z <= 2146; z += 2) {
      stone.box(edge, 1.64, z, 0.048, 0.6, 0.048, 0, dark);
      for (const h of [1.56, 2.18]) stone.box(edge, h, z - 1, 0.038, 0.038, 1, 0, blue);
    }
    walls.box(edge, 1.64, 2142, 0.1, 0.65, 4, 0, dark);
    // Standpipes and a segmented life ring hang on the seaward railing.
    const mooring = centre + side * 3.1;
    stone.box(mooring, 1.22, 2138.62, 0.15, 0.21, 0.15, 0, dark);
    stone.box(mooring, 1.43, 2138.62, 0.27, 0.055, 0.18, 0, "#ca8637");
    walls.box(mooring, 1.26, 2138.62, 0.2, 0.24, 0.18, 0, dark);
    function ringPoint(i: number) {
      const theta = (i * Math.PI) / 12;
      return {
        x: centre + side * 7 + 0.43 * Math.cos(theta),
        y: 1.75 + 0.43 * Math.sin(theta),
        z: 2138.04,
      };
    }
    for (let i = 0; i < 24; i++)
      stone.beam(ringPoint(i), ringPoint(i + 1), 0.115, 0.12, i % 6 < 2 ? cream : "#f45d2a");
    const x = centre + side * 6.45;
    for (const z of [2153.5, 2159, 2164, 2169.5]) {
      stone.box(x, 3.42, z, 0.16, 2.47, 0.16, 0, blue);
      stone.box(x, 1.66, z, 0.3, 0.68, 0.3, 0, cream);
      stone.box(x, 2.32, z, 0.34, 0.075, 0.34, 0, tile);
      stone.box(x, 5.16, z, 0.3, 0.105, 0.3, 0, cream);
      walls.box(x, 3.35, z, 0.29, 2.5, 0.29, 0, dark);
      stone.beam({ x, y: 3.88, z }, { x: x - side * 1.6, y: 5.25, z }, 0.12, 0.13, blue);
      stone.beam({ x, y: 5.36, z }, { x: centre, y: 7.39, z }, 0.17, 0.23, dark);
    }
    const end = centre + side * 7.5;
    stone.quad(
      { x: end, y: 5.14, z: 2152.6 },
      { x: centre, y: 7.51, z: 2152.6 },
      { x: centre, y: 7.51, z: 2170.4 },
      { x: end, y: 5.14, z: 2170.4 },
      side < 0 ? "#ae6043" : "#984a32",
    );
    for (let r = 1; r <= 16; r++) {
      const t = r / 16;
      stone.box(centre + side * 7.5 * t, 7.53 - 2.37 * t, 2161.5, 0.052, 0.045, 8.94, 0, "#c47750");
    }
    stone.box(x, 5.12, 2161.5, 0.14, 0.18, 8.9, 0, dark);
    for (const z of [2155.6, 2161.5, 2167.4]) {
      const tx = centre + side * 5;
      stone.box(tx, 5.22, z, 0.42, 0.12, 0.42, 0, dark);
      lights.box(tx, 5.05, z, 0.31, 0.095, 0.31, 0, "#ffe7bb");
    }
    // A timber bench and a tiled waiting wall inside each wing.
    const bx = centre + side * 5.77;
    stone.box(x, 2.61, 2161.6, 0.15, 1.36, 2.35, 0, cream);
    for (let i = 0; i < 18; i++)
      for (let j = 0; j < 4; j++)
        stone.box(
          x - side * 0.16,
          1.59 + j * 0.25,
          2159.48 + i * 0.25,
          0.025,
          0.115,
          0.115,
          0,
          (i + j) % 2 === 0 ? blue : tile,
        );
    for (let i = 0; i < 5; i++) {
      stone.box(bx + (i - 2) * 0.12, 1.81, 2161.6, 0.052, 0.042, 1.83, 0, timber);
      stone.box(bx + side * 0.31, 1.96 + i * 0.118, 2161.6, 0.046, 0.048, 1.83, 0, timber);
    }
    for (const z of [2160.2, 2163]) stone.box(bx, 1.56, z, 0.26, 0.24, 0.055, 0, dark);
    walls.box(bx + side * 0.28, 2.05, 2161.6, 0.62, 0.9, 2.32, 0, dark);

    // Low lanterns on the quay leave the walking route and camera clear.
    for (const z of [2146, 2152]) {
      const lx = centre + side * 10;
      stone.box(lx, 2.54, z, 0.075, 1.55, 0.075, 0, dark);
      stone.box(lx, 1.39, z, 0.17, 0.42, 0.17, 0, blue, 0.65);
      lights.box(lx, 4.27, z, 0.21, 0.34, 0.21, 0, "#fff0c1", 1.24);
      stone.box(lx, 4.68, z, 0.34, 0.12, 0.34, 0, dark, 0.31);
      walls.box(lx, 2.57, z, 0.16, 1.55, 0.16, 0, dark);
    }
  }
  for (const z of [2153, 2170]) {
    stone.tri(centre - 7.5, 5.14, z, centre, 7.51, z, centre + 7.5, 5.14, z, cream);
    stone.box(centre, 5.21, z, 7.52, 0.12, 0.13, 0, blue);
    stone.box(centre, 5.97, z, 3.83, 0.58, 0.17, 0, dark);
    for (const dx of [-7.5, 7.5])
      stone.beam({ x: centre + dx, y: 5.17, z }, { x: centre, y: 7.54, z }, 0.28, 0.15, blue);
  }
  const body = stone.build(),
    bulbs = lights.build(),
    collision = walls.build(),
    platform = deck.build();
  group.add(
    kitMesh(body, materials.floodlit, "Cacilhas hall"),
    kitMesh(bulbs, materials.glow, "Cacilhas lamps", false),
  );
  const release = nameBoards(group);
  return {
    group,
    walls: collision,
    deck: platform,
    dispose() {
      for (const geometry of [body, bulbs, collision, platform]) geometry.dispose();
      release?.();
    },
  };
}
