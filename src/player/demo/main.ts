import * as THREE from "three";
import {
  ThirdPersonCamera,
  LocomotionAnimator,
  PlayerInputSource,
  animationSnapshotFromMotion,
  applyPlayerPose,
  createAabbCameraProbe,
  createBaixaAlfamaFixture,
  createPlayerController,
  createPlayerRig,
  createTerrainPhysics,
  baixaAlfamaHeight,
  type AabbObstacle,
  type PlayerControllerHandle,
} from "../index";

interface DomRefs {
  readonly view: HTMLElement;
  readonly stats: {
    readonly state: HTMLElement;
    readonly speed: HTMLElement;
    readonly slope: HTMLElement;
    readonly grounded: HTMLElement;
    readonly camera: HTMLElement;
    readonly position: HTMLElement;
    readonly fps: HTMLElement;
    readonly frame: HTMLElement;
    readonly draws: HTMLElement;
    readonly triangles: HTMLElement;
  };
  readonly routeList: HTMLElement;
  readonly overlay: HTMLElement;
  readonly overlayTitle: HTMLElement;
  readonly overlayCopy: HTMLElement;
  readonly overlayButton: HTMLButtonElement;
}

function requireElement<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Player demo is missing ${selector}`);
  return element;
}

function requireText(selector: string): HTMLElement {
  return requireElement<HTMLElement>(selector);
}

function getDom(): DomRefs {
  return {
    view: requireElement<HTMLElement>("#player-view"),
    stats: {
      state: requireText("#stat-state"),
      speed: requireText("#stat-speed"),
      slope: requireText("#stat-slope"),
      grounded: requireText("#stat-grounded"),
      camera: requireText("#stat-camera"),
      position: requireText("#stat-position"),
      fps: requireText("#stat-fps"),
      frame: requireText("#stat-frame"),
      draws: requireText("#stat-draws"),
      triangles: requireText("#stat-tris"),
    },
    routeList: requireElement<HTMLElement>("#route-list"),
    overlay: requireElement<HTMLElement>("#overlay"),
    overlayTitle: requireText("#overlay-title"),
    overlayCopy: requireText("#overlay-copy"),
    overlayButton: requireElement<HTMLButtonElement>("#overlay-button"),
  };
}

function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCalçadaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  const random = seededRandom(41);
  context.fillStyle = "#c9c0ad";
  context.fillRect(0, 0, size, size);
  for (let row = 0; row < 12; row++) {
    for (let column = 0; column < 12; column++) {
      const x = column * 22 + (row % 2 ? 10 : 0);
      const y = row * 22;
      const shade = 0.9 + random() * 0.16;
      context.fillStyle = `rgb(${Math.round(178 * shade)}, ${Math.round(170 * shade)}, ${Math.round(152 * shade)})`;
      context.beginPath();
      context.arc(x + 9, y + 12, 8.5, Math.PI, 0);
      context.lineTo(x + 17.5, y + 22);
      context.lineTo(x, y + 22);
      context.closePath();
      context.fill();
      context.strokeStyle = "rgb(96 88 72 / 18%)";
      context.lineWidth = 1;
      context.stroke();
    }
  }
  for (let i = 0; i < 900; i++) {
    const alpha = 0.04 + random() * 0.08;
    context.fillStyle = random() > 0.5 ? `rgb(255 250 235 / ${alpha})` : `rgb(74 68 54 / ${alpha})`;
    context.fillRect(random() * size, random() * size, 1 + random() * 2, 1 + random() * 2);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createFacadeTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);

  const floors = 4;
  const columns = 3;
  for (let floor = 0; floor < floors; floor++) {
    const y = 26 + floor * 48;
    for (let column = 0; column < columns; column++) {
      const x = 14 + column * 36;
      context.fillStyle = "#77898f";
      context.fillRect(x, y, 22, 32);
      context.fillStyle = "rgb(235 242 240 / 55%)";
      context.fillRect(x + 2, y + 2, 9, 28);
      context.fillStyle = "#d8cbb0";
      context.fillRect(x - 3, y + 32, 28, 4);
    }
  }
  context.fillStyle = "#6e5743";
  context.fillRect(0, 212, width, 44);
  context.fillStyle = "#3b4448";
  context.fillRect(16, 222, 40, 30);
  context.fillRect(74, 222, 38, 30);
  context.fillStyle = "#a9613f";
  context.fillRect(62, 216, 10, 40);
  context.strokeStyle = "rgb(90 78 62 / 26%)";
  context.lineWidth = 2;
  context.strokeRect(1, 1, width - 2, height - 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface BuildingSpec {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly color: string;
}

const PALETTE = ["#d5ad83", "#c99774", "#e2c39c", "#c6a184", "#d9b795", "#b98d70"];

function buildingRow(
  specs: BuildingSpec[],
  startX: number,
  startZ: number,
  count: number,
  stepX: number,
  stepZ: number,
  width: number,
  depth: number,
  minHeight: number,
  maxHeight: number,
): void {
  const random = seededRandom(97 + startX * 13 + startZ);
  for (let index = 0; index < count; index++) {
    const x = startX + stepX * index;
    const z = startZ + stepZ * index;
    const height = minHeight + random() * (maxHeight - minHeight);
    const color = PALETTE[Math.floor(random() * PALETTE.length)] ?? PALETTE[0]!;
    specs.push({
      x: x + (random() - 0.5) * 0.8,
      z: z + (random() - 0.5) * 0.8,
      width: width * (0.9 + random() * 0.2),
      depth: depth * (0.9 + random() * 0.2),
      height,
      color,
    });
  }
}

function createBuildingSpecs(): BuildingSpec[] {
  const specs: BuildingSpec[] = [];
  // Praça do Comércio: arcaded north front and a west wing, river open to the south.
  buildingRow(specs, -24, -20, 5, 8, 0, 7.4, 7.5, 12, 16);
  buildingRow(specs, -30, 20, 3, 8, 0, 7.2, 7, 10, 13);
  // Rua Augusta edge and the first Alfama terraces.
  buildingRow(specs, 20, -34, 3, 0, 10, 7, 7.6, 11, 16);
  buildingRow(specs, 34, -30, 3, 0, 11, 6.5, 7.2, 10, 14);
  buildingRow(specs, 46, -32, 3, 0, 11, 6, 7, 9, 13);
  buildingRow(specs, 24, 14, 2, 0, 10, 6.8, 7.4, 10, 14);
  buildingRow(specs, 38, 14, 2, 0, 10, 6.2, 7, 9, 13);
  buildingRow(specs, 56, 18, 1, 0, 0, 6, 7, 8, 11);
  // A few houses frame the climbing lane on both sides.
  buildingRow(specs, 28, 16, 1, 0, 0, 6.4, 7, 9, 12);
  buildingRow(specs, 42, 14, 1, 0, 0, 6, 7, 9, 12);
  buildingRow(specs, 28, -12, 1, 0, 0, 6.6, 7, 9, 12);
  buildingRow(specs, 42, -12, 1, 0, 0, 6.2, 7, 8, 11);
  return specs;
}

interface DemoRuntime {
  readonly player: PlayerControllerHandle;
  readonly camera: ThirdPersonCamera;
  readonly animator: LocomotionAnimator;
  readonly rig: ReturnType<typeof createPlayerRig>;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly pause: (value: boolean) => void;
  readonly isPaused: () => boolean;
  readonly route: readonly { name: string; position: { x: number; y: number; z: number } }[];
  readonly teleportTo: (index: number) => void;
  readonly frames: () => number;
  readonly diagnostics: () => {
    readonly frames: number;
    readonly fps: number;
    readonly frameMs: number;
    readonly drawCalls: number;
    readonly triangles: number;
    readonly mode: string;
    readonly clip: string;
    readonly speed: number;
    readonly slope: number;
    readonly grounded: boolean;
    readonly position: { readonly x: number; readonly y: number; readonly z: number };
    readonly heading: number;
    readonly cameraDistance: number;
    readonly paused: boolean;
  };
}

function createRuntime(dom: DomRefs): DemoRuntime {
  const fixture = createBaixaAlfamaFixture();
  const { terrain } = fixture;
  const obstacles: AabbObstacle[] = [];

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e8d9bd");
  scene.fog = new THREE.FogExp2("#e6d4b5", 0.0019);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.setAttribute("aria-label", "LISBOA W08 player test scene");
  dom.view.appendChild(renderer.domElement);

  // Sky dome: original vertical gradient, no texture assets.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(760, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color("#7fa6c6") },
        middle: { value: new THREE.Color("#c6d2d0") },
        bottom: { value: new THREE.Color("#f0d9b4") },
      },
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vWorld;
        uniform vec3 top;
        uniform vec3 middle;
        uniform vec3 bottom;
        void main() {
          float h = clamp(normalize(vWorld).y, 0.0, 1.0);
          vec3 color = mix(bottom, middle, smoothstep(0.0, 0.24, h));
          color = mix(color, top, smoothstep(0.22, 0.72, h));
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    }),
  );
  scene.add(sky);

  const hemi = new THREE.HemisphereLight("#d7e5ee", "#6f6048", 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#ffdcb0", 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 220;
  sun.shadow.camera.left = -55;
  sun.shadow.camera.right = 55;
  sun.shadow.camera.top = 60;
  sun.shadow.camera.bottom = -60;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.045;
  scene.add(sun, sun.target);

  // Terrain surface from the deterministic fixture.
  const width = 170;
  const depth = 200;
  const segmentsX = 136;
  const segmentsZ = 160;
  const terrainGeometry = new THREE.PlaneGeometry(width, depth, segmentsX, segmentsZ);
  terrainGeometry.rotateX(-Math.PI / 2);
  terrainGeometry.translate(20, 0, 10);
  const positions = terrainGeometry.attributes.position;
  if (!positions) throw new Error("Terrain geometry lacks positions");
  const colors = new Float32Array(positions.count * 3);
  const stone = new THREE.Color("#c4bda9");
  const earth = new THREE.Color("#9b8768");
  const scrub = new THREE.Color("#6f7b55");
  const random = seededRandom(7);
  const color = new THREE.Color();
  for (let index = 0; index < positions.count; index++) {
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const y = baixaAlfamaHeight(x, z);
    positions.setY(index, y);
    const ramp = Math.min(1, Math.max(0, (x - 16) / 48));
    color.copy(stone).lerp(earth, ramp * 0.8);
    const patch = Math.sin(x * 0.19 + z * 0.23) + Math.sin(x * 0.07 - z * 0.11);
    if (patch > 0.85) color.lerp(scrub, 0.35 * ramp);
    const noise = 1 + (random() - 0.5) * 0.06;
    colors[index * 3] = color.r * noise;
    colors[index * 3 + 1] = color.g * noise;
    colors[index * 3 + 2] = color.b * noise;
  }
  positions.needsUpdate = true;
  terrainGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  terrainGeometry.computeVertexNormals();

  const calçada = createCalçadaTexture();
  calçada.repeat.set(52, 60);
  calçada.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const terrainMaterial = new THREE.MeshStandardMaterial({
    map: calçada,
    vertexColors: true,
    roughness: 0.97,
    metalness: 0.01,
  });
  const terrainMesh = new THREE.Mesh(terrainGeometry, terrainMaterial);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // Buildings: one instanced draw for facades, one for terracotta roofs.
  const specs = createBuildingSpecs();
  const facadeTexture = createFacadeTexture();
  const buildingMaterial = new THREE.MeshStandardMaterial({
    map: facadeTexture,
    roughness: 0.9,
    metalness: 0,
  });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: "#a95b3c", roughness: 0.95 });
  const buildings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    buildingMaterial,
    specs.length,
  );
  const roofs = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), roofMaterial, specs.length);
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  roofs.castShadow = true;
  roofs.receiveShadow = true;

  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let index = 0; index < specs.length; index++) {
    const spec = specs[index];
    if (!spec) continue;
    const halfWidth = spec.width / 2;
    const halfDepth = spec.depth / 2;
    const base = Math.min(
      baixaAlfamaHeight(spec.x - halfWidth, spec.z - halfDepth),
      baixaAlfamaHeight(spec.x + halfWidth, spec.z - halfDepth),
      baixaAlfamaHeight(spec.x - halfWidth, spec.z + halfDepth),
      baixaAlfamaHeight(spec.x + halfWidth, spec.z + halfDepth),
    );
    const sink = 0.8;
    position.set(spec.x, base + spec.height / 2 - sink, spec.z);
    scale.set(spec.width, spec.height, spec.depth);
    matrix.compose(position, quaternion.identity(), scale);
    buildings.setMatrixAt(index, matrix);
    buildings.setColorAt(index, tint.set(spec.color));
    position.set(spec.x, base + spec.height - sink + 0.12, spec.z);
    scale.set(spec.width + 0.45, 0.3, spec.depth + 0.45);
    matrix.compose(position, quaternion.identity(), scale);
    roofs.setMatrixAt(index, matrix);
    obstacles.push({
      min: { x: spec.x - halfWidth, y: base - 1, z: spec.z - halfDepth },
      max: { x: spec.x + halfWidth, y: base + spec.height - sink, z: spec.z + halfDepth },
    });
  }
  if (buildings.instanceColor) buildings.instanceColor.needsUpdate = true;
  scene.add(buildings, roofs);

  const cameraRig = new ThirdPersonCamera({
    yaw: fixture.spawn.heading,
    pitch: 0.26,
    distance: 5.2,
    fov: 58,
    sampler: terrain,
    obstacleProbe: createAabbCameraProbe(obstacles, 0.18),
  });
  const camera = cameraRig.camera;

  // Arcade columns along the Praça north front.
  const columnPositions: { x: number; z: number }[] = [];
  for (let index = 0; index < 9; index++) columnPositions.push({ x: -24 + index * 4, z: -15.4 });
  const columns = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.26, 3.4, 10),
    new THREE.MeshStandardMaterial({ color: "#cbb99a", roughness: 0.9 }),
    columnPositions.length,
  );
  columns.castShadow = true;
  columns.receiveShadow = true;
  for (let index = 0; index < columnPositions.length; index++) {
    const point = columnPositions[index];
    if (!point) continue;
    const base = baixaAlfamaHeight(point.x, point.z);
    matrix.compose(
      position.set(point.x, base + 1.7, point.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    columns.setMatrixAt(index, matrix);
  }
  scene.add(columns);
  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(34, 0.55, 1.3),
    new THREE.MeshStandardMaterial({ color: "#bfae90", roughness: 0.94 }),
  );
  lintel.position.set(-8, 8 + 3.55, -15.4);
  lintel.castShadow = true;
  lintel.receiveShadow = true;
  scene.add(lintel);

  // Lamps.
  const lampSpots = [
    { x: -18, z: -6 },
    { x: -6, z: -6 },
    { x: 6, z: -6 },
    { x: 14, z: 8 },
    { x: 2, z: 16 },
    { x: -14, z: 16 },
  ];
  const poleMaterial = new THREE.MeshStandardMaterial({ color: "#33463f", roughness: 0.6 });
  const globeMaterial = new THREE.MeshStandardMaterial({
    color: "#ffe0a0",
    emissive: "#ffd58c",
    emissiveIntensity: 1.4,
    roughness: 0.4,
  });
  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.055, 0.09, 4.2, 8),
    poleMaterial,
    lampSpots.length,
  );
  const globes = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.19, 10, 8),
    globeMaterial,
    lampSpots.length,
  );
  poles.castShadow = true;
  for (let index = 0; index < lampSpots.length; index++) {
    const spot = lampSpots[index];
    if (!spot) continue;
    const base = baixaAlfamaHeight(spot.x, spot.z);
    matrix.compose(
      position.set(spot.x, base + 2.1, spot.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    poles.setMatrixAt(index, matrix);
    matrix.compose(
      position.set(spot.x, base + 4.22, spot.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    globes.setMatrixAt(index, matrix);
  }
  scene.add(poles, globes);

  // Trees on the miradouro and plaza corners.
  const treeSpots = [
    { x: 76, z: -14 },
    { x: 82, z: -2 },
    { x: 78, z: 14 },
    { x: 84, z: 26 },
    { x: -34, z: 8 },
    { x: -24, z: 18 },
  ];
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.14, 0.2, 2.8, 7),
    new THREE.MeshStandardMaterial({ color: "#66503a", roughness: 1 }),
    treeSpots.length,
  );
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1.3, 0),
    new THREE.MeshStandardMaterial({ color: "#5d7247", roughness: 1, flatShading: true }),
    treeSpots.length * 3,
  );
  trunks.castShadow = true;
  crowns.castShadow = true;
  for (let index = 0; index < treeSpots.length; index++) {
    const spot = treeSpots[index];
    if (!spot) continue;
    const base = baixaAlfamaHeight(spot.x, spot.z);
    matrix.compose(
      position.set(spot.x, base + 1.4, spot.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    trunks.setMatrixAt(index, matrix);
    const crownOffsets = [
      { x: 0, y: 3.8, z: 0, scale: 1 },
      { x: -0.9, y: 3.3, z: 0.45, scale: 0.78 },
      { x: 0.85, y: 3.35, z: -0.4, scale: 0.72 },
    ];
    crownOffsets.forEach((offset, crownIndex) => {
      matrix.compose(
        position.set(spot.x + offset.x, base + offset.y, spot.z + offset.z),
        quaternion.identity(),
        scale.set(offset.scale, offset.scale * 0.9, offset.scale),
      );
      crowns.setMatrixAt(index * 3 + crownIndex, matrix);
    });
  }
  scene.add(trunks, crowns);

  // Miradouro railing.
  const railPosts: { x: number; z: number; base: number }[] = [];
  for (let x = 58; x <= 76; x += 2.1) {
    railPosts.push({ x, z: 23, base: baixaAlfamaHeight(x, 23) });
  }
  const railings = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.07, 1.05, 0.07),
    new THREE.MeshStandardMaterial({ color: "#394841", roughness: 0.7 }),
    railPosts.length,
  );
  railings.castShadow = true;
  for (let index = 0; index < railPosts.length; index++) {
    const post = railPosts[index];
    if (!post) continue;
    matrix.compose(
      position.set(post.x, post.base + 0.52, post.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    railings.setMatrixAt(index, matrix);
  }
  scene.add(railings);
  const parapet = new THREE.Mesh(
    new THREE.BoxGeometry(19, 0.5, 0.32),
    new THREE.MeshStandardMaterial({ color: "#b3a189", roughness: 0.95 }),
  );
  parapet.position.set(67, baixaAlfamaHeight(67, 23) + 0.2, 23);
  parapet.castShadow = true;
  parapet.receiveShadow = true;
  scene.add(parapet);
  const handrail = new THREE.Mesh(
    new THREE.BoxGeometry(19, 0.09, 0.09),
    new THREE.MeshStandardMaterial({ color: "#394841", roughness: 0.7 }),
  );
  handrail.position.set(67, baixaAlfamaHeight(67, 23) + 1, 23);
  scene.add(handrail);

  // Low retaining walls edge the climbing lane.
  const wallSegments: { x: number; z: number }[] = [];
  for (let x = 18; x <= 62; x += 2.2) {
    wallSegments.push({ x, z: -7.5 });
    wallSegments.push({ x, z: 21.5 });
  }
  const retainingWalls = new THREE.InstancedMesh(
    new THREE.BoxGeometry(2.15, 0.85, 0.36),
    new THREE.MeshStandardMaterial({ color: "#b3a189", roughness: 0.95 }),
    wallSegments.length,
  );
  retainingWalls.castShadow = true;
  retainingWalls.receiveShadow = true;
  wallSegments.forEach((segment, index) => {
    const base = baixaAlfamaHeight(segment.x, segment.z);
    matrix.compose(
      position.set(segment.x, base + 0.3, segment.z),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    retainingWalls.setMatrixAt(index, matrix);
  });
  scene.add(retainingWalls);

  // Miradouro benches facing the river.
  const benchMaterial = new THREE.MeshStandardMaterial({ color: "#7d5f42", roughness: 0.95 });
  const seatGeometry = new THREE.BoxGeometry(2.1, 0.12, 0.55);
  const backGeometry = new THREE.BoxGeometry(2.1, 0.65, 0.09);
  const benchSeats = new THREE.InstancedMesh(seatGeometry, benchMaterial, 3);
  const benchBacks = new THREE.InstancedMesh(backGeometry, benchMaterial, 3);
  benchSeats.castShadow = true;
  benchBacks.castShadow = true;
  [-8, 2, 12].forEach((z, index) => {
    const base = baixaAlfamaHeight(69.4, z);
    matrix.compose(position.set(69.4, base + 0.48, z), quaternion.identity(), scale.set(1, 1, 1));
    benchSeats.setMatrixAt(index, matrix);
    matrix.compose(
      position.set(69.4, base + 0.82, z - 0.24),
      quaternion.identity(),
      scale.set(1, 1, 1),
    );
    benchBacks.setMatrixAt(index, matrix);
  });
  scene.add(benchSeats, benchBacks);

  // Route markers.
  const routeColors = ["#c06a3e", "#d7a24a", "#8a9a54", "#4f7f86"];
  const routeMarkers: THREE.Mesh[] = [];
  fixture.route.forEach((point, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.055, 6, 28),
      new THREE.MeshBasicMaterial({
        color: routeColors[index] ?? "#c06a3e",
        transparent: true,
        opacity: 0.9,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(point.position.x, point.position.y + 0.06, point.position.z);
    ring.userData.phase = index * 1.7;
    routeMarkers.push(ring);
    scene.add(ring);
  });

  // Tagus and distant hills.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 420),
    new THREE.MeshStandardMaterial({
      color: "#38606e",
      roughness: 0.34,
      metalness: 0.08,
    }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(30, 1.1, 260);
  scene.add(water);

  const ridgeMaterial = new THREE.MeshStandardMaterial({
    color: "#8fa29d",
    roughness: 1,
  });
  const hillGeometry = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  for (const spec of [
    { x: 150, z: 390, radius: 115, height: 30 },
    { x: -40, z: 410, radius: 140, height: 21 },
    { x: 290, z: 380, radius: 120, height: 26 },
    { x: 20, z: 440, radius: 190, height: 16 },
  ]) {
    const ridge = new THREE.Mesh(hillGeometry, ridgeMaterial);
    ridge.scale.set(spec.radius, spec.height, spec.radius * 0.7);
    ridge.position.set(spec.x, 0, spec.z);
    scene.add(ridge);
  }

  // Player, rig, animation.
  const player = createPlayerController({
    terrain,
    physics: createTerrainPhysics(terrain, { obstacles }),
    position: fixture.spawn.position,
    heading: fixture.spawn.heading,
    movementYaw: () => cameraRig.yaw,
  });
  const rig = createPlayerRig();
  rig.group.position.set(player.state.position.x, player.state.position.y, player.state.position.z);
  rig.group.rotation.y = player.state.heading;
  scene.add(rig.group);
  const animator = new LocomotionAnimator({
    walkSpeed: player.config.walkSpeed,
    runSpeed: player.config.runSpeed,
  });

  const input = new PlayerInputSource({
    element: renderer.domElement,
    onPauseToggle: (value) => pause(value),
  });

  let paused = true;
  let totalFrames = 0;
  let windowFrames = 0;
  let accumulated = 0;
  let fps = 0;
  let emaMs = 16.7;
  let last = performance.now();
  let started = false;

  function pause(value: boolean): void {
    paused = value;
    input.setPaused(value);
    cameraRig.setPaused(value);
    dom.overlay.hidden = !value;
    dom.overlayTitle.textContent = started ? "Paused" : "Baixa to Alfama";
    dom.overlayCopy.textContent = started
      ? "The simulation is frozen and held keys were dropped. Resume when you are ready."
      : "Walk the flat Baixa plaza, run up the Alfama lanes and jump the kerbs. The camera stays out of walls, the character follows the slope, and the rig switches from idle to walk, run, jump, land, climb and slide.";
    dom.overlayButton.textContent = started ? "Resume walk" : "Enter Baixa";
    if (!value) last = performance.now();
  }

  cameraRig.snap(player.state);
  input.setPaused(true);
  cameraRig.setPaused(true);
  sun.position.set(
    player.state.position.x - 55,
    player.state.position.y + 85,
    player.state.position.z + 45,
  );
  sun.target.position.set(
    player.state.position.x,
    player.state.position.y,
    player.state.position.z,
  );

  dom.overlayButton.addEventListener("click", () => {
    started = true;
    pause(false);
    input.requestPointerLock();
  });

  window.addEventListener("resize", () => {
    const widthNow = dom.view.clientWidth;
    const heightNow = Math.max(1, dom.view.clientHeight);
    camera.aspect = widthNow / heightNow;
    camera.updateProjectionMatrix();
    renderer.setSize(widthNow, heightNow, false);
  });
  const initialWidth = dom.view.clientWidth;
  const initialHeight = Math.max(1, dom.view.clientHeight);
  camera.aspect = initialWidth / initialHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(initialWidth, initialHeight, false);

  function diagnostics() {
    const motion = player.motion;
    return {
      frames: totalFrames,
      fps,
      frameMs: emaMs,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      mode: paused ? "paused" : motion.climbing ? "climb" : motion.sliding ? "slide" : "on-foot",
      clip: animator.state.clip,
      speed: motion.speed,
      slope: motion.slope,
      grounded: motion.grounded,
      position: { ...motion.position },
      heading: motion.heading,
      cameraDistance: cameraRig.distance,
      paused,
    };
  }

  function teleportTo(index: number): void {
    const point = fixture.route[index];
    if (!point) return;
    player.teleport(point.position, index >= 3 ? Math.PI : -Math.PI / 2);
    cameraRig.yaw = player.state.heading;
    cameraRig.snap(player.state);
  }

  function updateStats(): void {
    const motion = player.motion;
    dom.stats.state.textContent =
      animator.state.clip + (motion.climbing ? " · mantle" : motion.sliding ? " · slide" : "");
    dom.stats.speed.textContent = `${motion.speed.toFixed(2)} m/s`;
    dom.stats.slope.textContent = `${((motion.slope * 180) / Math.PI).toFixed(1)}°`;
    dom.stats.grounded.textContent = motion.grounded ? "yes" : "airborne";
    dom.stats.camera.textContent = `${cameraRig.distance.toFixed(2)} m`;
    dom.stats.position.textContent = `${motion.position.x.toFixed(1)}, ${motion.position.z.toFixed(1)}`;
    dom.stats.fps.textContent = fps > 0 ? fps.toFixed(0) : "—";
    dom.stats.frame.textContent = `${emaMs.toFixed(2)} ms`;
    dom.stats.draws.textContent = String(renderer.info.render.calls);
    dom.stats.triangles.textContent = renderer.info.render.triangles.toLocaleString("en-GB");
  }

  function frame(now: number): void {
    const rawSeconds = (now - last) / 1000;
    last = now;
    const dt = Math.min(rawSeconds, 0.1);
    totalFrames++;
    windowFrames++;
    accumulated += rawSeconds;
    emaMs += (rawSeconds * 1000 - emaMs) * 0.08;
    if (accumulated >= 0.5) {
      fps = windowFrames / accumulated;
      windowFrames = 0;
      accumulated = 0;
    }

    const controls = input.read(dt);
    if (!paused) {
      cameraRig.look(controls.lookX, controls.lookY);
      player.setInputs(controls);
      player.step(dt);
      cameraRig.update(dt, player.state);
      animator.update(dt, animationSnapshotFromMotion(player.motion));
      applyPlayerPose(rig, animator.state);
      rig.group.position.set(
        player.state.position.x,
        player.state.position.y,
        player.state.position.z,
      );
      rig.group.rotation.y = player.state.heading;

      const clock = now / 1000;
      for (const marker of routeMarkers) {
        const phase = Number(marker.userData.phase ?? 0);
        const pulse = 1 + Math.sin(clock * 1.8 + phase) * 0.06;
        marker.scale.setScalar(pulse);
        marker.rotation.z = Math.sin(clock * 0.4 + phase) * 0.1;
      }

      sun.position.set(
        player.state.position.x - 55,
        player.state.position.y + 85,
        player.state.position.z + 45,
      );
      sun.target.position.set(
        player.state.position.x,
        player.state.position.y,
        player.state.position.z,
      );
      sky.position.set(camera.position.x, 0, camera.position.z);
    }

    renderer.render(scene, camera);
    if (totalFrames % 6 === 0) updateStats();
  }

  updateStats();
  renderer.setAnimationLoop(frame);

  return {
    player,
    camera: cameraRig,
    animator,
    rig,
    renderer,
    scene,
    pause,
    isPaused: () => paused,
    route: fixture.route,
    teleportTo,
    frames: () => totalFrames,
    diagnostics,
  };
}

function main(): void {
  const dom = getDom();
  dom.routeList.replaceChildren(
    ...createBaixaAlfamaFixture().route.map((point) => {
      const item = document.createElement("li");
      item.textContent = point.name;
      return item;
    }),
  );

  const runtime = createRuntime(dom);
  const api = {
    diagnostics: () => ({
      ...runtime.diagnostics(),
      frames: runtime.frames(),
    }),
    teleportTo: runtime.teleportTo,
    setPaused: runtime.pause,
    isPaused: runtime.isPaused,
    player: runtime.player,
    camera: runtime.camera,
    animator: runtime.animator,
    renderer: runtime.renderer,
    scene: runtime.scene,
  };
  (window as unknown as { __lisboaPlayer?: typeof api }).__lisboaPlayer = api;
}

main();
