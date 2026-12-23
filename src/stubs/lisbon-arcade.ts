import {
  BoxGeometry,
  BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { bakeSurfaces, type Surface } from "../assets/surfaces";

// Dimensions shared with tools/blender/pombaline.py.
const BAY = 4.6;
const DEPTH = 3.2;
const ARCADE_HEIGHT = 7.1;
const HEIGHT = 16.6;
const PIER = 1.24;

type ArcadeSurface = "stone" | "pane" | "lamp";
export interface ArcadeModel {
  readonly bay: ReadonlyMap<ArcadeSurface, Surface>;
  readonly end: ReadonlyMap<ArcadeSurface, Surface>;
}

export function readArcadeModel(root: Object3D): ArcadeModel {
  const bake = (name: string) => {
    const part = root.getObjectByName(name);
    if (!part) throw new Error(`The arcade model has no "${name}"`);
    return bakeSurfaces(part, (material) => ({
      slot: material === "pane" || material === "lamp" ? material : ("stone" as const),
    }));
  };
  const bay = bake("bay");
  const end = bake("end");
  const pane = bay.get("pane");
  if (pane) bay.set("pane", { ...pane, geometry: assignPaneRooms(pane.geometry) });
  return { bay, end };
}

/**
 * Gives every pane its own room index. Vertices are welded by position into
 * panes before the room is chosen, so a fanlight or tall sash cannot straddle
 * a storey threshold and light only half its triangles.
 */
export function assignPaneRooms(source: BufferGeometry): BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const position = geometry.getAttribute("position");
  const triangles = position.count / 3;
  const parent = Int32Array.from({ length: triangles }, (_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[index] !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const weld = new Map<string, number>();
  for (let triangle = 0; triangle < triangles; triangle++) {
    for (let corner = 0; corner < 3; corner++) {
      const at = triangle * 3 + corner;
      const key = `${Math.round(position.getX(at) * 1000)},${Math.round(position.getY(at) * 1000)},${Math.round(position.getZ(at) * 1000)}`;
      const other = weld.get(key);
      if (other === undefined) weld.set(key, triangle);
      else {
        const a = find(triangle);
        const b = find(other);
        if (a !== b) parent[a] = b;
      }
    }
  }
  const panes = new Map<number, { y: number; z: number; count: number }>();
  for (let triangle = 0; triangle < triangles; triangle++) {
    const root = find(triangle);
    const pane = panes.get(root) ?? { y: 0, z: 0, count: 0 };
    for (let corner = 0; corner < 3; corner++) {
      const at = triangle * 3 + corner;
      pane.y += position.getY(at);
      pane.z += position.getZ(at);
      pane.count++;
    }
    panes.set(root, pane);
  }
  const roomOf = new Map<number, number>();
  for (const [root, { y, z, count }] of panes) {
    const room = Math.max(0, Math.floor((y / count + 0.01) / 3.3)) + (z / count < -1.6 ? 9 : 0);
    roomOf.set(root, room);
  }
  const rooms = new Float32Array(position.count);
  for (let triangle = 0; triangle < triangles; triangle++) {
    const room = roomOf.get(find(triangle))!;
    rooms[triangle * 3] = rooms[triangle * 3 + 1] = rooms[triangle * 3 + 2] = room;
  }
  geometry.setAttribute("arcadeRoom", new BufferAttribute(rooms, 1));
  return geometry;
}

/**
 * One wing with its facade on local z = 0 facing +Z, like `buildArcadeRow`.
 * Bays are instanced, so a wing is three draw calls and two for its flanks.
 */
export function buildSculptedRow(
  model: ArcadeModel,
  length: number,
  windowGlow: { value: number },
): { group: Group; collision: Group } {
  const bays = Math.max(2, Math.round(length / BAY));
  const stretch = length / (bays * BAY);
  const group = new Group();
  group.name = "praca-wing";
  const materials: Record<ArcadeSurface, MeshStandardMaterial> = {
    stone: new MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
    pane: new MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.25 }),
    lamp: new MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }),
  };
  materials.pane.onBeforeCompile = (shader) => {
    shader.uniforms.windowGlow = windowGlow;
    shader.vertexShader = `attribute float arcadeRoom;\nvarying vec2 room;\n${shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      // One room per pane and bay; the rear windows light separately.
      room = vec2(arcadeRoom, 0.);
      #ifdef USE_INSTANCING
      room.y = instanceMatrix[3].x;
      #endif`,
    )}`;
    shader.fragmentShader = `varying vec2 room;\nuniform float windowGlow;\n${shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      float lit = step(.52, fract(sin(dot(floor(room + .5), vec2(12.99, 78.23))) * 43758.55));
      totalEmissiveRadiance += lit * windowGlow * vec3(1., .56, .24) * .9;`,
    )}`;
  };
  materials.lamp.onBeforeCompile = (shader) => {
    shader.uniforms.windowGlow = windowGlow;
    shader.fragmentShader = `uniform float windowGlow;\n${shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += windowGlow * vec3(2.4, 1.5, .7);`,
    )}`;
  };

  const place = new Matrix4();
  for (const [slot, { geometry }] of model.bay) {
    const mesh = new InstancedMesh(geometry, materials[slot], bays);
    mesh.name = `wing:${slot}`;
    for (let bay = 0; bay < bays; bay++) {
      place.makeScale(stretch, 1, 1);
      place.setPosition((bay + 0.5) * BAY * stretch - length / 2, 0, 0);
      mesh.setMatrixAt(bay, place);
    }
    mesh.computeBoundingSphere();
    mesh.castShadow = slot === "stone";
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [slot, { geometry }] of model.end) {
    for (const side of [-1, 1]) {
      const flank = new Mesh(side > 0 ? geometry : mirrorX(geometry), materials[slot]);
      flank.name = "wing:flank";
      flank.position.x = (side * length) / 2;
      flank.castShadow = flank.receiveShadow = true;
      group.add(flank);
    }
  }
  return { group, collision: collisionRow(bays, length) };
}

/** A left-hand flank. Mirroring flips the winding, so turn each triangle over. */
function mirrorX(source: BufferGeometry): BufferGeometry {
  const geometry = source.clone().scale(-1, 1, 1);
  const index = geometry.index;
  if (index) {
    for (let at = 0; at < index.count; at += 3) {
      const first = index.getX(at);
      index.setX(at, index.getX(at + 1));
      index.setX(at + 1, first);
    }
  }
  return geometry;
}

/** Piers, upper floors and back wall as plain boxes for the character and cars. */
function collisionRow(bays: number, length: number): Group {
  const parts: BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    parts.push(new BoxGeometry(w, h, d).translate(x, y, z));
  for (let pier = 0; pier <= bays; pier++) {
    box(PIER, ARCADE_HEIGHT, 0.95, (pier / bays - 0.5) * length, ARCADE_HEIGHT / 2, -0.36);
  }
  box(length, HEIGHT - ARCADE_HEIGHT, DEPTH, 0, (HEIGHT + ARCADE_HEIGHT) / 2, -DEPTH / 2);
  box(length, ARCADE_HEIGHT + 0.6, 0.6, 0, ARCADE_HEIGHT / 2 - 0.3, -DEPTH + 0.3);
  for (const side of [-1, 1]) {
    box(0.25, ARCADE_HEIGHT, DEPTH, side * (length / 2 - 0.1), ARCADE_HEIGHT / 2, -DEPTH / 2);
  }
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const group = new Group();
  group.name = "praca-wing-collision";
  if (merged) group.add(new Mesh(merged, new MeshBasicMaterial()));
  return group;
}
