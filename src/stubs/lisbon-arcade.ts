import {
  BoxGeometry,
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
  return { bay: bake("bay"), end: bake("end") };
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
    shader.vertexShader = `varying vec2 room;\n${shader.vertexShader.replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      // One room per storey and bay; the rear windows light separately.
      room = vec2(floor(position.y / 3.3) + step(position.z, -1.6) * 9., 0.);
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
