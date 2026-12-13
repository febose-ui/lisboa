import * as THREE from "three";
import { requestedToneMapping, toneMappingConstant } from "../rendering/tone-mapping";

export function createStubScene(real = false) {
  const scene = new THREE.Scene();
  const fixture = new THREE.Group();
  scene.add(fixture);
  scene.background = new THREE.Color(real ? "#a5c4d2" : "#e7d6bc");
  scene.fog = new THREE.FogExp2(real ? "#c4d4d7" : "#e7d6bc", real ? 0.00155 : 0.008);

  const renderer = new THREE.WebGLRenderer({
    // Lisbon resolves geometry AA in the post pipeline. Multisampling its
    // full-screen output only adds canvas storage and a second resolve.
    // The test scene still draws geometry straight to the canvas.
    antialias: !real,
    powerPreference: real ? "high-performance" : "default",
  });
  const gl = renderer.getContext();
  const debug = real ? gl.getExtension("WEBGL_debug_renderer_info") : null;
  const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : "";
  const software = /swiftshader|llvmpipe|software renderer|software rasterizer/i.test(gpu);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, software ? 0.75 : 2));
  renderer.domElement.setAttribute("aria-label", real ? "Lisbon in 3D" : "LISBOA test scene");
  if (real) {
    const toneMapping = requestedToneMapping(new URLSearchParams(window.location.search));
    renderer.toneMapping = toneMappingConstant(toneMapping);
    renderer.shadowMap.enabled = !software;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  const camera = new THREE.PerspectiveCamera(54, 1, 0.1, real ? 1600 : 750);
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

  return { scene, renderer, camera, fixture, player, car, software };
}
