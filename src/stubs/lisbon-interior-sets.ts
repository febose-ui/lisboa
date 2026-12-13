import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { InteriorKind, ShopKind } from "../gameplay/interiors";
import { RESPRAY_COLOURS } from "../gameplay/garages";

/**
 * Interior sets (R7 C12): closed rooms built far below the city, one draw for
 * the shaded body plus a few tiled panels. Lighting is baked into vertex
 * colours from the room's lamps, so entering adds no scene lights and no
 * shader variants. The player's figure and car are moved onto the set while
 * the street view is hidden.
 */

export interface InteriorSet {
  readonly kind: InteriorKind;
  readonly group: Group;
  readonly camera: { readonly eye: Vector3; readonly look: Vector3 };
  /** Where the player's figure stands. */
  readonly stand: { readonly position: Vector3; readonly heading: number };
  /** Where a car sits (the garage). */
  readonly car?: { readonly position: Vector3; readonly heading: number };
  /** Window light by daylight (0 night, 1 day). */
  setDaylight(daylight: number): void;
  dispose(): void;
}

/** Sets sit 320 m below the Praça, side by side. */
const ORIGIN_Y = -320;
const SET_X: Record<InteriorKind, number> = {
  safehouse: 0,
  cafe: 40,
  garage: 80,
  tasca: 120,
  clothes: 160,
  mechanic: 200,
  news: 240,
};

interface Lamp {
  readonly at: Vector3;
  readonly strength: number;
}

class SetBuilder {
  private readonly parts: BufferGeometry[] = [];
  constructor(private readonly lamps: readonly Lamp[]) {}

  /** A shaded box centred at (x, y, z) in set space; `ry` turns it about Y. */
  box(w: number, h: number, d: number, colour: number, x: number, y: number, z: number, ry = 0) {
    this.add(
      new BoxGeometry(w, h, d),
      colour,
      new Matrix4().makeRotationY(ry).setPosition(x, y, z),
    );
  }

  cylinder(r: number, h: number, colour: number, x: number, y: number, z: number, segments = 14) {
    this.add(new CylinderGeometry(r, r, h, segments), colour, new Matrix4().setPosition(x, y, z));
  }

  sphere(r: number, colour: number, x: number, y: number, z: number, glow = false) {
    this.add(new SphereGeometry(r, 12, 8), colour, new Matrix4().setPosition(x, y, z), glow);
  }

  /** An emissive panel (lamp tube, window light): unshaded. */
  glow(w: number, h: number, d: number, colour: number, x: number, y: number, z: number) {
    this.add(new BoxGeometry(w, h, d), colour, new Matrix4().setPosition(x, y, z), true);
  }

  private add(geometry: BufferGeometry, colour: number, matrix: Matrix4, unlit = false) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.applyMatrix4(matrix);
    g.deleteAttribute("uv");
    const position = g.getAttribute("position");
    const normal = g.getAttribute("normal");
    const base = new Color(colour);
    const colours = new Float32Array(position.count * 3);
    const p = new Vector3();
    const n = new Vector3();
    const toLamp = new Vector3();
    for (let i = 0; i < position.count; i++) {
      let shade = 1;
      if (!unlit) {
        p.fromBufferAttribute(position, i);
        n.fromBufferAttribute(normal, i);
        // Sky-and-floor fill by facing, then each lamp's falloff.
        shade = 0.4 + 0.1 * n.y + 0.05 * Math.abs(n.x);
        for (const lamp of this.lamps) {
          toLamp.subVectors(lamp.at, p);
          const d2 = toLamp.lengthSq();
          const facing = Math.max(0, n.dot(toLamp.normalize()));
          shade += (0.75 * lamp.strength * (0.3 + 0.7 * facing)) / (1 + d2 * 0.12);
        }
        shade = Math.min(1.08, shade);
      }
      colours[i * 3] = base.r * shade;
      colours[i * 3 + 1] = base.g * shade;
      colours[i * 3 + 2] = base.b * shade;
    }
    g.setAttribute("color", new Float32BufferAttribute(colours, 3));
    this.parts.push(g);
  }

  build() {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    merged.computeBoundingSphere();
    return merged;
  }
}

function canvasTexture(width: number, height: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context) draw(context);
  const texture = new CanvasTexture(canvas);
  texture.name = `interior-${width}x${height}`;
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** A blue-and-white azulejo tile, repeated across a panel. */
function azulejoTexture(ink = "#2a5c95", ground = "#eef0ea") {
  return canvasTexture(128, 128, (c) => {
    c.fillStyle = ground;
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = "#c9cdc6";
    c.lineWidth = 3;
    c.strokeRect(1.5, 1.5, 125, 125);
    c.fillStyle = ink;
    c.translate(64, 64);
    for (let turn = 0; turn < 4; turn++) {
      c.rotate(Math.PI / 2);
      c.beginPath();
      c.ellipse(0, -30, 9, 22, 0, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.arc(40, -40, 14, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = "#e7b54a";
    c.beginPath();
    c.arc(0, 0, 10, 0, Math.PI * 2);
    c.fill();
  });
}

function chequerTexture() {
  return canvasTexture(128, 128, (c) => {
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        c.fillStyle = (i + j) % 2 ? "#26292b" : "#e9e6dc";
        c.fillRect(i * 64, j * 64, 64, 64);
      }
  });
}

function panel(
  group: Group,
  texture: CanvasTexture,
  w: number,
  h: number,
  repeat: [number, number],
  shade: number,
  position: [number, number, number],
  rotation: [number, number, number],
) {
  texture.repeat.set(...repeat);
  const material = new MeshBasicMaterial({
    map: texture,
    color: new Color(shade, shade, shade),
    side: DoubleSide,
  });
  const mesh = new Mesh(new PlaneGeometry(w, h), material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  group.add(mesh);
  return mesh;
}

/** Walls, floor and ceiling of a room `w` × `d` × `h`, centred on the origin, floor at 0. */
function room(
  b: SetBuilder,
  w: number,
  d: number,
  h: number,
  wall: number,
  floor: number,
  ceiling: number,
) {
  const t = 0.2;
  b.box(w + 2 * t, t, d + 2 * t, floor, 0, -t / 2, 0);
  b.box(w + 2 * t, t, d + 2 * t, ceiling, 0, h + t / 2, 0);
  b.box(w, h, t, wall, 0, h / 2, -d / 2 - t / 2);
  b.box(w, h, t, wall, 0, h / 2, d / 2 + t / 2);
  b.box(t, h, d, wall, -w / 2 - t / 2, h / 2, 0);
  b.box(t, h, d, wall, w / 2 + t / 2, h / 2, 0);
}

function finish(
  kind: InteriorKind,
  builder: SetBuilder,
  group: Group,
  extras: Mesh[],
  window: Mesh | undefined,
  view: { eye: [number, number, number]; look: [number, number, number] },
  stand: { at: [number, number, number]; heading: number },
  car?: { at: [number, number, number]; heading: number },
): InteriorSet {
  const geometry = builder.build();
  const material = new MeshBasicMaterial({ vertexColors: true });
  group.add(new Mesh(geometry, material));
  const origin = new Vector3(SET_X[kind], ORIGIN_Y, 0);
  group.position.copy(origin);
  group.name = `interior:${kind}`;
  const day = new Color(0xdfeefa);
  const night = new Color(0x1b2638);
  return {
    kind,
    group,
    camera: {
      eye: new Vector3(...view.eye).add(origin),
      look: new Vector3(...view.look).add(origin),
    },
    stand: { position: new Vector3(...stand.at).add(origin), heading: stand.heading },
    ...(car ? { car: { position: new Vector3(...car.at).add(origin), heading: car.heading } } : {}),
    setDaylight(daylight) {
      if (window)
        (window.material as MeshBasicMaterial).color.lerpColors(night, day, Math.min(1, daylight));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      for (const mesh of extras) {
        mesh.geometry.dispose();
        const m = mesh.material as MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
      }
      group.removeFromParent();
    },
  };
}

function windowPane(group: Group, w: number, h: number, at: [number, number, number], ry: number) {
  const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: 0xdfeefa }));
  mesh.position.set(...at);
  mesh.rotation.y = ry;
  group.add(mesh);
  return mesh;
}

/** Inês's flat in Mouraria: bed, table, wardrobe, a tiled dado and a shuttered window. */
function safehouse(): InteriorSet {
  const W = 5.4;
  const D = 4.2;
  const H = 2.9;
  const lamp = { at: new Vector3(0.9, 1.25, -0.9), strength: 1.1 };
  const b = new SetBuilder([lamp, { at: new Vector3(0, 2.6, 0), strength: 0.35 }]);
  const group = new Group();
  room(b, W, D, H, 0xe8dfcb, 0x7a5233, 0xf1ece0);
  for (let i = -2; i <= 2; i++) b.box(0.02, 0.012, D, 0x5e3d24, i * 1.05, 0.005, 0);
  b.box(W, 0.12, 0.08, 0x8a6a4a, 0, H - 0.25, -D / 2 + 0.04);
  // Bed against the back wall, left.
  b.box(1.5, 0.32, 2.05, 0x5b3a22, -1.6, 0.22, -0.95);
  b.box(1.42, 0.2, 1.95, 0xf3efe6, -1.6, 0.47, -0.95);
  b.box(1.44, 0.08, 1.2, 0x2f5d7a, -1.6, 0.6, -0.55);
  b.box(0.6, 0.14, 0.38, 0xfaf7ef, -1.9, 0.62, -1.75);
  b.box(0.6, 0.14, 0.38, 0xfaf7ef, -1.28, 0.62, -1.75);
  b.box(1.56, 0.9, 0.08, 0x5b3a22, -1.6, 0.6, -1.98);
  // Table, two chairs and a lamp.
  b.box(1.1, 0.05, 0.75, 0x8b5e3a, 0.9, 0.76, -0.9);
  for (const [x, z] of [
    [0.4, -1.2],
    [1.4, -1.2],
    [0.4, -0.6],
    [1.4, -0.6],
  ] as const)
    b.box(0.05, 0.74, 0.05, 0x6a4529, x, 0.37, z);
  for (const x of [0.55, 1.25]) {
    b.box(0.42, 0.04, 0.42, 0x6a4529, x, 0.46, -0.25);
    b.box(0.42, 0.5, 0.04, 0x6a4529, x, 0.72, -0.05);
  }
  b.cylinder(0.08, 0.3, 0x3b3f42, 1.15, 0.93, -1.05, 10);
  b.sphere(0.12, 0xffe2a6, 1.15, 1.16, -1.05, true);
  b.box(0.4, 0.02, 0.28, 0xe9dfc5, 0.7, 0.8, -0.85, 0.3);
  // Wardrobe on the right wall, a radio, a crate of photographs.
  b.box(0.6, 2.05, 1.2, 0x6b4a2e, W / 2 - 0.32, 1.03, 0.9);
  b.box(0.02, 1.9, 0.02, 0x3f2a18, W / 2 - 0.62, 1.03, 0.9);
  b.box(0.34, 0.2, 0.16, 0x7d2f2a, 0.6, 0.88, -1.15);
  b.box(0.5, 0.32, 0.4, 0xa27c4f, -0.4, 0.16, 1.4);
  // Window on the right wall with shutters.
  b.box(0.12, 1.5, 1.25, 0xf4efe4, W / 2 - 0.02, 1.55, -0.9);
  b.box(0.06, 1.42, 0.06, 0x3c6b4a, W / 2 - 0.08, 1.55, -0.9);
  b.box(0.08, 1.4, 0.5, 0x3c6b4a, W / 2 - 0.1, 1.55, -1.72, 0.5);
  b.box(0.08, 1.4, 0.5, 0x3c6b4a, W / 2 - 0.1, 1.55, -0.08, -0.5);
  const pane = windowPane(group, 1.1, 1.34, [W / 2 - 0.09, 1.55, -0.9], -Math.PI / 2);
  // Door frame on the front wall.
  b.box(1.0, 2.1, 0.06, 0x3c6b4a, -0.6, 1.05, D / 2 - 0.03);
  const tiles = panel(
    group,
    azulejoTexture(),
    W,
    1.1,
    [W / 0.42, 1.1 / 0.42],
    0.82,
    [0, 0.55, -D / 2 + 0.005],
    [0, 0, 0],
  );
  const sideTiles = panel(
    group,
    azulejoTexture(),
    D,
    1.1,
    [D / 0.42, 1.1 / 0.42],
    0.72,
    [-W / 2 + 0.005, 0.55, 0],
    [0, Math.PI / 2, 0],
  );
  return finish(
    "safehouse",
    b,
    group,
    [tiles, sideTiles, pane],
    pane,
    { eye: [-2.3, 2.15, 1.85], look: [0.5, 0.85, -1.0] },
    { at: [0.35, 0, 0.1], heading: 2.4 },
  );
}

/** Café Ribeira Velha: marble counter, espresso machine, pastry case and three tables. */
function cafe(): InteriorSet {
  const W = 7;
  const D = 5;
  const H = 3.2;
  const b = new SetBuilder([
    { at: new Vector3(-1.6, 2.6, 0.2), strength: 0.7 },
    { at: new Vector3(1.6, 2.6, 0.2), strength: 0.7 },
    { at: new Vector3(0, 2.2, -1.6), strength: 0.6 },
  ]);
  const group = new Group();
  room(b, W, D, H, 0xefe6d2, 0xd9d4c8, 0xf5f0e6);
  b.box(W, 0.14, 0.1, 0x9a7a4c, 0, H - 0.3, -D / 2 + 0.05);
  // Counter along the back.
  b.box(4.6, 1.02, 0.7, 0x5e3b23, -0.4, 0.51, -1.75);
  b.box(4.7, 0.05, 0.78, 0xe8e4dc, -0.4, 1.045, -1.75);
  // Espresso machine.
  b.box(0.75, 0.48, 0.5, 0xb9bec2, -1.7, 1.31, -1.85);
  b.box(0.75, 0.06, 0.5, 0x8b1d1d, -1.7, 1.58, -1.85);
  b.cylinder(0.04, 0.12, 0x2b2e30, -1.9, 1.06 + 0.12, -1.55, 8);
  b.cylinder(0.04, 0.12, 0x2b2e30, -1.5, 1.06 + 0.12, -1.55, 8);
  // Pastry case with nata tarts.
  b.box(1.3, 0.04, 0.6, 0xe8e4dc, 0.9, 1.07, -1.72);
  b.glow(1.3, 0.36, 0.02, 0xd7ecf0, 0.9, 1.27, -1.42);
  for (let i = 0; i < 5; i++)
    for (let j = 0; j < 2; j++)
      b.cylinder(0.07, 0.04, 0xe0a33b, 0.45 + i * 0.22, 1.11, -1.85 + j * 0.2, 10);
  // Shelves with bottles and cups behind the counter.
  for (const y of [1.55, 1.95]) b.box(4.2, 0.04, 0.26, 0x5e3b23, -0.4, y, -D / 2 + 0.14);
  for (let i = 0; i < 12; i++)
    b.cylinder(
      0.04,
      0.26,
      [0x2f5d50, 0x7a2e2a, 0xc9b27c][i % 3]!,
      -2.3 + i * 0.34,
      2.1,
      -D / 2 + 0.14,
      8,
    );
  for (let i = 0; i < 8; i++)
    b.cylinder(0.05, 0.07, 0xf6f3ec, -2.1 + i * 0.3, 1.6, -D / 2 + 0.14, 8);
  // Three marble tables with bentwood chairs.
  for (const [x, z] of [
    [-2.2, 0.9],
    [0, 1.3],
    [2.2, 0.7],
  ] as const) {
    b.cylinder(0.36, 0.04, 0xeeeae2, x, 0.74, z);
    b.cylinder(0.04, 0.72, 0x2b2e30, x, 0.37, z, 8);
    b.cylinder(0.22, 0.03, 0x2b2e30, x, 0.02, z, 10);
    for (const side of [-1, 1]) {
      b.box(0.38, 0.04, 0.38, 0x4a2e1b, x + side * 0.6, 0.46, z);
      b.box(0.04, 0.46, 0.38, 0x4a2e1b, x + side * 0.79, 0.7, z);
    }
    b.cylinder(0.04, 0.06, 0xf6f3ec, x + 0.1, 0.79, z);
  }
  // Pendant lamps.
  for (const x of [-1.6, 1.6]) {
    b.cylinder(0.01, 0.6, 0x222222, x, H - 0.3, 0.2, 6);
    b.sphere(0.16, 0xffe6b0, x, H - 0.66, 0.2, true);
  }
  // Shop window and glazed door on the front wall, onto the arcade.
  b.box(2.8, 0.5, 0.12, 0x5e3b23, 1.6, 0.25, D / 2 - 0.06);
  b.box(2.8, 0.1, 0.12, 0x5e3b23, 1.6, 2.6, D / 2 - 0.06);
  b.box(1.0, 2.35, 0.08, 0x5e3b23, -1.4, 1.18, D / 2 - 0.04);
  const pane = windowPane(group, 2.7, 2.05, [1.6, 1.55, D / 2 - 0.13], Math.PI);
  const floor = panel(
    group,
    chequerTexture(),
    W,
    D,
    [W / 0.8, D / 0.8],
    0.86,
    [0, 0.006, 0],
    [-Math.PI / 2, 0, 0],
  );
  const tiles = panel(
    group,
    azulejoTexture("#2b5f8f"),
    W,
    1.35,
    [W / 0.4, 1.35 / 0.4],
    0.8,
    [0, H - 0.98, -D / 2 + 0.005],
    [0, 0, 0],
  );
  return finish(
    "cafe",
    b,
    group,
    [pane, floor, tiles],
    pane,
    { eye: [2.6, 1.8, 2.1], look: [-0.9, 1.0, -1.4] },
    { at: [-0.3, 0, -0.85], heading: 0 },
  );
}

/** The repaint bay: roller door, workbench, paint shelves and the spray booth sheets. */
function garage(): InteriorSet {
  const W = 9;
  const D = 6.6;
  const H = 4.4;
  const b = new SetBuilder([
    { at: new Vector3(-1.5, 4.0, 0), strength: 0.75 },
    { at: new Vector3(1.8, 4.0, 0), strength: 0.75 },
  ]);
  const group = new Group();
  room(b, W, D, H, 0x8f8a82, 0x7d7b77, 0x5f6164);
  b.box(W, 1.2, 0.04, 0x7d3a2c, 0, 0.6, -D / 2 + 0.02);
  b.box(0.04, 1.2, D, 0x7d3a2c, -W / 2 + 0.02, 0.6, 0);
  // Oil stains on the slab.
  for (const [x, z, r] of [
    [0.3, 0.4, 0.5],
    [-1.4, -0.6, 0.35],
    [1.9, 1.1, 0.3],
  ] as const)
    b.cylinder(r, 0.01, 0x4f4d4a, x, 0.006, z, 16);
  // Roller door from inside, on the front wall.
  b.box(3.8, 3.4, 0.06, 0x2f3d4c, 0, 1.7, D / 2 - 0.03);
  for (let i = 0; i < 13; i++) b.box(3.8, 0.03, 0.08, 0x23303c, 0, 0.2 + i * 0.25, D / 2 - 0.06);
  b.box(4.1, 0.3, 0.4, 0x3a4044, 0, 3.55, D / 2 - 0.2);
  // Strip lights.
  for (const x of [-1.5, 1.8]) b.glow(0.18, 0.06, 2.6, 0xf4f8ff, x, H - 0.1, 0);
  // Workbench and tools on the left wall.
  b.box(0.8, 0.9, 2.6, 0x6b5539, -W / 2 + 0.45, 0.45, -1.4);
  b.box(0.06, 1.2, 2.6, 0x9aa1a6, -W / 2 + 0.05, 1.7, -1.4);
  for (let i = 0; i < 6; i++)
    b.box(0.08, 0.32, 0.05, 0x2c2f31, -W / 2 + 0.12, 1.75, -2.4 + i * 0.4);
  b.box(0.5, 0.6, 0.5, 0x4a6b8a, -W / 2 + 0.45, 1.2, -0.4);
  // Paint shelves on the back wall, cans in the repaint colours.
  for (const y of [0.9, 1.6, 2.3]) b.box(3.6, 0.05, 0.4, 0x5e5f60, 1.6, y, -D / 2 + 0.22);
  RESPRAY_COLOURS.forEach((colour, i) => {
    for (const y of [0.9, 1.6, 2.3])
      b.cylinder(0.11, 0.26, colour, 0.1 + i * 0.42, y + 0.16, -D / 2 + 0.22, 10);
  });
  // Spray booth sheets on the right and a compressor; stacked tyres.
  for (let i = 0; i < 4; i++)
    b.box(0.03, 3.2, 1.4, 0xc7cdd1, W / 2 - 0.6, 1.9, -2.3 + i * 1.5, 0.06 * (i % 2 ? 1 : -1));
  b.box(0.9, 0.7, 0.6, 0xb8362c, W / 2 - 1.3, 0.35, 2.4);
  for (let i = 0; i < 4; i++)
    b.cylinder(0.34, 0.2, 0x1e1f20, -W / 2 + 0.6, 0.1 + i * 0.21, 2.2, 16);
  return finish(
    "garage",
    b,
    group,
    [],
    undefined,
    { eye: [3.4, 2.7, 2.6], look: [-0.6, 0.7, -0.6] },
    { at: [2.1, 0, 0.9], heading: 2.2 },
    { at: [-0.4, 0, 0], heading: Math.PI / 2 },
  );
}

/** Four narrow shop bays. Each room uses one baked mesh. */
function shop(kind: ShopKind) {
  const b = new SetBuilder([
    { at: new Vector3(1.7, 2.7, 0.5), strength: 0.85 },
    { at: new Vector3(-1.6, 2.75, -1.2), strength: 0.8 },
  ]);
  const group = new Group();
  const accent = { clothes: 0x286b75, news: 0x36517e, mechanic: 0x3e484f, tasca: 0x8c412c }[kind];
  const timber = 0x875338,
    cream = 0xead8ac;
  room(b, 7, 5.2, 3.35, 0xf5ebd3, 0x92725c, 0xf4eee2);
  b.box(7, 1.14, 0.12, accent, 0, 0.57, -2.53);
  b.box(7, 0.09, 0.19, timber, 0, 1.15, -2.49);
  for (const x of [-2, 0, 2]) {
    b.cylinder(0.025, 0.55, 0x37291d, x, 3.07, -0.9);
    b.cylinder(0.27, 0.18, accent, x, 2.8, -0.9);
    b.sphere(0.102, 0xffde9d, x, 2.68, -0.9, true);
  }
  for (let i = 0; i < 20; i++) b.box(0.015, 0.006, 5.19, 0x705038, -3.35 + i * 0.35, 0, 0);
  b.box(3.2, 0.98, 0.69, accent, -1.2, 0.49, -0.91);
  b.box(3.32, 0.08, 0.8, cream, -1.2, 1.01, -0.91);
  for (let i = 0; i < 8; i++) b.box(0.05, 0.91, 0.04, timber, -2.6 + i * 0.4, 0.47, -0.55);
  b.box(0.36, 0.24, 0.31, 0x232e36, -2.36, 1.16, -0.95);
  for (const y of [1.32, 1.98]) {
    b.box(3.5, 0.07, 0.45, timber, -1.12, y, -2.32);
    for (let i = 0; i < 12; i++) {
      const colour = [0x3c725a, 0xc58a44, 0x863724, 0x33475e, 0xe5d6b7][
        (i * 7 + Math.round(y * 3)) % 5
      ]!;
      const x = -2.68 + 0.28 * i;
      if (kind === "tasca") {
        b.cylinder(0.064, 0.27, colour, x, y + 0.17, -2.25, 8);
        b.cylinder(0.027, 0.12, colour, x, y + 0.36, -2.25, 8);
        b.cylinder(0.066, 0.09, cream, x, y + 0.16, -2.25, 8);
      } else if (kind === "mechanic") {
        b.box(0.21, 0.32, 0.28, colour, x, y + 0.19, -2.25);
        b.box(0.1, 0.045, 0.12, 0x142331, x, y + 0.37, -2.25);
      } else {
        b.box(0.245, 0.32, 0.13, colour, x, y + 0.19, -2.25);
        b.box(0.19, 0.035, 0.01, cream, x, y + 0.275, -2.18);
        b.box(0.135, 0.115, 0.01, 0xd4be9e, x, y + 0.16, -2.18);
      }
    }
  }
  if (kind === "mechanic") {
    for (let n = 0; n < 5; n++) b.cylinder(0.39, 0.2, 0x252326, 1.65, n * 0.21 + 0.1, -0.77, 20);
    b.box(1.82, 1.1, 0.68, 0x983229, 1.88, 0.55, -2.1);
    for (let i = 0; i < 5; i++) b.box(1.61, 0.045, 0.07, cream, 1.88, 0.21 + 0.18 * i, -1.73);
  } else if (kind === "clothes") {
    for (const x of [1.1, 2.85]) b.cylinder(0.033, 2, 0x212321, x, 1, -1.38);
    b.box(1.84, 0.045, 0.05, 0x23231f, 1.98, 2, -1.38);
    [0x964235, 0x187882, 0xdba046, 0x2d3f72, 0x8e4533, 0xd8d1b3].forEach((colour, i) => {
      const x = 1.23 + i * 0.292;
      b.box(0.21, 0.77, 0.48, colour, x, 1.48, -1.38);
      b.box(0.12, 0.15, 0.23, cream, x, 1.89, -1.38);
      b.box(0.23, 0.48, 0.13, colour, x, 1.53, -1.105);
    });
  } else if (kind === "news") {
    for (let j = 0; j < 3; j++) {
      b.box(1.87, 0.08, 0.33, timber, 1.94, 0.39 + j * 0.51, -1 - j * 0.28);
      for (let i = 0; i < 4; i++) {
        const x = 1.3 + i * 0.42;
        b.box(0.395, 0.49, 0.068, cream, x, 0.669 + j * 0.51, -1 - j * 0.28);
        b.box(0.35, 0.07, 0.01, i % 2 ? accent : 0xb2492f, x, 0.84 + j * 0.51, -0.962 - j * 0.28);
        b.box(0.27, 0.19, 0.01, 0x58788b, x, 0.66 + j * 0.51, -0.962 - j * 0.28);
      }
    }
  } else {
    for (const x of [1.62, -2.25]) {
      b.cylinder(0.07, 0.76, timber, x, 0.38, 0.72);
      b.cylinder(0.61, 0.07, cream, x, 0.79, 0.72, 24);
      b.cylinder(0.11, 0.18, 0xc56948, x, 0.915, 0.72);
      b.sphere(0.155, 0x658047, x, 1.1, 0.72);
      for (const side of [-1, 1]) {
        b.cylinder(0.08, 0.47, timber, x + side * 0.78, 0.24, 0.72);
        b.cylinder(0.23, 0.09, accent, x + side * 0.78, 0.49, 0.72);
      }
    }
  }
  return finish(
    kind,
    b,
    group,
    [],
    undefined,
    { eye: [2.88, 2.28, 2.41], look: [-0.55, 1.18, -0.82] },
    { at: [-0.54, 0, 0.1], heading: 0.55 },
  );
}
const BUILDERS: Record<InteriorKind, () => InteriorSet> = {
  safehouse,
  cafe,
  garage,
  tasca: () => shop("tasca"),
  clothes: () => shop("clothes"),
  mechanic: () => shop("mechanic"),
  news: () => shop("news"),
};

/** Builds a set on first use and keeps it for later visits. */
export function createInteriorSets(parent: Group | { add(group: Group): unknown }) {
  const built = new Map<InteriorKind, InteriorSet>();
  return {
    get(kind: InteriorKind) {
      let set = built.get(kind);
      if (!set) {
        set = BUILDERS[kind]();
        set.group.visible = false;
        parent.add(set.group);
        built.set(kind, set);
      }
      return set;
    },
    dispose() {
      for (const set of built.values()) set.dispose();
      built.clear();
    },
  };
}
