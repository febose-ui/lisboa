import * as THREE from "three";

export function createStubScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e7d6bc");
  scene.fog = new THREE.FogExp2("#e7d6bc", 0.008);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.domElement.setAttribute("aria-label", "LISBOA test scene");

  const camera = new THREE.PerspectiveCamera(54, 1, 0.1, 750);
  scene.add(new THREE.HemisphereLight("#fff1cc", "#425c54", 2));
  const sun = new THREE.DirectionalLight("#ffe5b6", 2.2);
  sun.position.set(-80, 120, -40);
  scene.add(sun);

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

  scene.add(box(250, 1, 250, materials.ground, 125, -0.5, 125));
  scene.add(box(250, 0.04, 8, materials.street, 125, 0.015, 110));
  const markings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.5, 0.02, 0.12),
    materials.marking,
    41,
  );
  const position = new THREE.Matrix4();
  for (let i = 0; i < markings.count; i++) {
    markings.setMatrixAt(i, position.makeTranslation(4 + i * 6, 0.045, 110));
  }
  scene.add(markings);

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
    scene.add(buildings);
  }

  const player = new THREE.Mesh(new THREE.CapsuleGeometry(0.31, 1.05, 6, 12), materials.player);
  const car = new THREE.Group();
  car.add(box(1.7, 0.65, 3.6, materials.car, 0, 0.55, 0));
  car.add(box(1.43, 0.48, 1.72, materials.glass, 0, 1.02, 0.07));
  scene.add(player, car);

  return { scene, renderer, camera, player, car };
}
