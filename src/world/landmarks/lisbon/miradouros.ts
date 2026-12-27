import { makeCanvasTexture } from "../../../rendering/texture-factory";
import * as THREE from "three";
import type { GeoArea, TerrainSampler, Vec2 } from "../../../contracts";
import { calcadaOverlayMaterial, markCalcada } from "../../terrain/material";
import { MeshKit, kitMesh, type KitMaterials } from "./kit";

// The lower street backs onto the lookout. Applying the whole district's
// storey count to this untagged roof puts a facade through the balustrade.
export function terraceRoof(area: GeoArea): GeoArea {
  if (area.tags.height || area.tags["building:levels"]) return area;
  if (area.id === "way/245004857")
    return { ...area, tags: { ...area.tags, height: "5.8", "roof:shape": "hipped" } };
  if (area.id !== "way/565894104") return area;
  return { ...area, tags: { ...area.tags, height: "3.2", "roof:shape": "flat" } };
}

export interface MiradouroSite {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  /** Compass bearing of the open view, degrees clockwise from north. */
  readonly bearing?: number;
}

const STONE = "#e7e0cd";
const STONE_SHADE = "#cfc6af";
const BENCH = "#2f4a3a";
const IRON = "#2a2d2c";
const PERGOLA = "#d9d1bd";
const BLOOM = "#b23a78";
const LEAF = "#3f6b37";

/**
 * Heading (radians about +Y, zero facing −Z) of the open view: the direction
 * in which the ground falls away most within 100 m.
 */
export function viewHeading(terrain: TerrainSampler, site: Vec2) {
  const base = terrain.getHeightAt(site.x, site.z) ?? 0;
  let best = 0;
  let bestDrop = -Infinity;
  for (let i = 0; i < 24; i++) {
    const heading = (i / 24) * Math.PI * 2;
    const dx = -Math.sin(heading);
    const dz = -Math.cos(heading);
    let drop = 0;
    let samples = 0;
    for (const r of [35, 60, 90, 120]) {
      const h = terrain.getHeightAt(site.x + dx * r, site.z + dz * r);
      if (h === undefined) continue;
      drop += base - h;
      samples++;
    }
    if (samples && drop / samples > bestDrop) {
      bestDrop = drop / samples;
      best = heading;
    }
  }
  return best;
}

/** Procedural azulejo panel texture (original pattern), or undefined without a DOM. */
function azulejoTexture() {
  if (typeof document === "undefined") return undefined;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d");
  if (!g) return undefined;
  const tile = 32;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const ox = x * tile;
      const oy = y * tile;
      g.fillStyle = "#f2efe6";
      g.fillRect(ox, oy, tile, tile);
      g.strokeStyle = "#1f4e9c";
      g.fillStyle = "#1f4e9c";
      g.lineWidth = 2.2;
      // Quarter arcs meet across tile corners into a running circle motif.
      for (const [cx, cy] of [
        [0, 0],
        [tile, 0],
        [0, tile],
        [tile, tile],
      ] as const) {
        g.beginPath();
        g.arc(ox + cx, oy + cy, tile * 0.42, 0, Math.PI * 2);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(ox + tile / 2, oy + tile * 0.28);
      g.lineTo(ox + tile * 0.72, oy + tile / 2);
      g.lineTo(ox + tile / 2, oy + tile * 0.72);
      g.lineTo(ox + tile * 0.28, oy + tile / 2);
      g.closePath();
      g.fill();
      g.strokeStyle = "rgba(60,60,60,0.25)";
      g.lineWidth = 1;
      g.strokeRect(ox + 0.5, oy + 0.5, tile - 1, tile - 1);
    }
  }
  const texture = makeCanvasTexture(
    { name: `miradouro-azulejo`, role: "color", repeat: true },
    canvas,
  );
  return texture;
}

export function buildMiradouro(
  site: MiradouroSite,
  terrain: TerrainSampler,
  materials: KitMaterials,
) {
  // Heading = −bearing in the game frame (X east, Z south, zero facing north).
  const heading =
    site.bearing !== undefined ? (-site.bearing * Math.PI) / 180 : viewHeading(terrain, site);
  const ground = terrain.getHeightAt(site.x, site.z) ?? 0;
  // Local frame: +Z toward the view (forward), +X to its right.
  const fx = -Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = -fz;
  const rz = fx;
  const at = (along: number, across: number) => ({
    x: site.x + fx * along + rx * across,
    z: site.z + fz * along + rz * across,
  });
  const yaw = heading + Math.PI; // box() local +Z → world forward
  const kit = new MeshKit();
  const glow = new MeshKit();
  const collision = new MeshKit();
  const y = ground;
  // Paved terrace and the balustrade along the drop.
  const half = 13;
  const terrace = at(-2, 0);
  kit.box(terrace.x, y - 0.4, terrace.z, half + 1, 0.45, 8, yaw, STONE_SHADE);
  // The terrace top is laid calçada, like the streets around it.
  const paving = new MeshKit();
  const corner = (along: number, across: number) => {
    const p = at(-2 + along, across);
    return { x: p.x, y: y + 0.056, z: p.z };
  };
  const top = [
    corner(-8, -half - 1),
    corner(-8, half + 1),
    corner(8, half + 1),
    corner(8, -half - 1),
  ];
  paving.quad(top[0]!, top[1]!, top[2]!, top[3]!, STONE);
  paving.quad(top[3]!, top[2]!, top[1]!, top[0]!, STONE);
  const rail = at(5.6, 0);
  kit.box(rail.x, y + 0.12, rail.z, half, 0.15, 0.35, yaw, STONE);
  kit.box(rail.x, y + 1.02, rail.z, half + 0.1, 0.08, 0.3, yaw, STONE);
  collision.box(rail.x, y + 0.52, rail.z, half, 0.55, 0.3, yaw, STONE);
  for (let a = -half + 0.25; a <= half - 0.25; a += 0.42) {
    const p = at(5.6, a);
    kit.box(p.x, y + 0.6, p.z, 0.09, 0.34, 0.09, yaw, STONE, 0.7);
  }
  for (const a of [-half, 0, half]) {
    const p = at(5.6, a);
    kit.box(p.x, y + 0.6, p.z, 0.25, 0.5, 0.25, yaw, STONE);
  }
  // Benches facing the view and lamp posts.
  for (const a of [-8, 0, 8]) {
    const seat = at(1.2, a);
    kit.box(seat.x, y + 0.45, seat.z, 0.9, 0.05, 0.25, yaw, BENCH);
    const back = at(0.95, a);
    kit.box(back.x, y + 0.75, back.z, 0.9, 0.22, 0.04, yaw, BENCH);
    collision.box(seat.x, y + 0.485, seat.z, 0.9, 0.485, 0.26, yaw, BENCH);
    for (const s of [-0.75, 0.75]) {
      const leg = at(1.2, a + s);
      kit.box(leg.x, y + 0.22, leg.z, 0.04, 0.22, 0.22, yaw, IRON);
    }
  }
  for (const a of [-11.5, 11.5]) {
    const p = at(4.4, a);
    kit.box(p.x, y + 1.8, p.z, 0.07, 1.8, 0.07, yaw, IRON);
    kit.box(p.x, y + 3.55, p.z, 0.22, 0.05, 0.22, yaw, IRON);
    glow.box(p.x, y + 3.35, p.z, 0.16, 0.2, 0.16, yaw, "#ffe6b0");
  }
  let panel: THREE.Mesh | undefined;
  let backs: THREE.InstancedMesh | undefined;
  let panelTexture: THREE.Texture | undefined;
  if (site.id === "santa-luzia") {
    // Pergola with bougainvillea and a tiled wall at the back of the terrace.
    for (const a of [-9, -3, 3, 9]) {
      for (const d of [-5.5, 0.5]) {
        const c = at(d, a);
        kit.box(c.x, y + 1.5, c.z, 0.22, 1.5, 0.22, yaw, PERGOLA);
      }
    }
    for (const d of [-5.5, 0.5]) {
      const a0 = at(d, 0);
      kit.box(a0.x, y + 3.1, a0.z, 9.6, 0.16, 0.2, yaw, PERGOLA);
    }
    for (let a = -9; a <= 9; a += 1.5) {
      const b = at(-2.5, a);
      kit.box(b.x, y + 3.3, b.z, 0.07, 0.07, 3.3, yaw, PERGOLA);
      const bloom = at(-2.5 + ((a * 7) % 3) - 1, a + 0.4);
      kit.box(bloom.x, y + 3.45, bloom.z, 0.7, 0.18, 0.9, yaw, a % 3 === 0 ? BLOOM : LEAF);
    }
    const wall = at(-7.2, 0);
    kit.box(wall.x, y + 1.1, wall.z, 8, 1.1, 0.25, yaw, STONE);
    panelTexture = azulejoTexture();
    if (panelTexture) {
      const face = at(-6.92, 0);
      panel = new THREE.Mesh(
        new THREE.PlaneGeometry(14, 1.8),
        new THREE.MeshStandardMaterial({ map: panelTexture, roughness: 0.35 }),
      );
      panel.position.set(face.x, y + 1.15, face.z);
      panel.rotation.y = heading + Math.PI;
      panel.name = "santa-luzia:azulejos";
      // Fourteen centimetre tiles at true scale on the wall and both sides of the seats.
      const uv = panel.geometry.getAttribute("uv");
      for (let i = 0; i < uv.count; i++)
        uv.setXY(i, (uv.getX(i) * 14) / 1.12, (uv.getY(i) * 1.8) / 1.12);
      const back = new THREE.BoxGeometry(1.81, 0.448, 0.098);
      const coords = back.getAttribute("position");
      const normals = back.getAttribute("normal");
      const tiles = back.getAttribute("uv");
      for (let i = 0; i < coords.count; i++) {
        const u = normals.getX(i) ? coords.getZ(i) : coords.getX(i);
        const v = normals.getY(i) ? coords.getZ(i) : coords.getY(i);
        tiles.setXY(i, u / 1.12, v / 1.12);
      }
      backs = new THREE.InstancedMesh(back, panel.material, 3);
      backs.name = "santa-luzia:tiled-seats";
      backs.receiveShadow = true;
      for (const [index, across] of [-8, 0, 8].entries()) {
        const p = at(0.95, across);
        backs.setMatrixAt(
          index,
          new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x, y + 0.75, p.z),
        );
      }
    }
  }
  if (site.id === "sao-pedro-de-alcantara" || site.id === "santa-catarina") {
    // A green kiosk with a striped awning.
    const k = at(-4, 9);
    kit.box(k.x, y + 1.3, k.z, 1.3, 1.3, 1.3, yaw, "#2f5a44");
    kit.box(k.x, y + 2.75, k.z, 1.8, 0.12, 1.8, yaw, "#f1ece0", 0.6);
    glow.box(k.x, y + 2.2, k.z, 1.32, 0.15, 1.32, yaw, "#ffe0a0");
  }
  const group = new THREE.Group();
  group.name = `miradouro:${site.id}`;
  const geometry = kit.build();
  const lights = glow.build();
  const walls = collision.build();
  const pavingGeometry = markCalcada(paving.build());
  const pavingMesh = new THREE.Mesh(pavingGeometry, calcadaOverlayMaterial());
  pavingMesh.name = `${site.id}:paving`;
  pavingMesh.receiveShadow = true;
  group.add(pavingMesh);
  group.add(
    kitMesh(geometry, materials.matte, `${site.id}:stone`),
    kitMesh(lights, materials.glow, `${site.id}:lamps`, false),
  );
  if (panel) group.add(panel);
  if (backs) group.add(backs);
  // Just past the balustrade and a little above it, clear of the rooftops below.
  const eye = at(8, site.id === "santa-catarina" ? -11 : 0);
  return {
    group,
    walls,
    heading,
    /** Camera spot for the panorama: at the balustrade, eye height. */
    eye: { x: eye.x, y: y + 7, z: eye.z },
    dispose() {
      geometry.dispose();
      pavingGeometry.dispose();
      lights.dispose();
      walls.dispose();
      if (panel) {
        panel.geometry.dispose();
        (panel.material as THREE.Material).dispose();
      }
      backs?.geometry.dispose();
      backs?.dispose();
      panelTexture?.dispose();
    },
  };
}
