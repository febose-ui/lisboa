import {
  AddEquation,
  CircleGeometry,
  Color,
  CustomBlending,
  DstColorFactor,
  InstancedMesh,
  Matrix4,
  OneFactor,
  Quaternion,
  ShaderMaterial,
  Vector3,
  type Scene,
} from "three";
import { LIFT_GLSL } from "../world/lift";
import type { TerrainSampler, Vec3 } from "../contracts";
import { softwareQuality } from "../world/streaming/quality";

export interface LampSpot extends Vec3 {
  readonly heading: number;
  /** Scale of the lamp post, which sets how wide its light falls. */
  readonly height: number;
}

/** Where the light lands relative to the post, along the lamp's arm. */
const ARM = 1.1;
const RADIUS = 11;
/** Pools fade out over this range, where they would be a pixel or two high. */
const FADE = [260, 380] as const;

/**
 * Light from street lamps on the ground below them. A real light per lamp
 * would be far too slow, so each lamp brightens whatever the ground already
 * shows: the pool multiplies the picture instead of painting over it.
 */
export function createLampLight(scene: Scene, terrain: TerrainSampler) {
  const disc = new CircleGeometry(1, 28).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    uniforms: { glow: { value: 0 }, tint: { value: new Color("#ffb463") } },
    vertexShader: /* glsl */ `
      varying vec2 vSpot;
      varying float vAway;
      ${LIFT_GLSL}
      void main() {
        vSpot = position.xz;
        vec4 view = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.);
        vAway = length(view.xyz);
        gl_Position = projectionMatrix * vec4(liftToLens(view.xyz, .9), 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform float glow;
      uniform vec3 tint;
      varying vec2 vSpot;
      varying float vAway;
      void main() {
        float edge = max(0., 1. - dot(vSpot, vSpot));
        float pool = edge * edge * (.35 + .65 * edge);
        float near = 1. - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, vAway);
        gl_FragColor = vec4(tint * pool * near * glow, 1.);
      }`,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: DstColorFactor,
    blendDst: OneFactor,
    toneMapped: false,
  });
  const tiles = new Map<string, InstancedMesh>();
  const up = new Vector3(0, 1, 0);

  function remove(id: string) {
    const pools = tiles.get(id);
    if (!pools) return;
    scene.remove(pools);
    pools.dispose();
    tiles.delete(id);
  }

  return {
    add(id: string, lamps: readonly LampSpot[]) {
      remove(id);
      if (!lamps.length || softwareQuality()) return;
      const pools = new InstancedMesh(disc, material, lamps.length);
      pools.name = "Lamp light";
      lamps.forEach((lamp, index) => {
        const x = lamp.x + Math.sin(lamp.heading) * ARM;
        const z = lamp.z + Math.cos(lamp.heading) * ARM;
        const radius = RADIUS * lamp.height;
        const height = (dx: number, dz: number) => terrain.getHeightAt(x + dx, z + dz) ?? lamp.y;
        const reach = radius * 0.5;
        const normal = new Vector3(
          height(-reach, 0) - height(reach, 0),
          reach * 2,
          height(0, -reach) - height(0, reach),
        ).normalize();
        pools.setMatrixAt(
          index,
          new Matrix4().compose(
            new Vector3(x, height(0, 0) + 0.05, z),
            new Quaternion().setFromUnitVectors(up, normal),
            new Vector3(radius, 1, radius),
          ),
        );
      });
      pools.computeBoundingSphere();
      pools.visible = material.uniforms.glow!.value > 0;
      scene.add(pools);
      tiles.set(id, pools);
    },
    remove,
    /** `glow` is 0 by day and 1 at night. */
    setGlow(glow: number) {
      const strength = Math.max(0, glow - 0.35) / 0.65;
      material.uniforms.glow!.value = strength * 9;
      for (const pools of tiles.values()) pools.visible = strength > 0;
    },
  };
}
