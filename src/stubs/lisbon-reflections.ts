import {
  CubeCamera,
  WebGLCubeRenderTarget,
  HalfFloatType,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  type Scene,
  type Vector3,
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  PMREMGenerator,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  type WebGLRenderer,
} from "three";

/** Original sky gradient for paint and glass reflections: zenith, horizon, ground. */
export function skyGradientPixels(width = 128, height = 64): Uint8Array {
  const zenith = [86, 135, 196];
  const horizon = [226, 233, 236];
  const ground = [104, 98, 88];
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    // Row 0 is the bottom of the equirectangular image (looking down).
    const v = height > 1 ? row / (height - 1) : 0.5;
    const colour =
      v < 0.5
        ? mix(ground, horizon, Math.pow(v / 0.5, 6))
        : mix(horizon, zenith, Math.pow((v - 0.5) / 0.5, 0.55));
    for (let column = 0; column < width; column++) {
      // A soft bright band toward the sun side keeps highlights directional.
      const sun = Math.max(0, Math.cos(((column / width) * 2 - 0.25) * Math.PI)) ** 8;
      // Broken roofline and a bright sunward bank reflected across the glass.
      const block = Math.floor(column / 5);
      const skyline = 0.54 + 0.095 * (0.5 + 0.5 * Math.sin(block * 31.7));
      const shade = v > 0.44 && v < skyline ? (row % 3 === 0 && column % 2 === 0 ? 0.73 : 0.39) : 1;
      const lift = v >= 0.5 ? sun * 40 * (1 - (v - 0.5) * 1.6) : 0;
      const index = (row * width + column) * 4;
      data[index] = Math.min(255, colour[0]! * shade + lift);
      data[index + 1] = Math.min(255, colour[1]! * shade + lift * 0.95);
      data[index + 2] = Math.min(255, colour[2]! * shade + lift * 0.8);
      data[index + 3] = 255;
    }
  }
  return data;
}

function mix(a: number[], b: number[], t: number) {
  return a.map((value, index) => value + (b[index]! - value) * t);
}

/** Prefiltered environment for the vehicle and landmark metals. */
export function createSkyReflection(renderer: WebGLRenderer): Texture {
  const width = 128;
  const height = 64;
  const source = new DataTexture(skyGradientPixels(width, height), width, height, RGBAFormat);
  source.mapping = EquirectangularReflectionMapping;
  source.colorSpace = SRGBColorSpace;
  source.magFilter = LinearFilter;
  source.minFilter = LinearFilter;
  source.needsUpdate = true;
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromEquirectangular(source);
  source.dispose();
  generator.dispose();
  return target.texture;
}

/** Too small or too low to read in blurred paint, but costly to draw six times. */
const UNREFLECTED = new Set([
  "Lisbon pedestrians",
  "Ground contact",
  "Balconies, eaves and shop canopies",
  "lisboa-player",
]);

/**
 * Local reflection probe for the player's car only. Hides the reflective shell
 * while capturing, and reuses the shadow map from the main camera. A capture is
 * spread over six frames, one cube face each, and the paint keeps the previous
 * reflection until the last face is in. `follow` moves it to another car.
 */
export function carProbe(renderer: WebGLRenderer, scene: Scene, first: Object3D) {
  let car = first;
  const target = new WebGLCubeRenderTarget(128, { type: HalfFloatType });
  const probe = new CubeCamera(0.22, 1600, target);
  probe.coordinateSystem = renderer.coordinateSystem;
  probe.updateCoordinateSystem();
  /** Cloned materials and meshes for the player's car; shared glass is never changed. */
  let borrowed: { mesh: Mesh; original: Mesh["material"] }[] = [];
  let clones: MeshStandardMaterial[] = [];
  function follow(subject: Object3D) {
    for (const { mesh, original } of borrowed) mesh.material = original;
    for (const clone of clones) clone.dispose();
    borrowed = [];
    clones = [];
    car = subject;
    const byOriginal = new Map<MeshStandardMaterial, MeshStandardMaterial>();
    car.traverse((object) => {
      if (
        object instanceof Mesh &&
        object.material instanceof MeshStandardMaterial &&
        object.material.envMap
      ) {
        const original = object.material;
        let clone = byOriginal.get(original);
        if (!clone) {
          clone = original.clone();
          clone.onBeforeCompile = original.onBeforeCompile;
          clone.customProgramCacheKey = () => `${original.customProgramCacheKey()}:probe`;
          clone.envMap = target.texture;
          clone.needsUpdate = true;
          byOriginal.set(original, clone);
          clones.push(clone);
        }
        borrowed.push({ mesh: object, original: object.material });
        object.material = clone;
      }
    });
    hour = -1;
    face = 0;
    next = 0;
  }
  const faces = probe.children as PerspectiveCamera[];
  let hour = -1;
  let next = 0;
  let face = 0;
  follow(first);

  function capture(index: number) {
    const { autoUpdate, needsUpdate } = renderer.shadowMap;
    const { matrixWorldAutoUpdate } = scene;
    const current = renderer.getRenderTarget();
    const hidden = scene.children.filter(
      (child) => child.visible && (child === car || UNREFLECTED.has(child.name)),
    );
    for (const child of hidden) child.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = false;
    // The main view updates every matrix; doing it again here changes nothing.
    scene.matrixWorldAutoUpdate = false;
    try {
      renderer.setRenderTarget(target, index);
      renderer.render(scene, faces[index]!);
    } finally {
      renderer.setRenderTarget(current);
      scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = needsUpdate;
      for (const child of hidden) child.visible = true;
    }
  }

  function update(time: number, now: number, viewer: Vector3) {
    if (!car.visible) return;
    if (face === 0) {
      if (viewer.distanceToSquared(car.position) > 42 ** 2 || now < next) return;
      const dx = probe.position.x - car.position.x;
      const dz = probe.position.z - car.position.z;
      if (dx * dx + dz * dz < 4 ** 2 && Math.abs(time - hour) < 0.18) return;
      probe.position.copy(car.position);
      probe.position.y += 0.56;
      probe.updateMatrixWorld();
      // The first reflection must be whole before the car is seen.
      if (hour < 0) {
        for (let index = 0; index < 5; index++) capture(index);
        face = 5;
      }
      hour = time;
    }
    capture(face);
    face = (face + 1) % 6;
    if (face === 0) {
      target.texture.needsPMREMUpdate = true;
      next = now + 240;
    }
  }
  return { update, follow };
}
