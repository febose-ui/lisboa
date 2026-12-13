import {
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  Color,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ChunkStreamer, RoadEdge, TerrainSampler, Vec2, WorldChunk } from "../contracts";
import { GARAGE_ANCHORS, type Garage } from "../gameplay/garages";

/**
 * The repaint garages in the streamed city (R7 C10). Each is an invented
 * business with an anchor near a real street; once its tile streams in, the
 * door is fitted to the nearest building face that looks onto a drivable
 * street, so it sits on the façade wherever the data puts it.
 */

export interface GarageSite {
  readonly id: string;
  readonly name: string;
  readonly anchor: Vec2;
  readonly costEur: number;
}

/** Invented names; anchors on side streets off the main chase routes. */
export const GARAGE_SITES: readonly GarageSite[] = [
  {
    id: "oficina-alfama",
    name: "Oficina do Chafariz",
    anchor: GARAGE_ANCHORS["oficina-alfama"],
    costEur: 150,
  },
  {
    id: "oficina-santos",
    name: "Garagem Boa Hora",
    anchor: GARAGE_ANCHORS["oficina-santos"],
    costEur: 150,
  },
  {
    id: "oficina-mouraria",
    name: "Pinturas Martim",
    anchor: GARAGE_ANCHORS["oficina-mouraria"],
    costEur: 150,
  },
];

const DRIVABLE = new Set([
  "primary",
  "secondary",
  "tertiary",
  "residential",
  "unclassified",
  "living_street",
  "service",
]);
const DOOR_WIDTH_M = 3.4;

function distanceToEdge(point: Vec2, edge: RoadEdge) {
  let best = Infinity;
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1]!;
    const b = edge.points[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = dx * dx + dz * dz;
    const t = length
      ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.z - a.z) * dz) / length))
      : 0;
    best = Math.min(best, Math.hypot(point.x - a.x - dx * t, point.z - a.z - dz * t));
  }
  return best;
}

function signedArea(ring: readonly Vec2[]) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

export interface FacadeFit {
  /** Doorway centre, half a metre out from the wall. */
  readonly door: Vec2;
  /** Facing out of the door, towards the street. */
  readonly heading: number;
  /** A spot on the near side of the street in front of the door. */
  readonly bay: Vec2;
}

export interface FacadeOptions {
  /** Road classes the door may face. */
  readonly classes?: ReadonlySet<string>;
  /** Shortest wall that fits the door, metres. */
  readonly minWall?: number;
  /** Search radius around the anchor, metres. */
  readonly radius?: number;
}

/**
 * A doorway on the building wall nearest `anchor` (within `radius`) that is
 * long enough for the door and faces a street of `classes` 3–14 m in front of
 * it. Undefined until such a wall is loaded. Shared by the repaint garages
 * and the enterable places (R7 C12).
 */
export function fitFacade(
  anchor: Vec2,
  chunks: Iterable<WorldChunk>,
  { classes = DRIVABLE, minWall = DOOR_WIDTH_M + 1.2, radius = 90 }: FacadeOptions = {},
): FacadeFit | undefined {
  const all = [...chunks];
  const roads = all.flatMap((chunk) =>
    chunk.roads.filter((edge) => classes.has(edge.class) && !edge.tunnel && !edge.bridge),
  );
  let best: { score: number; fit: FacadeFit } | undefined;
  for (const chunk of all) {
    for (const building of chunk.buildings) {
      const ring = building.footprint.outer;
      if (ring.length < 3) continue;
      // Outward normal: right of travel for a counter-clockwise ring in X/Z.
      const ccw = signedArea(ring) > 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < minWall) continue;
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        const anchorDistance = Math.hypot(mid.x - anchor.x, mid.z - anchor.z);
        if (anchorDistance > radius) continue;
        const tx = (b.x - a.x) / length;
        const tz = (b.z - a.z) / length;
        const nx = ccw ? tz : -tz;
        const nz = ccw ? -tx : tx;
        const front = { x: mid.x + nx * 4, z: mid.z + nz * 4 };
        let street = Infinity;
        for (const edge of roads) street = Math.min(street, distanceToEdge(front, edge));
        if (street > 10) continue;
        // The street must be in front of the wall, not behind it.
        const back = { x: mid.x - nx * 4, z: mid.z - nz * 4 };
        let behind = Infinity;
        for (const edge of roads) behind = Math.min(behind, distanceToEdge(back, edge));
        if (behind < street) continue;
        const score = anchorDistance + street * 2;
        if (best && score >= best.score) continue;
        // The near lane: the street centre lies about `4 + street` m out.
        const bayOut = Math.max(2.5, Math.min(10, 4 + street - 2));
        best = {
          score,
          fit: {
            door: { x: mid.x + nx * 0.5, z: mid.z + nz * 0.5 },
            heading: Math.atan2(-nx, -nz),
            bay: { x: mid.x + nx * bayOut, z: mid.z + nz * bayOut },
          },
        };
      }
    }
  }
  return best?.fit;
}

/** The roller door for `site`, facing a drivable street. */
export function fitGarageDoor(site: GarageSite, chunks: Iterable<WorldChunk>): Garage | undefined {
  const fit = fitFacade(site.anchor, chunks);
  return fit && { id: site.id, name: site.name, costEur: site.costEur, ...fit };
}

function painted(geometry: BufferGeometry, colour: number, matrix: Matrix4) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.applyMatrix4(matrix);
  const c = new Color(colour);
  const count = g.getAttribute("position").count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new Float32BufferAttribute(colours, 3));
  g.deleteAttribute("uv");
  return g;
}

const at = (x: number, y: number, z: number, rx = 0) =>
  new Matrix4().makeRotationFromEuler(new Euler(rx, 0, 0)).setPosition(x, y, z);

/** Roller door, frame, lamp and sign board; local −Z faces the street. */
export function garageFrontGeometry() {
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, colour: number, m: Matrix4) =>
    parts.push(painted(new BoxGeometry(w, h, d), colour, m));
  // Steel roller door with slats, rolled half-up so the bay shows dark inside.
  box(DOOR_WIDTH_M + 0.5, 3.3, 0.06, 0x23272b, at(0, 1.65, 0.05));
  box(DOOR_WIDTH_M, 1.5, 0.08, 0x6d7579, at(0, 2.45, -0.02));
  for (let i = 0; i < 6; i++) box(DOOR_WIDTH_M, 0.03, 0.1, 0x555c60, at(0, 1.75 + i * 0.25, -0.03));
  box(DOOR_WIDTH_M + 0.2, 0.22, 0.3, 0x3a4044, at(0, 3.25, -0.12));
  // Frame posts painted the garage's blue.
  box(0.22, 3.3, 0.18, 0x24507a, at(-DOOR_WIDTH_M / 2 - 0.14, 1.65, -0.06));
  box(0.22, 3.3, 0.18, 0x24507a, at(DOOR_WIDTH_M / 2 + 0.14, 1.65, -0.06));
  // Lamp over the door.
  box(0.5, 0.08, 0.36, 0x1d2124, at(0, 3.62, -0.22));
  box(0.36, 0.05, 0.24, 0xffe0a0, at(0, 3.57, -0.24));
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function signTexture(name: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 112;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = "#24507a";
    context.fillRect(0, 0, 512, 112);
    context.strokeStyle = "#e8dcc0";
    context.lineWidth = 6;
    context.strokeRect(8, 8, 496, 96);
    context.fillStyle = "#f1e7cf";
    context.textAlign = "center";
    context.textBaseline = "middle";
    const title = name.toUpperCase();
    let size = 46;
    context.font = `600 ${size}px Georgia, serif`;
    while (size > 20 && context.measureText(title).width > 470) {
      size -= 2;
      context.font = `600 ${size}px Georgia, serif`;
    }
    context.fillText(title, 256, 50);
    context.font = "500 20px Georgia, serif";
    context.fillText("PINTURA · BATE-CHAPAS", 256, 88);
  }
  const texture = new CanvasTexture(canvas);
  texture.name = `garage-${name}`;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export function createGarages(
  scene: Scene,
  streamer: ChunkStreamer,
  terrain: TerrainSampler,
  sites: readonly GarageSite[] = GARAGE_SITES,
) {
  const root = new Group();
  root.name = "lisbon:garages";
  scene.add(root);
  const material = new MeshLambertMaterial({ vertexColors: true });
  const front = garageFrontGeometry();
  const fitted = new Map<string, { garage: Garage; group: Group; sign: Mesh; dispose(): void }>();

  function fit() {
    for (const site of sites) {
      if (fitted.has(site.id)) continue;
      const near = [...streamer.loaded.values()].filter(({ bounds }) => {
        const { x, z } = site.anchor;
        return (
          x > bounds.minX - 100 &&
          x < bounds.maxX + 100 &&
          z > bounds.minZ - 100 &&
          z < bounds.maxZ + 100
        );
      });
      if (
        !near.some(
          ({ bounds: b }) =>
            site.anchor.x >= b.minX &&
            site.anchor.x < b.maxX &&
            site.anchor.z >= b.minZ &&
            site.anchor.z < b.maxZ,
        )
      )
        continue;
      const garage = fitGarageDoor(site, near);
      if (!garage) continue;
      const y = terrain.getHeightAt(garage.door.x, garage.door.z);
      if (y === undefined) continue;
      const group = new Group();
      group.name = garage.id;
      group.position.set(garage.door.x, y, garage.door.z);
      group.rotation.y = garage.heading;
      group.add(new Mesh(front, material));
      const texture = signTexture(garage.name);
      const sign = new Mesh(
        new PlaneGeometry(3.6, 0.8),
        new MeshBasicMaterial({ map: texture, toneMapped: false }),
      );
      sign.position.set(0, 4.15, -0.12);
      sign.rotation.y = Math.PI;
      group.add(sign);
      root.add(group);
      fitted.set(site.id, {
        sign,
        garage,
        group,
        dispose() {
          root.remove(group);
          texture.dispose();
          sign.geometry.dispose();
          (sign.material as MeshBasicMaterial).dispose();
        },
      });
    }
  }
  fit();
  const offLoad = streamer.onLoad(() => fit());

  return {
    visitSigns(visit: (object: Mesh) => void) {
      for (const { sign } of fitted.values()) visit(sign);
    },
    /** Garages whose doors have been fitted so far. */
    get garages(): Garage[] {
      return [...fitted.values()].map(({ garage }) => garage);
    },
    dispose() {
      offLoad();
      for (const entry of fitted.values()) entry.dispose();
      fitted.clear();
      front.dispose();
      material.dispose();
      scene.remove(root);
    },
  };
}
