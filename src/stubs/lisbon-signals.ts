import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { TerrainSampler, Vec2 } from "../contracts";
import type { SignalAspect } from "../ai/traffic";

export interface SignalDisplay {
  readonly yaw: number;
  readonly aspect: SignalAspect;
}

const BULB = {
  red: { height: 3.2, color: new Color("#ff3524") },
  amber: { height: 2.95, color: new Color("#ffb61b") },
  green: { height: 2.7, color: new Color("#28ef79") },
};

function colorPart(geometry: BufferGeometry, color: string) {
  const tint = new Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let index = 0; index < count; index++) colors.setXYZ(index, tint.r, tint.g, tint.b);
  geometry.setAttribute("color", colors);
  return geometry;
}

/** Roadside signal heads and one batched luminous lens per active approach. */
export function createSignalTile(positions: readonly Vec2[], terrain: TerrainSampler) {
  const placements: { x: number; y: number; z: number; marker: Vec2 }[] = [];
  for (const marker of positions) {
    const { x, z } = marker;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const y = terrain.getHeightAt(x, z);
    if (y !== undefined && Number.isFinite(y)) placements.push({ x, y, z, marker });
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
  const bulbGeometry = new CircleGeometry(0.104, 10);
  const bulbMaterial = new MeshBasicMaterial({ toneMapped: false });
  const bulbs = new InstancedMesh(bulbGeometry, bulbMaterial, placements.length);
  bulbs.setColorAt(0, BULB.red.color);
  const previous = new Map<Vec2, SignalDisplay>();
  const transform = new Matrix4();
  placements.forEach(({ x, y, z }, index) => {
    model.setMatrixAt(index, transform.makeTranslation(x, y, z));
  });
  model.instanceMatrix.needsUpdate = true;
  model.computeBoundingSphere();
  // The bulbs move vertically between the three lenses. Bound the full
  // post and yaw sweep once rather than submitting off-screen bulbs.
  bulbs.boundingSphere = model.boundingSphere!.clone();
  bulbs.boundingSphere.radius += 0.4;
  bulbs.count = 0;

  const group = new Group();
  group.name = "mapped-traffic-signals";
  group.add(model, bulbs);
  return {
    group,
    count: placements.length,
    update(display: (point: Vec2) => SignalDisplay | undefined) {
      let n = 0;
      let anyBodyChanged = false;
      for (let i = 0; i < placements.length; i++) {
        const { x, y, z, marker } = placements[i]!;
        const state = display(marker);
        const cached = previous.get(marker);
        if (state?.yaw !== cached?.yaw) {
          transform.makeRotationY(state?.yaw ?? 0).setPosition(x, y, z);
          model.setMatrixAt(i, transform);
          anyBodyChanged = true;
        }
        if (!state) {
          previous.delete(marker);
          continue;
        }
        previous.set(marker, state);
        const { color, height } = BULB[state.aspect];
        transform
          .makeRotationY(state.yaw)
          .setPosition(x + Math.sin(state.yaw) * 0.13, y + height, z + Math.cos(state.yaw) * 0.13);
        bulbs.setMatrixAt(n, transform);
        bulbs.setColorAt(n++, color);
      }
      if (anyBodyChanged) model.instanceMatrix.needsUpdate = true;
      bulbs.count = n;
      bulbs.instanceMatrix.needsUpdate = true;
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
    },
    dispose() {
      group.remove(model, bulbs);
      model.dispose();
      bulbs.dispose();
      geometry.dispose();
      bulbGeometry.dispose();
      material.dispose();
      bulbMaterial.dispose();
    },
  };
}
