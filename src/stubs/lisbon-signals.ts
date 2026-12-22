import {
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type BufferGeometry,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SignalAspect } from "../ai/traffic";
import type { RoadEdge, TerrainSampler, Vec2 } from "../contracts";
import { signalPose, streetModel, type RoadsidePose } from "../world/props";

function colorPart(geometry: BufferGeometry, color: string) {
  const tint = new Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
  for (let index = 0; index < count; index++) colors.setXYZ(index, tint.r, tint.g, tint.b);
  geometry.setAttribute("color", colors);
  return geometry;
}

function plainSignal() {
  const pole = colorPart(new CylinderGeometry(0.052, 0.065, 2.65, 6), "#45534d");
  pole.translate(0, 1.325, 0);
  const head = colorPart(new BoxGeometry(0.32, 0.86, 0.25), "#222927");
  head.translate(0, 2.95, 0);
  return merged([pole, head]);
}

function plainLenses() {
  return merged(
    ["#5a1712", "#5e3f0c", "#0f4a2f"].map((color, index) => {
      const lens = colorPart(new CircleGeometry(0.105, 8), color);
      lens.translate(0, LENS_HEIGHTS[index]!, 0.126);
      return lens;
    }),
  );
}

/** Red, amber and green for drivers, then stop and go for people crossing. */
const LENS_HEIGHTS = [3.25, 2.95, 2.65, 2.29, 2.11];
const ASPECTS: Readonly<Record<SignalAspect, number>> = { red: 0, amber: 1, green: 2 };

/** Marks each vertex with the lens it belongs to, told apart by height. */
function markLenses(geometry: BufferGeometry) {
  const position = geometry.getAttribute("position");
  const lens = new Float32Array(position.count);
  for (let vertex = 0; vertex < position.count; vertex++) {
    const y = position.getY(vertex);
    let best = 0;
    LENS_HEIGHTS.forEach((height, index) => {
      if (Math.abs(height - y) < Math.abs(LENS_HEIGHTS[best]! - y)) best = index;
    });
    lens[vertex] = best;
  }
  geometry.setAttribute("signalLens", new Float32BufferAttribute(lens, 1));
  return geometry;
}

/** Lights the one lens that matches each signal's current aspect. */
function lightLenses(material: MeshStandardMaterial) {
  const dissolve = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    dissolve.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute float signalLens;
        attribute float signalAspect;
        varying vec3 vSignalGlow;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        // People cross while drivers face red.
        bool walk = signalAspect < 0.5;
        bool shown = signalLens < 2.5 ? abs(signalLens - signalAspect) < 0.5
          : signalLens < 3.5 ? !walk : walk;
        vec3 glow = signalLens < 0.5 || abs(signalLens - 3.0) < 0.5 ? vec3(1.0, 0.045, 0.02)
          : signalLens < 1.5 ? vec3(1.0, 0.4, 0.03) : vec3(0.03, 0.85, 0.32);
        vSignalGlow = shown ? glow : vec3(0.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSignalGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vSignalGlow * 2.6;",
      );
  };
  return material;
}

function merged(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) throw new Error("Could not merge traffic signal geometry");
  return geometry;
}

// Signals have no collider for the camera to avoid. Dissolve one that comes
// between the lens and the player instead of letting it fill the screen.
function dissolveNearCamera(material: MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (smoothstep(2.5, 5.5, length(vViewPosition)) <= grain) discard;`,
    );
  };
  return material;
}

/**
 * One signal at each mapped, groundable position in a streamed tile, moved to
 * the kerb and turned to its traffic. `aspectOf` gives the light each one shows,
 * from the same clock the traffic obeys.
 */
export function createSignalTile(
  positions: readonly Vec2[],
  terrain: TerrainSampler,
  roads: readonly RoadEdge[] = [],
  mappedWidths?: ReadonlyMap<string, number>,
  aspectOf: (position: Vec2) => SignalAspect = () => "red",
) {
  const placements: (RoadsidePose & { readonly y: number; readonly at: Vec2 })[] = [];
  for (const at of positions) {
    const { x, z } = at;
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const pose = signalPose({ x, z }, roads, mappedWidths);
    const y = terrain.getHeightAt(pose.x, pose.z) ?? terrain.getHeightAt(x, z);
    if (y !== undefined && Number.isFinite(y)) placements.push({ ...pose, y, at });
  }
  if (!placements.length) return undefined;

  const group = new Group();
  group.name = "mapped-traffic-signals";
  const transform = new Matrix4();
  const add = (geometry: BufferGeometry, material: MeshStandardMaterial) => {
    const model = new InstancedMesh(geometry, material, placements.length);
    placements.forEach(({ x, y, z, heading }, index) => {
      model.setMatrixAt(index, transform.makeRotationY(heading).setPosition(x, y, z));
    });
    model.instanceMatrix.needsUpdate = true;
    model.computeBoundingSphere();
    group.add(model);
    return model;
  };
  const sculpt = streetModel("signal");
  const lenses = markLenses((sculpt && streetModel("signal-glass")) ?? plainLenses());
  const aspects = new InstancedBufferAttribute(new Float32Array(placements.length), 1);
  aspects.setUsage(DynamicDrawUsage);
  lenses.setAttribute("signalAspect", aspects);
  const models = [
    add(
      sculpt ?? plainSignal(),
      dissolveNearCamera(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })),
    ),
    add(
      lenses,
      lightLenses(
        dissolveNearCamera(new MeshStandardMaterial({ vertexColors: true, roughness: 0.4 })),
      ),
    ),
  ];
  models[1]!.name = "signal-lens";
  function update() {
    placements.forEach(({ at }, index) => {
      const aspect = ASPECTS[aspectOf(at)];
      if (aspects.getX(index) === aspect) return;
      aspects.setX(index, aspect);
      aspects.needsUpdate = true;
    });
  }
  update();
  return {
    group,
    count: placements.length,
    /** Shows the current aspects. Uploads only when a light changes. */
    update,
    dispose() {
      for (const model of models) {
        group.remove(model);
        model.dispose();
        model.geometry.dispose();
        (model.material as MeshStandardMaterial).dispose();
      }
    },
  };
}
