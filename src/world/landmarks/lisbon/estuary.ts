import * as THREE from "three";
import { reflectInRiver } from "../../../rendering/river-reflection";
import { AERIAL_GLSL } from "../../env/atmosphere";
import type { EnvironmentState } from "../../env/environment";
import { floodlightLevel, floodShaded } from "./kit";
import { CRISTO_REI } from "./monuments";
import { bridgeDistance } from "./registry";
import { loadSculpts, sculptsEnabled } from "./sculpts";

const smooth = THREE.MathUtils.smoothstep;
type Sky = Pick<
  EnvironmentState,
  "sunDirection" | "daylight" | "cloudCover" | "fog" | "fogDensity"
>;
const coverage = /* glsl */ `
  uniform float skylineMix;
  float skylineSample() {
    return fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  }
`;

/** Thin the detailed model without moving it into the transparent pass. */
function transition(source: THREE.MeshStandardMaterial, part: ReturnType<typeof silhouette>) {
  const material = source.clone();
  if (material.emissive.getHex() !== 0)
    floodShaded(material, true, part.kind === "bridge" ? "paint" : "stone");
  const prepare = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-estuary";
  material.onBeforeCompile = function (shader, renderer) {
    prepare.call(this, shader, renderer);
    shader.uniforms.skylineMix = part.uniforms.skylineMix;
    shader.fragmentShader =
      coverage +
      shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        "#include <clipping_planes_fragment>\nif (skylineSample() < skylineMix) discard;",
      );
  };
  return material;
}

function silhouette(kind: "bridge" | "cristo" | "bluff", bounds: THREE.Box3) {
  const uniforms = {
    skylineMix: { value: 0 },
    haze: { value: new THREE.Color() },
    density: { value: 0 },
    daylight: { value: 1 },
    sun: { value: new THREE.Vector3() },
    lamps: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    name: `estuary-${kind}`,
    uniforms,
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    forceSinglePass: true,
    defines: { [kind.toUpperCase()]: 1 },
    vertexShader: /* glsl */ `
      varying vec3 tint, ray;
      uniform vec3 sun;
      void main() {
        ray = position - cameraPosition;
        tint = color * (0.54 + 0.62 * max(0.0, dot(normal, sun)));
        vec3 vertex = position;
        #ifdef BLUFF
          vertex += normalize(ray) * 280.0;
          tint *= mix(vec3(1.4, 1.9, 1.0), vec3(1.0), smoothstep(700.0, 2000.0, length(ray)));
        #endif
        #ifdef CRISTO
          float farFigure = smoothstep(900.0, 3400.0, length(ray)) * smoothstep(193.0, 204.0, position.y);
          float arm = smoothstep(2.0, 6.0, abs(position.x + 3035.86));
          vertex.x += (position.x + 3035.86) * 0.55 * farFigure;
          vertex.y += (position.y - 214.2) * arm * farFigure;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vertex, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${AERIAL_GLSL}
      varying vec3 tint, ray;
      uniform vec3 sun, haze;
      uniform float density, daylight, lamps, skylineMix;
      void main() {
        vec3 p = ray + cameraPosition;
        vec3 surface = tint * (0.035 + 0.965 * daylight);
        #ifdef CRISTO
          surface *= mix(vec3(0.30, 0.38, 0.50), vec3(0.22), smoothstep(500.0, 2600.0, length(ray)));
          surface += lamps * tint * vec3(0.88, 0.66, 0.39);
        #endif
        #ifdef BRIDGE
          surface += lamps * sqrt(tint) * vec3(0.34, 0.16, 0.09);
          float t = clamp((p.z-1505.0)/998.4, 0.0, 1.0);
          float deck = 64.0 + 16.0*t*(1.0-t);
          deck -= 7.0 * clamp((1505.0-p.z)/478.0, 0.0, 1.0);
          deck += 2.0 * clamp((p.z-2503.4)/475.1, 0.0, 1.0);
          float row = 1.0 - smoothstep(1.2, 4.0, abs(p.y-deck+1.8));
          float bulbs = 1.0 - smoothstep(0.06, 0.14, abs(fract(p.z / 37.0)-0.5));
          surface += lamps * row * (bulbs + 0.11) * vec3(2.4, 1.32, 0.56);
        #endif
        gl_FragColor = vec4(lisboaAir(surface, ray, cameraPosition.y, density, haze, sun), skylineMix);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return {
    kind,
    bounds,
    uniforms,
    material,
    mesh: undefined as THREE.Mesh | undefined,
    model: undefined as THREE.Object3D | undefined,
    surfaces: new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>(),
  };
}

function channel(material: THREE.ShaderMaterial) {
  const geometry = new THREE.BufferGeometry();
  const points = [];
  const indices = [];
  for (const [x, north, south] of [
    [-7300, 1780, 3440],
    [-5500, 1320, 3440],
    [-3850, -120, 3340],
    [-3300, -120, 3220],
    [-2350, 125, 2920],
    [-1200, 175, 2400],
    [200, 190, 2210],
  ] as const) {
    const i = points.length / 3;
    points.push(x, -1, north, x, -1, south);
    if (i) indices.push(i - 2, i - 1, i, i, i - 1, i + 1);
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  const river = new THREE.Mesh(geometry, material);
  river.name = "estuary-channel";
  river.renderOrder = 21;
  return river;
}

export function createEstuary(scene: THREE.Scene, water: THREE.ShaderMaterial) {
  const bridge = silhouette(
    "bridge",
    new THREE.Box3(new THREE.Vector3(-3780, -5, -94), new THREE.Vector3(-3320, 194, 3120)),
  );
  const cristo = silhouette(
    "cristo",
    new THREE.Box3(new THREE.Vector3(-3058, 111, 3196), new THREE.Vector3(-3013, 222, 3232)),
  );
  const bluff = silhouette(
    "bluff",
    new THREE.Box3(new THREE.Vector3(-4110, -3, 2270), new THREE.Vector3(-1330, 112, 3530)),
  );
  const parts = [bridge, cristo, bluff];
  const models = new Map([
    ["ponte-25-de-abril", bridge],
    ["cristo-rei", cristo],
  ]);
  const river = channel(water);
  const originals = new WeakMap<THREE.Mesh, THREE.MeshStandardMaterial>();
  function bind(part: typeof bridge) {
    if (!part.mesh) return;
    part.model?.traverse((item) => {
      if (!(item instanceof THREE.Mesh) || !(item.material instanceof THREE.MeshStandardMaterial))
        return;
      const source = item.material;
      let copy = part.surfaces.get(source);
      if (!copy) {
        copy = transition(source, part);
        part.surfaces.set(source, copy);
      }
      originals.set(item, source);
      item.material = copy;
    });
  }
  function attach({ child }: { child: THREE.Object3D }) {
    const part = models.get(child.name);
    if (!part) return;
    part.model = child;
    bind(part);
  }
  function detach({ child }: { child: THREE.Object3D }) {
    const part = models.get(child.name);
    if (part?.model !== child) return;
    child.visible = true;
    child.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      const original = originals.get(item);
      if (original) item.material = original;
    });
    part.model = undefined;
  }
  scene.addEventListener("childadded", attach);
  scene.addEventListener("childremoved", detach);
  let retry = sculptsEnabled() ? 0 : Infinity;
  let disposed = false;
  async function load() {
    retry = Infinity;
    const shapes = await loadSculpts("estuary");
    if (disposed) return;
    if (!shapes) {
      retry = performance.now() + 30_000;
      return;
    }
    for (const part of parts) {
      const geometry = shapes.get(part.material.name);
      if (!geometry) continue;
      const mesh = new THREE.Mesh(geometry, part.material);
      mesh.name = part.material.name;
      mesh.visible = false;
      reflectInRiver(mesh);
      scene.add(mesh);
      part.mesh = mesh;
      bind(part);
    }
    scene.add(river);
  }
  return {
    update(camera: THREE.Camera, frustum: THREE.Frustum, state: Sky) {
      const eye = camera.position;
      const crossing = bridgeDistance(eye);
      const sanctuary = Math.hypot(eye.x - CRISTO_REI.x, eye.z - CRISTO_REI.z);
      if (
        performance.now() >= retry &&
        ((crossing < 4700 && frustum.intersectsBox(bridge.bounds)) ||
          (sanctuary < 5700 && frustum.intersectsBox(cristo.bounds)))
      )
        void load();
      river.visible = crossing < 4650 || sanctuary < 5650;
      for (const part of parts) {
        const { mesh, uniforms, model } = part;
        if (!mesh) continue;
        for (const [source, copy] of part.surfaces)
          copy.emissiveIntensity = source.emissiveIntensity;
        const distance = part === bridge ? crossing : sanctuary;
        const end = part === bridge ? 4200 : 5200;
        let mix = 1;
        if (part === bluff) mix = smooth(sanctuary, 470, 630);
        if (model) {
          const target =
            part === bridge ? smooth(crossing, 1060, 1430) : smooth(sanctuary, 320, 540);
          mix = THREE.MathUtils.clamp(
            target,
            uniforms.skylineMix.value - 0.125,
            uniforms.skylineMix.value + 0.125,
          );
        }
        if (model) model.visible = mix < 1 && distance < end;
        uniforms.skylineMix.value = mix * (1 - smooth(distance, end, end + 450));
        mesh.visible = uniforms.skylineMix.value > 0;
        if (scene.fog) uniforms.haze.value.copy(scene.fog.color);
        uniforms.density.value = state.fogDensity * (0.55 + 0.45 * state.fog);
        uniforms.sun.value.copy(state.sunDirection);
        uniforms.daylight.value = state.daylight * (1 - 0.6 * state.cloudCover);
        uniforms.lamps.value = floodlightLevel(state.daylight);
      }
    },
    dispose() {
      disposed = true;
      scene.removeEventListener("childadded", attach);
      scene.removeEventListener("childremoved", detach);
      scene.remove(river);
      river.geometry.dispose();
      for (const { mesh, material, model, surfaces } of parts) {
        if (model) detach({ child: model });
        for (const copy of surfaces.values()) copy.dispose();
        if (mesh) {
          scene.remove(mesh);
          mesh.geometry.dispose();
        }
        material.dispose();
      }
    },
  };
}
