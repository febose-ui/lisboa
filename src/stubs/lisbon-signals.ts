import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TerrainSampler, Vec2 } from "../contracts";

function colorPart(geometry: BufferGeometry, color: string) {
  const tint = new Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let index = 0; index < count; index++) colors.setXYZ(index, tint.r, tint.g, tint.b);
  geometry.setAttribute("color", colors);
  return geometry;
}

/** One unlit signal model at each mapped, groundable position in a streamed tile. */
export function createSignalTile(positions: readonly Vec2[], terrain: TerrainSampler) {
  const placements = [];
  for (const { x, z } of positions) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const y = terrain.getHeightAt(x, z);
    if (y !== undefined && Number.isFinite(y)) placements.push({ x, y, z });
  }
  if (!placements.length) return undefined;

  const pole = colorPart(new CylinderGeometry(0.052, 0.065, 2.65, 6), "#45534d");
  pole.translate(0, 1.325, 0);
  const head = colorPart(new BoxGeometry(0.32, 0.86, 0.25), "#222927");
  head.translate(0, 2.95, 0);
  const lenses = ["#392522", "#39301c", "#20372c"].map((color, index) => {
    const lens = colorPart(new CircleGeometry(0.105, 8), color);
    lens.translate(0, 3.2 - index * 0.25, 0.126);
    return lens;
  });

  const parts = [pole, head, ...lenses];
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error("Could not merge traffic signal geometry");

  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const model = new InstancedMesh(geometry, material, placements.length);
  const transform = new Matrix4();
  placements.forEach(({ x, y, z }, index) => {
    model.setMatrixAt(index, transform.makeTranslation(x, y, z));
  });
  model.instanceMatrix.needsUpdate = true;
  model.computeBoundingSphere();

  const group = new Group();
  group.name = "mapped-traffic-signals";
  group.add(model);
  return {
    group,
    count: placements.length,
    dispose() {
      group.remove(model);
      model.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
