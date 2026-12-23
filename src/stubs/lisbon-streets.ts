import {
  Color,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  Vector3,
  type Scene,
} from "three";
import type { ChunkId, TerrainSampler, WorldChunk } from "../contracts";
import { tileDistanceSquared } from "../game/active-tiles";
import type { Wall } from "../game/wall-visibility";
import { paintShops, storefronts } from "./lisbon-shopfronts";
import { streetModel } from "./lisbon-street-models";
import {
  nearDoor,
  planStreetWall,
  type StreetPiece,
  type StreetPlacement,
} from "./lisbon-street-plan";

const capacity: Record<StreetPiece, number> = {
  shop: 100,
  canopy: 74,
  tiles: 48,
  mural: 24,
  line: 36,
  bike: 16,
  bin: 22,
  crate: 20,
  terrace: 18,
  kiosk: 5,
  flowers: 44,
};
const RADIUS = 59;
const REFRESH = 6;

/** One instance batch per family, independent of streamed tile count. Placements
 * are evaluated only for nearby walls and expire with their source geometry. */
export function createStreetLife(
  scene: Scene,
  terrain: TerrainSampler,
  widths: ReadonlyMap<string, number>,
) {
  const atlas = paintShops();
  const plain = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  const painted = plain.clone();
  painted.onBeforeCompile = (shader) => {
    shader.uniforms.streetAtlas = { value: atlas };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float shopIndex; varying vec2 streetUV;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
      vec2 pane = vec2(mod(shopIndex,4.0),3.0-floor(shopIndex/4.0));
      streetUV=uv.x<0.0?vec2(-1.0):(pane+uv*0.986+0.007)*0.25;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform sampler2D streetAtlas; varying vec2 streetUV;",
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
      if(streetUV.x>=0.0)diffuseColor.rgb=texture2D(streetAtlas,streetUV).rgb;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
      if(streetUV.x>=0.0) totalEmissiveRadiance+=diffuseColor.rgb*0.14;`,
      );
  };
  const striped = plain.clone();
  striped.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
      if(color.b>0.97) vColor.xyz=instanceColor.rgb;
      else vColor.xyz=color.rgb;`,
    );
  };
  const batches = new Map<StreetPiece, InstancedMesh>();
  for (const kind of Object.keys(capacity) as StreetPiece[]) {
    const g = streetModel(kind);
    const textured = !!g.getAttribute("uv");
    if (textured)
      g.setAttribute(
        "shopIndex",
        new InstancedBufferAttribute(new Float32Array(capacity[kind]), 1).setUsage(
          DynamicDrawUsage,
        ),
      );
    const mesh = new InstancedMesh(
      g,
      textured ? painted : kind === "canopy" ? striped : plain,
      capacity[kind],
    );
    mesh.name = "street:" + kind;
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.castShadow =
      kind === "canopy" || kind === "terrace" || kind === "kiosk" || kind === "flowers";
    mesh.visible = false;
    scene.add(mesh);
    batches.set(kind, mesh);
  }
  const tiles = new Map<
    ChunkId,
    { chunk: WorldChunk; walls: readonly Wall[]; layout: Map<Wall, StreetPlacement[]> }
  >();
  const eye = new Vector3(Infinity, Infinity, Infinity);
  const pose = new Object3D();
  const color = new Color();
  function add(p: StreetPlacement) {
    const mesh = batches.get(p.piece)!;
    if (mesh.count >= capacity[p.piece]) return;
    pose.position.set(p.x, p.y, p.z);
    pose.rotation.y = p.yaw;
    pose.scale.set(p.scaleX, p.scaleY ?? 1, 1);
    pose.updateMatrix();
    mesh.setMatrixAt(mesh.count, pose.matrix);
    if (p.piece === "canopy") mesh.setColorAt(mesh.count, color.set(storefronts[p.style]![1]));
    const index = mesh.geometry.getAttribute("shopIndex");
    if (index)
      index.setX(
        mesh.count,
        p.piece === "shop" ? p.style : (p.piece === "tiles" ? 12 : 14) + (p.style % 2),
      );
    mesh.count++;
  }
  function update(focus: Vector3) {
    if (eye.distanceToSquared(focus) < REFRESH ** 2) return;
    eye.copy(focus);
    for (const mesh of batches.values()) mesh.count = 0;
    const doors = [
      ...(scene.getObjectByName("lisbon:places")?.children ?? []),
      ...(scene.getObjectByName("lisbon:garages")?.children ?? []),
    ].map((obj) => obj.position);
    for (const { chunk, walls, layout } of tiles.values()) {
      if (tileDistanceSquared(eye, chunk.bounds) > (RADIUS + 10) ** 2) continue;
      for (const wall of walls) {
        if (Math.hypot(wall.x - eye.x, wall.z - eye.z) > RADIUS + wall.width + 4) continue;
        let placements = layout.get(wall);
        if (!placements)
          layout.set(wall, (placements = planStreetWall(wall, chunk, terrain, widths)));
        for (const p of placements) {
          if ((p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 > RADIUS ** 2 || nearDoor(p, doors)) continue;
          add(p);
        }
      }
    }
    for (const mesh of batches.values()) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.computeBoundingSphere();
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      const index = mesh.geometry.getAttribute("shopIndex");
      if (index) index.needsUpdate = true;
    }
  }
  return {
    add(chunk: WorldChunk, walls: readonly Wall[]) {
      tiles.set(chunk.id, { chunk, walls, layout: new Map() });
      eye.x = Infinity;
    },
    remove(id: ChunkId) {
      if (tiles.delete(id)) eye.x = Infinity;
    },
    visit(focus: Vector3, visit: (mesh: Object3D) => void) {
      update(focus);
      for (const mesh of batches.values()) if (mesh.visible) visit(mesh);
    },
    update,
    dispose() {
      tiles.clear();
      for (const mesh of batches.values()) {
        scene.remove(mesh);
        mesh.dispose();
        mesh.geometry.dispose();
      }
      plain.dispose();
      painted.dispose();
      striped.dispose();
      atlas.dispose();
    },
  };
}
