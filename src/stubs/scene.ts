import * as THREE from "three";

/** Software rasterizers start below half resolution, skip MSAA and adapt within bounds. */
export const SOFTWARE_PIXEL_RATIO = 0.45;
const SOFTWARE_MAX_PIXEL_RATIO = 0.5;
const SOFTWARE_MIN_PIXEL_RATIO = 0.38;

const SOFTWARE_GPU = /swiftshader|llvmpipe|software renderer|software rasterizer/i;

export function isSoftwareRenderer(gpu: string): boolean {
  return SOFTWARE_GPU.test(gpu);
}

/** Reads the unmasked GPU name from a throwaway context before the real renderer exists. */
export function detectSoftwareRenderer(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as
      WebGLRenderingContext | WebGL2RenderingContext | null;
    if (!gl) return false;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return isSoftwareRenderer(gpu);
  } catch {
    return false;
  }
}

export function rendererPixelRatio(devicePixelRatio: number, software: boolean): number {
  return software ? SOFTWARE_PIXEL_RATIO : Math.min(devicePixelRatio, 1.5);
}

/** Keeps software frames near 30 fps by trading resolution within a bounded range. */
function adaptSoftwareResolution(renderer: THREE.WebGLRenderer): void {
  let ratio = renderer.getPixelRatio();
  const nativeSetAnimationLoop = renderer.setAnimationLoop.bind(renderer);
  renderer.setAnimationLoop = (callback) => {
    if (!callback) {
      nativeSetAnimationLoop(callback);
      return;
    }
    let previous = 0;
    let elapsed = 0;
    let frames = 0;
    nativeSetAnimationLoop((time, frame) => {
      if (previous > 0 && time > previous && time - previous < 250) {
        elapsed += time - previous;
        frames++;
        if (frames >= 36) {
          const average = elapsed / frames;
          elapsed = 0;
          frames = 0;
          const mode = document.querySelector<HTMLSelectElement>("#graphics-mode")?.value;
          if (mode === "fast") {
            const next =
              average > 32.8
                ? Math.max(SOFTWARE_MIN_PIXEL_RATIO, ratio - 0.035)
                : average < 24
                  ? Math.min(SOFTWARE_MAX_PIXEL_RATIO, ratio + 0.025)
                  : ratio;
            if (Math.abs(next - ratio) > 0.004) {
              ratio = next;
              renderer.setPixelRatio(ratio);
            }
          }
        }
      }
      previous = time;
      callback(time, frame);
    });
  };
}

export function createStubScene(real = false) {
  const scene = new THREE.Scene();
  const fixture = new THREE.Group();
  scene.add(fixture);
  scene.background = new THREE.Color(real ? "#a5c4d2" : "#e7d6bc");
  scene.fog = new THREE.FogExp2(real ? "#c4d4d7" : "#e7d6bc", real ? 0.00155 : 0.008);

  const probedSoftware = detectSoftwareRenderer();
  const renderer = new THREE.WebGLRenderer({
    antialias: !probedSoftware,
    powerPreference: real ? "high-performance" : "default",
  });
  // Reading the compile log waits for the driver, so only developers pay for it.
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  const gl = renderer.getContext();
  const debug = real ? gl.getExtension("WEBGL_debug_renderer_info") : null;
  const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
  const software = probedSoftware || isSoftwareRenderer(gpu);
  renderer.setPixelRatio(rendererPixelRatio(window.devicePixelRatio, software));
  renderer.domElement.setAttribute("aria-label", real ? "Lisbon in 3D" : "LISBOA test scene");
  if (real) {
    renderer.toneMapping = software ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    renderer.shadowMap.type = software ? THREE.BasicShadowMap : THREE.PCFShadowMap;
    renderer.shadowMap.enabled = !software;
    renderer.shadowMap.autoUpdate = false;
    if (software) renderer.autoClearColor = false;
  }

  const camera = new THREE.PerspectiveCamera(54, 1, real ? 0.2 : 0.1, real ? 6500 : 750);
  if (!real) {
    scene.add(new THREE.HemisphereLight("#fff1cc", "#425c54", 2));
    const sun = new THREE.DirectionalLight("#ffe5b6", 2.2);
    sun.position.set(-80, 120, -40);
    scene.add(sun);
  }

  const materials = {
    ground: new THREE.MeshStandardMaterial({ color: "#7c927a" }),
    street: new THREE.MeshStandardMaterial({ color: "#505450" }),
    marking: new THREE.MeshStandardMaterial({ color: "#eee2bf" }),
    player: new THREE.MeshStandardMaterial({ color: "#244a47" }),
    car: new THREE.MeshStandardMaterial({ color: "#286d68" }),
    glass: new THREE.MeshStandardMaterial({ color: "#313b3d" }),
  };

  function box(
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, z);
    return mesh;
  }

  fixture.add(box(250, 1, 250, materials.ground, 125, -0.5, 125));
  fixture.add(box(250, 0.04, 8, materials.street, 125, 0.015, 110));
  const markings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.5, 0.02, 0.12),
    materials.marking,
    41,
  );
  const position = new THREE.Matrix4();
  for (let i = 0; i < markings.count; i++) {
    markings.setMatrixAt(i, position.makeTranslation(4 + i * 6, 0.045, 110));
  }
  fixture.add(markings);

  const walls = ["#d0ac83", "#dac59c", "#ce9981", "#ebd6b3"].map(
    (color) => new THREE.MeshStandardMaterial({ color }),
  );
  for (const [i, material] of walls.entries()) {
    const buildings = new THREE.InstancedMesh(new THREE.BoxGeometry(9, 1, 12), material, 6);
    for (let j = 0; j < buildings.count; j++) {
      const height = 6 + (j % 3) * 2;
      position
        .makeScale(1, height, 1)
        .setPosition(52 + (i * 6 + j) * 7.5, height / 2, j % 2 ? 128 : 92);
      buildings.setMatrixAt(j, position);
    }
    fixture.add(buildings);
  }

  const player = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, 1.05, 6, 12), materials.player);
  const car = new THREE.Group();
  car.add(box(1.7, 0.65, 3.6, materials.car, 0, 0.55, 0));
  car.add(box(1.43, 0.48, 1.72, materials.glass, 0, 1.02, 0.07));
  scene.add(player, car);
  if (real && software) adaptSoftwareResolution(renderer);

  return { scene, renderer, camera, fixture, player, car, software };
}
